// 50 users click Generate at once, each from its own address. Run with load/run.sh.
import exec from 'k6/execution';
import http from 'k6/http';
import { sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const BEFORE = __ENV.TARGET === 'before';
const BASE = 'http://edge:8080';
const JOBS = Number(__ENV.JOBS || 1);
const headers = { host: __ENV.HOST_HEADER, origin: `http://${__ENV.HOST_HEADER}`, 'content-type': 'application/json' };

const answer = new Trend('answer_ms');  // click to first answer
const ready = new Trend('ready_ms');  // click to finished video
const videos = new Counter('videos_received');
const noVideo = new Counter('videos_not_received');
const creditsLost = new Counter('credits_paid_for_nothing');
const pollErrors = new Counter('status_checks_failed');
const statuses = { 200: new Counter('status_200'), 202: new Counter('status_202'), 429: new Counter('status_429'), 502: new Counter('status_502'), 504: new Counter('status_504'), other: new Counter('status_other') };

export const options = {
  scenarios: { clicks: { executor: 'per-vu-iterations', vus: 50, iterations: 1, maxDuration: '12m' } },
  summaryTrendStats: ['min', 'med', 'p(95)', 'max'],
  thresholds: { videos_received: ['count>0'] },
};

export function setup() {
  const template = http.get(`${BASE}/api/templates`, { headers }).json('templates').find((t) => t.cost === 3 && !t.slug.startsWith('demo')).slug;
  return { template, start: Date.now() + 20_000 };
}

export default function ({ template, start }) {
  const user = exec.vu.idInTest;
  // Sign in first, so password hashing is not measured.
  sleep(Math.random() * 8);
  const login = http.post(`${BASE}/api/login`, JSON.stringify({ email: `load${user}@example.test`, password: __ENV.PASSWORD }), { headers });
  if (login.status !== 200) exec.test.abort(`login ${user}: ${login.status}`);
  const params = { headers: { ...headers, cookie: login.headers['Set-Cookie'].split(';')[0] }, timeout: '180s' };
  const balance = () => { const me = http.get(`${BASE}/api/me`, params).json(); return me.available + (me.reserved || 0); };
  const had = balance();
  let worth = 0;
  sleep(Math.max(0, start - Date.now()) / 1000);

  const open = [];
  const clicked = Date.now();
  for (let i = 0; i < JOBS; i++) {
    const res = http.post(`${BASE}/api/generate`, JSON.stringify({ template, product: `Load test ${user}` }),
      { ...params, headers: { ...params.headers, 'idempotency-key': `load-${user}-${i}-${clicked}` } });
    answer.add(res.timings.duration);
    (statuses[res.status] || statuses.other).add(1);
    if (res.status === 200) { videos.add(1); worth += 3; ready.add(Date.now() - clicked); }
    else if (res.status === 202) open.push(res.json('id'));
    else noVideo.add(1);
  }
  while (open.length) {
    sleep(3);
    for (const id of [...open]) {
      const res = http.get(`${BASE}/api/jobs/${id}`, params);
      if (res.status !== 200) { pollErrors.add(1); continue; }
      const job = res.json();
      if (job.status !== 'succeeded' && job.status !== 'failed') continue;
      open.splice(open.indexOf(id), 1);
      if (job.status === 'succeeded') { videos.add(1); worth += job.cost; ready.add(Date.now() - clicked); } else noVideo.add(1);
    }
  }
  creditsLost.add(had - balance() - worth);
}

export function handleSummary({ metrics, state }) {
  const n = (name) => metrics[name]?.values.count ?? 0;
  const t = (name) => Object.fromEntries(Object.entries(metrics[name]?.values ?? {}).map(([key, ms]) => [key, `${(ms / 1000).toFixed(ms < 1000 ? 3 : 1)} s`]));
  const report = {
    run: __ENV.NAME, at: new Date().toISOString(), people: 50, clicks: 50 * JOBS, setting: __ENV.SETTING,
    answers: Object.fromEntries([200, 202, 429, 502, 504, 'other'].map((s) => [s, n(`status_${s}`)]).filter(([, count]) => count)),
    videos_received: n('videos_received'), videos_not_received: n('videos_not_received'), credits_paid_for_nothing: n('credits_paid_for_nothing'),
    status_checks_failed: n('status_checks_failed'),
    click_to_answer: t('answer_ms'), click_to_video: t('ready_ms'),
    all_requests: n('http_reqs'), test_seconds: Math.round(state.testRunDurationMs / 1000),
  };
  const text = JSON.stringify(report, null, 1);
  return { stdout: `${text}\n`, [`/out/${__ENV.NAME}.json`]: text };
}
