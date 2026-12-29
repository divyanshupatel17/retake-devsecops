import { createReadStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Readable } from 'node:stream';
import { serve } from '@hono/node-server';
import { Queue } from 'bullmq';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { routePath } from 'hono/route';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { checkChallenge, hashPassword, hashToken, newChallenge, newToken } from './auth.ts';
import { env, QUEUE, secret } from './config.ts';
import { asSession, connect } from './db.ts';
import { count, LIMITS } from './limits.ts';
import { errorText, log } from './log.ts';
import { metrics, serveMetrics } from './metrics.ts';
import { imageType } from './image.ts';

const COOKIE = '__Host-session';
const SESSION_HOURS = 12;
const PAGE = 24;
const UPLOAD_MAX = 2 * 1024 * 1024;
const CHALLENGE_BITS = 16;  // about half a second in a browser
const challengeKey = secret('challenge_key');

const pool = connect('app_api');
const redis = new Redis({ host: env.redisHost, password: secret('redis_password'), maxRetriesPerRequest: 1 });
redis.on('error', (error) => log('error', 'redis_connection_lost', { error: errorText(error) }));
const queue = new Queue(QUEUE, { connection: redis });

type Vars = { requestId: string; ip: string; session: string; userId?: string };
type Ctx = Context<{ Variables: Vars }>;
const app = new Hono<{ Variables: Vars }>();

const refuse = (status: 400 | 401 | 402 | 403 | 404 | 409 | 413 | 415 | 429 | 503, code: string, extra: object = {}) =>
  new HTTPException(status, { res: Response.json({ error: code, ...extra }, { status }) });

app.use(async (c, next) => {
  const started = performance.now();
  // Set by the edge, so clients cannot forge them.
  c.set('requestId', c.req.header('x-request-id') ?? randomUUID());
  c.set('ip', c.req.header('x-real-ip') ?? 'unknown');
  const token = getCookie(c, COOKIE);
  c.set('session', token ? hashToken(token) : '');
  await next();
  c.header('x-request-id', c.get('requestId'));
  if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
  const seconds = (performance.now() - started) / 1000;
  const route = routePath(c, -1);
  metrics.http.observe({ method: c.req.method, route, status: c.res.status }, seconds);
  if (route !== '/api/healthz') {
    log(c.res.status >= 500 ? 'error' : 'info', 'request', {
      request_id: c.get('requestId'), method: c.req.method, route, status: c.res.status,
      ms: Math.round(seconds * 1000), user_id: c.get('userId'), ip: c.get('ip'),
    });
  }
});

// Second CSRF check next to SameSite=Strict cookies.
app.use(async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.path !== '/api/csp-report') {
    if (c.req.header('origin') !== env.publicOrigin) {
      metrics.denied.inc({ kind: 'origin' });
      throw refuse(403, 'wrong_origin');
    }
  }
  await next();
});

app.onError((error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
  log('error', 'unhandled', { request_id: c.get('requestId'), error: errorText(error) });
  return c.json({ error: 'internal', request_id: c.get('requestId') }, 500);
});
app.notFound((c) => c.json({ error: 'not_found' }, 404));

async function body<S extends z.ZodType>(c: Ctx, schema: S): Promise<z.infer<S>> {
  if (!c.req.header('content-type')?.startsWith('application/json')) throw refuse(415, 'json_only');
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw refuse(400, 'invalid_input', { fields: parsed.error.issues.map((i) => i.path.join('.')) });
  return parsed.data;
}

async function limit(name: keyof typeof LIMITS, who: string, seconds: number, by = 1): Promise<void> {
  if ((await count(redis, `${name}:${who}`, seconds, by)) > LIMITS[name]) {
    metrics.limited.inc({ limit: name });
    throw refuse(429, 'slow_down', { retry_after: seconds });
  }
}

type Me = { id: string; email: string; role: string; balance: number; reserved: number };

// Runs work as the signed-in user, with row level security on.
async function signedIn<T>(c: Ctx, work: (db: import('./db.ts').Db, me: Me) => Promise<T>): Promise<T> {
  return asSession(pool, c.get('session'), async (db) => {
    const me = (await db.query<Me>('select * from app.me()')).rows[0];
    if (!me) {
      metrics.denied.inc({ kind: 'session' });
      throw refuse(401, 'sign_in');
    }
    c.set('userId', me.id);
    return work(db, me);
  });
}

// Same 404 for "not yours" and "not there". Counted, because many in a row means someone is trying ids.
function noSuchObject(c: Ctx, what: string): HTTPException {
  metrics.denied.inc({ kind: 'object' });
  log('warn', 'object_denied', { request_id: c.get('requestId'), user_id: c.get('userId'), what, id: c.req.param('id') });
  return refuse(404, 'not_found');
}

const uuidParam = (c: Ctx, what: string): string => {
  const id = c.req.param('id') ?? '';
  if (!z.uuid().safeParse(id).success) throw noSuchObject(c, what);
  return id;
};

const Answer = z.object({ body: z.string().max(200), mac: z.string().max(100), counter: z.int().min(0) });

async function solved(c: Ctx, answer: z.infer<typeof Answer>): Promise<boolean> {
  const id = checkChallenge(challengeKey, answer, c.get('ip'));
  return id !== null && (await redis.set(`challenge:${id}`, 1, 'EX', 600, 'NX')) === 'OK';
}
const challenge = (c: Ctx, bits: number) => newChallenge(challengeKey, bits, c.get('ip'));

const Email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const Password = z.string().min(10).max(200);
const json = bodyLimit({ maxSize: 16 * 1024, onError: () => { throw refuse(413, 'too_large'); } });

app.get('/api/challenge', (c) => c.json(challenge(c, CHALLENGE_BITS)));

app.post('/api/signup', json, async (c) => {
  const input = await body(c, z.object({ email: Email, password: Password, answer: Answer }));
  await limit('signupPerIpHour', c.get('ip'), 3600);
  if (!(await solved(c, input.answer))) throw refuse(400, 'challenge_failed');
  const token = newToken();
  const { rows } = await pool.query<{ ok: boolean }>(`select app.signup($1, $2, decode($3, 'hex')) as ok`, [input.email, await hashPassword(input.password), hashToken(token)]);
  if (!rows[0]?.ok) throw refuse(409, 'email_in_use');
  metrics.signups.inc();
  keepSession(c, token);
  return c.json({ ok: true }, 201);
});

app.post('/api/login', json, async (c) => {
  const input = await body(c, z.object({ email: Email, password: z.string().max(200) }));
  await limit('loginPerIp15m', c.get('ip'), 900);
  await limit('loginPerEmail15m', input.email, 900);
  // Unknown email takes the same time as a wrong password.
  const { rows: [known] } = await pool.query<{ salt: string | null }>('select app.salt_for($1) as salt', [input.email]);
  const token = newToken();  // new on every login, against session fixation
  const { rows: [login] } = await pool.query<{ ok: boolean }>(`select app.login($1, $2, decode($3, 'hex')) as ok`,
    [input.email, await hashPassword(input.password, known?.salt ?? undefined), hashToken(token)]);
  if (!login?.ok) {
    metrics.logins.inc({ result: 'bad' });
    log('warn', 'login_failed', { request_id: c.get('requestId'), ip: c.get('ip') });
    throw refuse(401, 'wrong_email_or_password');
  }
  metrics.logins.inc({ result: 'ok' });
  keepSession(c, token);
  return c.json({ ok: true });
});

function keepSession(c: Ctx, token: string): void {
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: SESSION_HOURS * 3600 });
}

app.post('/api/logout', async (c) => {
  if (c.get('session')) await pool.query(`select app.end_session(decode($1, 'hex'))`, [c.get('session')]);
  deleteCookie(c, COOKIE, { path: '/', secure: true });
  return c.json({ ok: true });
});

app.get('/api/me', (c) => signedIn(c, async (_db, me) =>
  c.json({ email: me.email, role: me.role, available: me.balance - me.reserved, reserved: me.reserved })));

app.get('/api/credits', (c) => signedIn(c, async (db) => {
  const { rows } = await db.query('select id::int, job_id, kind, amount, note, created_at from app.credit_ledger order by id desc limit 50');
  return c.json({ entries: rows });
}));

app.post('/api/challenge/pass', json, async (c) => {
  if (!(await solved(c, await body(c, Answer)))) throw refuse(400, 'challenge_failed');
  await redis.set(`pass:${c.get('ip')}`, 1, 'EX', 600);
  return c.json({ ok: true });
});

app.get('/api/templates', async (c) => {
  const ip = c.get('ip');
  if (await redis.exists(`trapped:${ip}`)) throw refuse(403, 'blocked');
  const used = await count(redis, `browse:${ip}`, 60);
  const passed = used > LIMITS.browsePerIpMinute && (await redis.exists(`pass:${ip}`));
  if (used > (passed ? LIMITS.browsePerIpMinutePassed : LIMITS.browsePerIpMinute)) {
    metrics.limited.inc({ limit: passed ? 'browsePerIpMinutePassed' : 'browsePerIpMinute' });
    throw passed ? refuse(429, 'slow_down', { retry_after: 60 }) : refuse(429, 'challenge_required', { challenge: challenge(c, CHALLENGE_BITS) });
  }

  const after = z.coerce.number().int().min(0).max(100_000).catch(0).parse(c.req.query('after') ?? 0);
  return asSession(pool, c.get('session'), async (db) => {
    const me = (await db.query<Me>('select * from app.me()')).rows[0];
    if (!me && after >= LIMITS.templatesWithoutLogin) throw refuse(401, 'sign_in');
    if (me) {
      c.set('userId', me.id);
      await limit('templatesPerUserDay', me.id, 86_400, PAGE);
    }
    // The role cannot read "prompt", so select * would fail.
    const { rows } = await db.query<{ position: number }>(
      `select position, slug, title, description, category, cost from app.templates
       where position > $1 and not is_canary order by position limit ${PAGE}`, [after]);
    return c.json({ templates: rows, next: rows.length === PAGE ? rows.at(-1)?.position : null });
  });
});

// Honeypot: not linked, and disallowed in robots.txt.
app.get('/api/templates/export', async (c) => {
  metrics.honeypot.inc();
  await redis.set(`trapped:${c.get('ip')}`, 1, 'EX', 600);
  log('warn', 'honeypot', { request_id: c.get('requestId'), ip: c.get('ip') });
  throw refuse(403, 'blocked');
});

app.post('/api/uploads', bodyLimit({ maxSize: UPLOAD_MAX, onError: () => { throw refuse(413, 'too_large'); } }), (c) =>
  signedIn(c, async (db, me) => {
    await limit('uploadsPerUserHour', me.id, 3600);
    const bytes = Buffer.from(await c.req.arrayBuffer());
    const mime = imageType(bytes);  // by content, not by the client's header
    if (!mime) throw refuse(415, 'png_jpeg_or_webp_only');
    const { rows } = await db.query<{ id: string }>('insert into app.uploads (user_id, mime, bytes) values ($1, $2, $3) returning id', [me.id, mime, bytes.length]);
    const id = rows[0]!.id;
    await writeFile(`${env.mediaDir}/uploads/${id}`, bytes, { flag: 'wx' });
    return c.json({ id }, 201);
  }));

const NewJob = z.object({
  template: z.string().regex(/^[a-z0-9-]{3,60}$/),
  product: z.string().trim().min(1).max(80),
  upload_id: z.uuid().nullish(),
});
const JOB_ERRORS: Record<string, [400 | 402 | 429, string]> = {
  unknown_template: [400, 'unknown_template'],
  unknown_upload: [400, 'unknown_upload'],
  too_many_open_jobs: [429, 'too_many_open_jobs'],
  not_enough_credits: [402, 'not_enough_credits'],
};

app.post('/api/generate', json, async (c) => {
  const key = c.req.header('idempotency-key') ?? '';
  if (!/^[\w-]{8,100}$/.test(key)) throw refuse(400, 'idempotency_key_required');
  const input = await body(c, NewJob);
  const job = await signedIn(c, async (db, me) => {
    await limit('generatePerUserMinute', me.id, 60);
    try {
      const { rows } = await db.query<{ job_id: string; created: boolean }>('select * from app.create_job($1, $2, $3, $4, $5, $6)',
        [key, input.template, input.product, input.upload_id ?? null, c.get('requestId'), LIMITS.openJobsPerUser]);
      return rows[0]!;
    } catch (error) {
      const known = JOB_ERRORS[errorText(error)];
      if (known) throw refuse(...known);
      throw error;
    }
  });

  if (job.created) {
    metrics.jobsCreated.inc();
    log('info', 'job_created', { request_id: c.get('requestId'), job_id: job.job_id, user_id: c.get('userId') });
    // Redis down? The job is in Postgres and the reconciler queues it later.
    await enqueue(job.job_id).catch((error) => log('error', 'enqueue_failed', { job_id: job.job_id, error: errorText(error) }));
  }
  c.header('location', `/api/jobs/${job.job_id}`);
  return c.json({ id: job.job_id, status: 'queued' }, 202);
});

const enqueue = (id: string) => queue.add('generate', { id }, {
  jobId: id, attempts: 10, backoff: { type: 'exponential', delay: 2_000, jitter: 0.5 }, removeOnComplete: true, removeOnFail: true,
});

const JOB_COLUMNS = `j.id, j.status, j.product_name as product, t.title as template, t.category, j.cost, j.attempts, j.created_at, j.finished_at,
  case when j.status = 'failed' then 'Generation failed. Your credits were returned.' end as message`;

app.get('/api/jobs', (c) => signedIn(c, async (db) => {
  const { rows } = await db.query(`select ${JOB_COLUMNS} from app.jobs j join app.templates t on t.slug = j.template_slug order by j.created_at desc limit 50`);
  return c.json({ jobs: rows });
}));

// No owner filter needed: row level security applies.
app.get('/api/jobs/:id', (c) => signedIn(c, async (db) => {
  const { rows } = await db.query(`select ${JOB_COLUMNS} from app.jobs j join app.templates t on t.slug = j.template_slug where j.id = $1`, [uuidParam(c, 'job')]);
  if (!rows[0]) throw noSuchObject(c, 'job');
  return c.json(rows[0]);
}));

app.get('/api/jobs/:id/video', async (c) => {
  const id = uuidParam(c, 'video');
  await signedIn(c, async (db) => {
    const { rows } = await db.query(`select 1 from app.jobs where id = $1 and status = 'succeeded'`, [id]);
    if (!rows[0]) throw noSuchObject(c, 'video');
  });
  c.header('content-type', 'video/mp4');
  c.header('cache-control', 'private, no-store');
  return c.body(Readable.toWeb(createReadStream(`${env.mediaDir}/results/${id}.mp4`)) as ReadableStream);
});

async function admin<T extends object>(c: Ctx, action: string, work: (db: import('./db.ts').Db) => Promise<T>): Promise<T> {
  return signedIn(c, async (db, me) => {
    try {
      const result = await work(db);
      metrics.adminActions.inc({ action });
      log('info', 'admin_action', { request_id: c.get('requestId'), user_id: me.id, action });
      return result;
    } catch (error) {
      if (errorText(error) !== 'forbidden') throw error;
      metrics.denied.inc({ kind: 'admin' });
      log('warn', 'admin_denied', { request_id: c.get('requestId'), user_id: me.id, action });
      throw refuse(404, 'not_found');
    }
  });
}

app.get('/api/admin/jobs', async (c) =>
  c.json({ jobs: await admin(c, 'list_jobs', async (db) => (await db.query('select * from app.admin_jobs(100)')).rows) }));

app.post('/api/admin/jobs/:id/refund', json, async (c) => {
  const id = uuidParam(c, 'job');
  const { reason } = await body(c, z.object({ reason: z.string().trim().min(3).max(200) }));
  return c.json(await admin(c, 'refund', async (db) => {
    try {
      const { rows } = await db.query<{ amount: number }>('select app.admin_refund($1, $2) as amount', [id, reason]);
      return { refunded: rows[0]!.amount };
    } catch (error) {
      if (['not_charged', 'unknown_job'].includes(errorText(error))) throw refuse(409, errorText(error));
      throw error;
    }
  }));
});

// Always same origin. In the incident the API address itself was broken.
app.post('/api/telemetry', json, async (c) => {
  await limit('telemetryPerIpMinute', c.get('ip'), 60);
  const { kind } = await body(c, z.object({ kind: z.enum(['api_unreachable', 'api_error', 'script']) }));
  metrics.clientErrors.inc({ kind });
  return c.body(null, 204);
});
app.post('/api/csp-report', json, async (c) => {
  await limit('telemetryPerIpMinute', c.get('ip'), 60);
  metrics.clientErrors.inc({ kind: 'csp' });
  return c.body(null, 204);
});

app.get('/api/healthz', async (c) => {
  try {
    await Promise.all([pool.query('select 1'), redis.ping()]);
    return c.json({ ok: true, release: env.release });
  } catch (error) {
    log('error', 'not_ready', { error: errorText(error) });
    return c.json({ ok: false }, 503);
  }
});

serveMetrics();
const server = serve({ fetch: app.fetch, port: 3000 }, () => log('info', 'started')) as Server;
// Must outlive the edge's 60 s keep-alive. Node's default of 5 s caused random 502s.
server.keepAliveTimeout = 75_000;
server.headersTimeout = 80_000;

process.on('SIGTERM', () => {
  log('info', 'stopping');
  server.close(async () => {
    await Promise.allSettled([queue.close(), pool.end(), redis.quit()]);
    process.exit(0);
  });
});
