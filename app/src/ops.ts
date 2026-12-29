// Turns the edge log into metrics, checks the released page, and logs alerts.
import { createSocket } from 'node:dgram';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { badAddresses } from './bundle.ts';
import { env, num } from './config.ts';
import { errorText, log } from './log.ts';
import { metrics, serveMetrics } from './metrics.ts';

const EDGE = process.env.EDGE_URL ?? 'http://edge:8080';

export function routeOf(path: string): string {
  if (!path.startsWith('/api/')) return path === '/' ? 'page' : 'static';
  return path.split('?')[0]!.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27}/g, '/:id').split('/').slice(0, 6).join('/');
}
const KNOWN = /^\/api\/(me|login|logout|signup|challenge(\/pass)?|credits|templates(\/export)?|uploads|generate|jobs(\/:id(\/video)?)?|admin\/jobs(\/:id\/refund)?|telemetry|csp-report|healthz)$/;

const socket = createSocket('udp4');
socket.on('message', (packet) => {
  try {
    const text = packet.toString();
    const line = JSON.parse(text.slice(text.indexOf('{')));
    if (line.agent === 'studio-canary') return;
    const route = routeOf(line.path);
    // One label for unknown paths, or a scanner creates endless series.
    const label = route === 'page' || route === 'static' || KNOWN.test(route) ? route : 'other';
    metrics.edge.observe({ route: label, status: line.status }, Number(line.seconds));
    if (route === 'page' && line.status === 200) metrics.pageLoads.inc();
  } catch (error) {
    log('warn', 'bad_edge_log_line', { error: errorText(error) });
  }
});
socket.bind(5140);

async function canary(): Promise<void> {
  const get = (url: string) => fetch(url, { headers: { 'user-agent': 'studio-canary' }, signal: AbortSignal.timeout(5_000) });
  const result = { page: false, bundle: false, api: false };
  let found: string[] = [];
  try {
    const page = await get(EDGE);
    const script = /<script[^>]+src="([^"]+)"/.exec(await page.text())?.[1];
    result.page = page.ok && Boolean(script);
    if (script) {
      found = badAddresses(await (await get(new URL(script, EDGE).href)).text());
      result.bundle = found.length === 0;
    }
    result.api = (await get(`${EDGE}/api/templates`)).ok;
  } catch (error) {
    log('warn', 'canary_error', { error: errorText(error) });
  }
  for (const [check, ok] of Object.entries(result)) metrics.canary.set({ check }, ok ? 1 : 0);
  if (!result.page || !result.bundle || !result.api) log('error', 'canary_failed', { ...result, bad_addresses: found });
}
setInterval(canary, num('CANARY_SECONDS', 15) * 1000);
void canary();

// Written by scripts/scan.sh.
async function dependencies(): Promise<void> {
  try {
    const report = JSON.parse(await readFile('/reports/summary.json', 'utf8'));
    for (const severity of ['CRITICAL', 'HIGH']) metrics.dependencyFindings.set({ severity }, report[severity] ?? 0);
  } catch { /* no scan yet */ }
}
setInterval(dependencies, 15_000);
void dependencies();

createServer((req, res) => {
  let body = '';
  req.on('data', (part) => { body += part; });
  req.on('end', () => {
    try {
      for (const alert of JSON.parse(body).alerts ?? []) {
        log(alert.status === 'firing' ? 'error' : 'info', 'alert', {
          status: alert.status, name: alert.labels.alertname, severity: alert.labels.severity,
          summary: alert.annotations.summary, runbook: alert.annotations.runbook, starts_at: alert.startsAt,
        });
      }
      res.end('ok');
    } catch { res.writeHead(400).end(); }
  });
}).listen(8081);

serveMetrics();
log('info', 'started', { release: env.release });
