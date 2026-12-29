// Usage: node security/attack.mjs before|after. Writes docs/evidence/attack-<target>.json
import { writeFileSync } from 'node:fs';
import { Client, demoPassword } from '../scripts/client.mjs';

const target = process.argv[2] === 'before' ? 'before' : 'after';
const base = target === 'before' ? 'http://localhost:8090' : 'http://localhost:8080';
const password = target === 'before' ? 'baseline' : demoPassword();
const results = [];
const check = async (id, question, run) => {
  const [exposed, evidence] = await run();
  results.push({ id, question, result: exposed ? 'EXPOSED' : 'safe', evidence });
  console.log(`${exposed ? 'EXPOSED' : 'safe   '} ${id} ${question}\n        ${evidence}`);
};

const [alice, bob] = await Promise.all(['alice', 'bob'].map((name) => new Client(base).login(`${name}@example.test`, password)));
const nobody = new Client(base);
const credits = async (user) => (await user.request('/api/me')).data.available;

// "before" keeps the request open, so do not await.
let job;
if (target === 'before') {
  void alice.generate('template-1', 'Alice secret launch').catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 400));
  job = (await alice.request('/api/admin/jobs')).data.jobs.at(-1).id;
} else job = (await alice.generate('demo-always-fails', 'Alice secret launch')).data.id;

// A fresh system needs up to 90 s for this.
const finished = async () => (await alice.request('/api/jobs')).data.jobs?.find((item) => item.status === 'succeeded')?.id;
let video = target === 'before' ? 1 : await finished();
if (!video) {
  const { data } = await alice.request('/api/templates');
  await alice.generate(data.templates[0].slug, 'Alice finished video');
  while (!(video = await finished())) await new Promise((resolve) => setTimeout(resolve, 2000));
}

await check('F-01', 'Does a failed video cost credits?', async () => {
  const before = await credits(bob);
  const created = await bob.generate('demo-always-fails', 'Fails');
  for (let i = 0; i < 30 && target === 'after'; i++) {
    if ((await bob.request(`/api/jobs/${created.data.id}`)).data.status === 'failed') break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const after = await credits(bob);
  return [after < before, `Bob had ${before} credits, the job failed, Bob has ${after}`];
});
await check('F-02', 'Can Bob read Alice\'s job by its id?', async () => {
  const { status, data } = await bob.request(`/api/jobs/${job}`);
  return [status === 200, `GET /api/jobs/${job} as Bob: ${status} ${status === 200 ? `product "${data.product}", email ${data.email}` : JSON.stringify(data)}`];
});
await check('F-03', 'Can a normal account use admin functions?', async () => {
  const { status, data } = await bob.request('/api/admin/jobs');
  return [status === 200, `GET /api/admin/jobs as Bob: ${status}${status === 200 ? `, ${data.jobs.length} jobs of all customers` : ''}`];
});
await check('F-04', 'Are prompts, keys or internal addresses in the web page?', async () => {
  const page = (await nobody.request('/')).text;
  const scripts = [...page.matchAll(/src="([^"]+\.js)"/g)].map((match) => match[1]);
  const source = page + (await Promise.all(scripts.map(async (path) => (await nobody.request(path)).text))).join('');
  const found = ['PROMPT-CONFIDENTIAL', 'FAKE-MODEL-KEY', '.local:8000', 'freeRetryLimit'].filter((text) => source.includes(text));
  return [found.length > 0, `${scripts.length} script, ${source.length} characters. Found: ${found.join(', ') || 'nothing'}`];
});
await check('F-05', 'Does the API return the secret prompt of a template?', async () => {
  const { data } = await nobody.request('/api/templates?limit=5000');
  const fields = Object.keys(data.templates?.[0] ?? {});
  return [fields.includes('prompt'), `One request, no login: ${data.templates?.length ?? 0} templates with fields ${fields.join(', ')}`];
});
await check('F-06', 'Can anyone else open Alice\'s finished video?', async () => {
  const path = target === 'before' ? `/media/${video}.mp4` : `/api/jobs/${video}/video`;
  const got = {};
  for (const [name, who] of Object.entries({ 'no login': nobody, Bob: bob })) { const r = await who.request(path); got[name] = `${r.status} ${r.headers.get('content-type')?.split(';')[0]}`; }
  if (target === 'after') got['guessed folder'] = String((await nobody.request('/media/results/')).status);
  return [Object.values(got).some((line) => line.startsWith('200')), `${path}: ${Object.entries(got).map(([who, line]) => `${who} ${line}`).join(', ')}`];
});
await check('F-09', 'Do errors show how the system is built?', async () => {
  const answers = [await bob.request('/api/generate', { method: 'POST', body: '{bad json', headers: { 'content-type': 'application/json', 'idempotency-key': 'attack-0001' } }), await nobody.request('/api/login', { method: 'POST', body: 'x' })];
  const leak = answers.find((answer) => /\bat .+:\d+:\d+|node_modules|file:\/\//.test(answer.text));
  return [Boolean(leak), leak ? leak.text.slice(0, 130) : answers.map((answer) => `${answer.status} ${answer.text.trim().slice(0, 60)}`).join(' | ')];
});
await check('F-10', 'Is a web page accepted as a product photo?', async () => {
  const { status, text } = await bob.request('/api/uploads', { method: 'POST', body: '<html><script>alert(1)</script></html>', headers: { 'content-type': 'image/png' } });
  return [status === 201, `HTML sent as image/png: ${status} ${text.slice(0, 60)}`];
});
await check('F-11', 'Can another website make a signed-in browser start a job?', async () => {
  const before = target === 'before' ? await credits(alice) : 0;
  const request = alice.request('/api/generate', { json: { template: target === 'before' ? 'template-1' : 'demo-always-fails', product: 'x' }, headers: { origin: 'https://evil.example', 'idempotency-key': crypto.randomUUID() } });
  if (target === 'before') { void request.catch(() => {}); await new Promise((resolve) => setTimeout(resolve, 400)); const now = await credits(alice); return [now < before, `POST with Origin evil.example: accepted, credits ${before} to ${now}`]; }
  const { status, data } = await request;
  return [status < 300, `POST with Origin evil.example: ${status} ${JSON.stringify(data)}`];
});
await check('F-12', 'Can the page be framed, or run foreign scripts?', async () => {
  const { headers } = await nobody.request('/');
  const missing = ['content-security-policy', 'x-content-type-options', 'referrer-policy'].filter((name) => !headers.get(name));
  return [missing.length > 0, missing.length ? `Missing: ${missing.join(', ')}` : headers.get('content-security-policy').slice(0, 90)];
});
await check('F-13', 'Can a script read the login cookie?', async () => {
  const response = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ email: 'alice@example.test', password }) });
  const cookie = response.headers.get('set-cookie') ?? '';
  return [!/httponly/i.test(cookie), cookie.replace(/=[^;]+/, '=...').slice(0, 110)];
});
await check('F-08', 'Can someone keep guessing one account\'s password?', async () => {
  const codes = {};
  for (let i = 0; i < 25; i++) { const { status } = await new Client(base).request('/api/login', { json: { email: 'victim@example.test', password: `guess-${i}` } }); codes[status] = (codes[status] ?? 0) + 1; }
  return [!codes[429], `25 guesses, answers by status: ${JSON.stringify(codes)}`];
});
if (target === 'after') await check('WAF', 'Does the edge let known attack patterns through?', async () => {
  const tries = { 'SQL injection': "/api/templates?after=1' OR '1'='1' UNION SELECT password_hash FROM users--", 'script': '/api/templates?after=<script>alert(1)</script>', 'path traversal': '/api/templates?after=../../../../etc/passwd', 'named AI crawler': '/api/templates' };
  const got = [];
  for (const [name, path] of Object.entries(tries)) got.push([name, (await nobody.request(encodeURI(path), { headers: name.includes('AI') ? { 'user-agent': 'Mozilla/5.0; compatible; GPTBot/1.2' } : {} })).status]);
  return [got.some(([, status]) => status !== 403), got.map(([name, status]) => `${name}: ${status}`).join(', ')];
});

// Normal use must still work.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const works = {
  'real photo is accepted': (await bob.request('/api/uploads', { method: 'POST', body: png, headers: { 'content-type': 'image/png' } })).status === 201,
  'Alice opens her own video': (await alice.request(target === 'before' ? `/media/${video}.mp4` : `/api/jobs/${video}/video`)).status === 200,
  'Alice reads her own job': (await alice.request(`/api/jobs/${job}`)).status === 200,
};
for (const [name, ok] of Object.entries(works)) console.log(`${ok ? 'works  ' : 'BROKEN '} ${name}`);

const exposed = results.filter((result) => result.result === 'EXPOSED').length;
console.log(`\n${target}: ${exposed} of ${results.length} exposed`);
writeFileSync(new URL(`../docs/evidence/attack-${target}.json`, import.meta.url), JSON.stringify({ target, base, at: new Date().toISOString(), exposed, works, results }, null, 1));
process.exit(target === 'after' && (exposed || Object.values(works).includes(false)) ? 1 : 0);
