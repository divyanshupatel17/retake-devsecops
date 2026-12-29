import { copyFile, rename } from 'node:fs/promises';
import { DelayedError, Queue, UnrecoverableError, Worker, type Job } from 'bullmq';
import { env, LEASE_SECONDS, num, QUEUE, secret } from './config.ts';
import { connect } from './db.ts';
import { errorText, log } from './log.ts';
import { metrics, serveMetrics } from './metrics.ts';

const pool = connect('app_worker');
const connection = { host: env.redisHost, password: secret('redis_password'), maxRetriesPerRequest: null };
const queue = new Queue(QUEUE, { connection });
const range = { min: num('GENERATE_MIN_SECONDS', 30), max: num('GENERATE_MAX_SECONDS', 90) };

type Claim = { outcome: 'run' | 'busy' | 'done'; lease: string; attempt: number; request_id: string; product_name: string; prompt: string; fault: 'always' | 'once' | null; waited_seconds: number };

// Redis only signals. Postgres decides who may run a job.
async function run(message: Job<{ id: string }>, token?: string): Promise<void> {
  const id = message.data.id;
  const { rows } = await pool.query<Claim>('select * from app.claim_job($1, $2)', [id, LEASE_SECONDS]);
  const claim = rows[0]!;
  if (claim.outcome === 'done') return;
  if (claim.outcome === 'busy') {
    await message.moveToDelayed(Date.now() + 5_000, token);
    throw new DelayedError();
  }

  const context = { request_id: claim.request_id, job_id: id, attempt: claim.attempt };
  log('info', 'job_started', { ...context, waited_ms: Math.round(claim.waited_seconds * 1000) });
  if (claim.attempt === 1) metrics.jobWait.observe(claim.waited_seconds);

  const lost = new AbortController();
  const renew = setInterval(async () => {
    try {
      const { rows: [row] } = await pool.query<{ ok: boolean }>('select app.renew_lease($1, $2, $3) as ok', [id, claim.lease, LEASE_SECONDS]);
      if (!row?.ok) lost.abort();
    } catch (error) {
      log('warn', 'lease_renew_failed', { ...context, error: errorText(error) });
    }
  }, (LEASE_SECONDS / 3) * 1000);

  const started = performance.now();
  try {
    await generate(claim, lost.signal);
    await copyFile(new URL('../assets/sample.mp4', import.meta.url), `${env.mediaDir}/results/${id}.${claim.attempt}.tmp`);
    await rename(`${env.mediaDir}/results/${id}.${claim.attempt}.tmp`, `${env.mediaDir}/results/${id}.mp4`);

    // Write the file first. Without a valid lease there is no charge.
    const { rows: [row] } = await pool.query<{ ok: boolean }>('select app.finish_job($1, $2) as ok', [id, claim.lease]);
    if (!row?.ok) { log('warn', 'job_lease_lost', context); return; }
    metrics.jobAttempts.inc({ result: 'succeeded' });
    metrics.jobSeconds.observe((performance.now() - started) / 1000);
    log('info', 'job_succeeded', { ...context, ms: Math.round(performance.now() - started) });
  } catch (error) {
    const { rows: [row] } = await pool.query<{ outcome: string }>('select app.fail_attempt($1, $2, $3) as outcome', [id, claim.lease, errorText(error).slice(0, 200)]);
    const outcome = row!.outcome;
    if (outcome === 'lost') { log('warn', 'job_lease_lost', context); return; }
    metrics.jobAttempts.inc({ result: outcome });
    log(outcome === 'failed' ? 'error' : 'warn', outcome === 'failed' ? 'job_failed' : 'job_retry', { ...context, error: errorText(error) });
    throw outcome === 'failed' ? new UnrecoverableError(errorText(error)) : error;
  } finally {
    clearInterval(renew);
  }
}

// Simulated generation: sleeps 30 to 90 seconds.
async function generate(claim: Claim, signal: AbortSignal): Promise<void> {
  const fails = claim.fault === 'always' || (claim.fault === 'once' && claim.attempt === 1);
  const seconds = fails ? Math.min(3, range.max) : range.min + Math.random() * (range.max - range.min);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, seconds * 1000);
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Lease lost')); }, { once: true });
  });
  if (fails) throw new Error('Simulated model error');
}

const worker = new Worker<{ id: string }>(QUEUE, run, {
  connection,
  concurrency: num('WORKER_CONCURRENCY', 5),
  lockDuration: LEASE_SECONDS * 1000,
  stalledInterval: 15_000,
  maxStalledCount: 10,  // attempts are counted in Postgres
});
worker.on('error', (error) => log('error', 'worker_error', { error: errorText(error) }));

// Every 15 s: rescue abandoned jobs and publish metrics.
async function reconcile(): Promise<void> {
  try {
    const { rows } = await pool.query<{ job_id: string; action: 'requeue' | 'released' }>('select * from app.reconcile($1, $2)',
      [num('RECONCILE_QUEUED_SECONDS', 60), num('RECONCILE_MAX_AGE_SECONDS', 3600)]);
    for (const { job_id, action } of rows) {
      if (action === 'released') {
        metrics.reconciled.inc({ action });
        log('warn', 'job_released', { job_id });
      } else if (!(await queue.getJob(job_id))) {
        await queue.add('generate', { id: job_id }, { jobId: job_id, attempts: 10, backoff: { type: 'exponential', delay: 2_000, jitter: 0.5 }, removeOnComplete: true, removeOnFail: true });
        metrics.reconciled.inc({ action });
        log('warn', 'job_requeued', { job_id });
      }
    }
    const { rows: [stats] } = await pool.query('select * from app.ops_stats()');
    metrics.queued.set(Number(stats.queued));
    metrics.running.set(Number(stats.running));
    metrics.oldest.set(stats.oldest_queued_seconds);
    metrics.mismatched.set(Number(stats.mismatched_wallets));
    metrics.heartbeat.setToCurrentTime();
  } catch (error) {
    log('error', 'reconcile_failed', { error: errorText(error) });
  }
}
const loop = setInterval(reconcile, 15_000);
void reconcile();

serveMetrics();
log('info', 'started', { concurrency: worker.opts.concurrency, seconds: range });

// Finish running jobs, then exit.
process.on('SIGTERM', async () => {
  log('info', 'stopping');
  clearInterval(loop);
  await worker.close();
  await Promise.allSettled([queue.close(), pool.end()]);
  process.exit(0);
});
