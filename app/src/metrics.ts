import { createServer } from 'node:http';
import { Counter, Gauge, Histogram, collectDefaultMetrics, register } from '@prometheus-io/client';
import { env, num } from './config.ts';
import { LIMITS } from './limits.ts';

collectDefaultMetrics();
new Gauge({ name: 'app_info', help: 'Running release', labelNames: ['release'] }).set({ release: env.release }, 1);

const counter = <L extends string>(name: string, help: string, labelNames: L[] = []) => new Counter<L>({ name, help, labelNames });

export const metrics = {
  http: new Histogram({
    name: 'http_request_seconds', help: 'API response time', labelNames: ['method', 'route', 'status'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  }),
  signups: counter('signups_total', 'Accounts created'),
  logins: counter('logins_total', 'Login attempts', ['result']),
  jobsCreated: counter('jobs_created_total', 'Jobs accepted by POST /api/generate'),
  denied: counter('authz_denied_total', 'Requests refused by an access rule', ['kind']),
  limited: counter('rate_limited_total', 'Requests refused by an application limit', ['limit']),
  honeypot: counter('honeypot_hits_total', 'Requests to addresses no person is shown'),
  clientErrors: counter('client_errors_total', 'Errors reported by browsers', ['kind']),
  adminActions: counter('admin_actions_total', 'Admin functions used', ['action']),
  jobAttempts: counter('job_attempts_total', 'Finished attempts', ['result']),
  jobSeconds: new Histogram({ name: 'job_run_seconds', help: 'Time spent generating', buckets: [5, 15, 30, 45, 60, 75, 90, 120] }),
  jobWait: new Histogram({ name: 'job_wait_seconds', help: 'Time from click to start', buckets: [1, 5, 15, 30, 60, 120, 300, 600] }),
  reconciled: counter('jobs_reconciled_total', 'Jobs picked up by the reconciler', ['action']),
  heartbeat: new Gauge({ name: 'worker_heartbeat_seconds', help: 'Unix time of the last worker loop' }),
  queued: new Gauge({ name: 'jobs_queued', help: 'Jobs waiting' }),
  running: new Gauge({ name: 'jobs_running', help: 'Jobs running' }),
  oldest: new Gauge({ name: 'jobs_oldest_queued_seconds', help: 'Age of the oldest waiting job' }),
  mismatched: new Gauge({ name: 'wallets_mismatched', help: 'Wallets that do not match the ledger. Must be 0' }),
  // Edge, filled by ops.ts
  edge: new Histogram({
    name: 'edge_request_seconds', help: 'Response time as users see it', labelNames: ['route', 'status'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60],
  }),
  pageLoads: counter('page_loads_total', 'Times the web page was opened'),
  canary: new Gauge({ name: 'canary_ok', help: 'Outside check of the released web page', labelNames: ['check'] as const }),
  dependencyFindings: new Gauge({ name: 'dependency_findings', help: 'Fixable findings in the last image scan', labelNames: ['severity'] as const }),
};

// Start at zero, or rate() misses the first event.
for (const kind of ['object', 'admin', 'session', 'origin']) metrics.denied.inc({ kind }, 0);
for (const kind of ['api_unreachable', 'api_error', 'script', 'csp']) metrics.clientErrors.inc({ kind }, 0);
for (const limit of Object.keys(LIMITS)) metrics.limited.inc({ limit }, 0);
for (const result of ['ok', 'bad']) metrics.logins.inc({ result }, 0);
for (const result of ['succeeded', 'retry', 'failed']) metrics.jobAttempts.inc({ result }, 0);

// Separate port, only on the monitoring network.
export function serveMetrics(): void {
  createServer(async (_req, res) => {
    res.setHeader('content-type', register.contentType);
    res.end(await register.metrics());
  }).listen(num('METRICS_PORT', 9100));
}
