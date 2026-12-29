// Starts at the page and uses the API address found in its JavaScript, like a browser does.
import { badAddresses } from '../app/src/bundle.ts';
import { BASE, Client, demoPassword } from './client.mjs';

const step = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail && ` (${detail})`}`); if (!ok) process.exit(1); };

const visitor = new Client();
const page = await visitor.request('/');
const script = /<script[^>]+src="([^"]+)"/.exec(page.text)?.[1];
step('page opens', page.status === 200 && Boolean(script));
const wrong = badAddresses((await visitor.request(script)).text);
step('page calls only its own address', wrong.length === 0, wrong.join(', '));

const user = await new Client().login('alice@example.test', demoPassword());
const before = (await user.request('/api/me')).data;
step('sign in', before.email === 'alice@example.test');

const key = `smoke-${crypto.randomUUID()}`;
const first = await user.generate('demo-always-fails', 'Smoke test', key);
step('POST /api/generate answers with a job id', first.status === 202 && Boolean(first.data.id), `${first.status}`);
const again = await user.generate('demo-always-fails', 'Smoke test', key);
step('same click twice is one job', again.data.id === first.data.id);
const held = (await user.request('/api/me')).data;
step('credits are on hold once', held.available === before.available - 3, `${before.available} to ${held.available}`);
const job = await user.request(`/api/jobs/${first.data.id}`);
step('GET /api/jobs/{id}', job.status === 200, job.data.status);
await user.request('/api/logout', { method: 'POST' });
step('signed out means signed out', (await user.request('/api/me')).status === 401);
console.log(`Smoke test passed on ${BASE}`);
