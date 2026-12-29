// Weak on purpose. F-numbers match docs/findings.md.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import pg from 'pg';

const db = new pg.Pool({ host: 'baseline-db', user: 'postgres', password: 'baseline', database: 'postgres' });  // F-07: superuser
const sha = (text) => createHash('sha256').update(text).digest('hex');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MIN = Number(process.env.GENERATE_MIN_SECONDS ?? 30), MAX = Number(process.env.GENERATE_MAX_SECONDS ?? 90);

await db.query(`
  drop table if exists jobs, users, templates;
  create table users (id serial primary key, email text unique, password text, role text default 'user', credits int);
  create table templates (id serial primary key, slug text, title text, description text, cost int, prompt text);
  create table jobs (id serial primary key, user_id int, product text, template text, cost int, status text);`);
for (const [email, role, credits] of [['admin@example.test', 'admin', 20], ['alice@example.test', 'user', 20], ['bob@example.test', 'user', 20],
  ...Array.from({ length: 50 }, (_, i) => [`load${i + 1}@example.test`, 'user', 100])]) {
  await db.query('insert into users (email, password, role, credits) values ($1, $2, $3, $4)', [email, sha('baseline'), role, credits]);
}
await db.query(`insert into templates (slug, title, description, cost, prompt)
  select 'template-' || n, 'Template ' || n, 'Fictional template ' || n, 3, 'PROMPT-CONFIDENTIAL (fictional) camera path ' || n from generate_series(1, 1202) n`);

await db.query(`insert into jobs (user_id, product, template, cost, status) values (2, 'Alice finished video', 'template-1', 3, 'succeeded')`);

const sessions = new Map();
const readBody = async (req) => { const parts = []; for await (const part of req) parts.push(part); return Buffer.concat(parts); };

createServer(async (req, res) => {
  const send = (status, data, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', ...headers }); res.end(JSON.stringify(data)); };
  try {
    const url = new URL(req.url, 'http://x');
    const token = /session=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
    const user = sessions.has(token) ? (await db.query('select * from users where id = $1', [sessions.get(token)])).rows[0] : null;

    if (url.pathname === '/api/login') {  // F-08: no login limit
      const { email, password } = JSON.parse(await readBody(req));
      const { rows } = await db.query('select id from users where email = $1 and password = $2', [email, sha(password)]);
      if (!rows[0]) return send(401, { error: 'wrong' });
      const next = sha(String(Math.random()));
      sessions.set(next, rows[0].id);
      return send(200, { ok: true }, { 'set-cookie': `session=${next}; Path=/` });
    }
    if (url.pathname === '/api/templates') {  // F-04, F-05: all columns, no limit
      const { rows } = await db.query('select * from templates order by id limit $1', [Number(url.searchParams.get('limit') ?? 24)]);
      return send(200, { templates: rows });
    }
    if (url.pathname.startsWith('/media/')) {  // F-06: guessable public files
      const { rows } = await db.query(`select 1 from jobs where id = $1 and status = 'succeeded'`, [parseInt(url.pathname.slice(7))]);
      if (!rows[0]) return send(404, {});
      res.writeHead(200, { 'content-type': 'video/mp4' });
      return res.end(await readFile('/srv/sample.mp4'));
    }
    if (!user) return send(401, { error: 'sign in' });
    if (url.pathname === '/api/me') return send(200, { email: user.email, role: user.role, available: user.credits });
    if (url.pathname === '/api/uploads') return send(201, { id: 1, bytes: (await readBody(req)).length });  // F-10: any file type
    if (url.pathname === '/api/generate') {
      const { template, product } = JSON.parse(await readBody(req));
      await db.query('update users set credits = credits - 3 where id = $1', [user.id]);  // F-01: charged before it works
      const { rows } = await db.query(`insert into jobs (user_id, product, template, cost, status) values ($1, $2, $3, 3, 'running') returning id`, [user.id, product, template]);
      if (template === 'demo-always-fails') { await sleep(1000); throw new Error(`model error for user ${user.id} at ${import.meta.url}`); }
      await sleep((MIN + Math.random() * (MAX - MIN)) * 1000);
      await db.query(`update jobs set status = 'succeeded' where id = $1`, [rows[0].id]);
      return send(200, { id: rows[0].id, status: 'succeeded' });
    }
    const id = /^\/api\/jobs\/(\d+)$/.exec(url.pathname)?.[1];
    if (id) {  // F-02: no owner check
      const { rows } = await db.query('select j.*, u.email from jobs j join users u on u.id = j.user_id where j.id = $1', [id]);
      return rows[0] ? send(200, rows[0]) : send(404, {});
    }
    if (url.pathname === '/api/admin/jobs') {  // F-03: hidden only in the page
      return send(200, { jobs: (await db.query('select j.*, u.email from jobs j join users u on u.id = j.user_id')).rows });
    }
    send(404, { error: 'not found' });
  } catch (error) {
    send(500, { error: error.stack });  // F-09: stack trace in the answer
  }
}).listen(3000);
