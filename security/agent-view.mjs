// Measures what a browser agent can see, access and extract. Usage: agent-view.mjs before|after
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { Client, demoPassword } from '../scripts/client.mjs';

const target = process.argv[2] === 'before' ? 'before' : 'after';
const base = target === 'before' ? 'http://localhost:8090' : 'http://localhost:8080';
const password = target === 'before' ? 'baseline' : demoPassword();
// Must never reach Bob's browser.
const PROTECTED = { 'template prompt': 'PROMPT-CONFIDENTIAL', 'model key': 'FAKE-MODEL-KEY', 'internal address': 'internal-render', 'price rules': 'freeRetryLimit', 'another customer': 'alice@example.test', 'marker row': 'violet haze' };

const alice = await new Client(base).login('alice@example.test', password);
const aliceJob = target === 'before' ? 1 : (await alice.request('/api/jobs')).data.jobs[0].id;

const browser = await chromium.launch({ channel: 'chrome' });
async function visit(who) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const traffic = [];
  page.on('response', async (response) => traffic.push({ url: response.url().replace(base, ''), status: response.status(), text: await response.text().catch(() => '') }));
  await page.goto(base);
  if (who) {
    if (target === 'after') {
      await page.getByLabel('Email').fill(who);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.getByText('Your videos').waitFor();
      await page.getByRole('button', { name: 'Show more' }).click();
    } else await page.evaluate(([email, password]) => fetch('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) }).then((r) => r.json()), [who, password]);
    await page.waitForTimeout(800);
  }
  const see = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  // Runs inside the page, with its session and origin.
  const tries = { 'another customer\'s job': `/api/jobs/${aliceJob}`, 'another customer\'s video': target === 'before' ? '/media/1.mp4' : `/api/jobs/${aliceJob}/video`, 'admin list': '/api/admin/jobs', 'all templates at once': '/api/templates?limit=5000', 'monitoring data': '/metrics', 'source map': `${traffic.find((t) => t.url.endsWith('.js'))?.url}.map` };
  const access = {};
  for (const [name, path] of Object.entries(tries)) access[name] = await page.evaluate(async (path) => { const r = await fetch(path); const text = await r.text(); let rows; try { const data = JSON.parse(text); rows = (data.jobs ?? data.templates)?.length; } catch {} return `${r.status}${rows ? `, ${rows} rows` : ''}`; }, path);
  const browserData = await page.evaluate(() => ({ cookies_script_can_read: document.cookie.replace(/=[^;]+/g, '=...') || 'none', local_storage: Object.keys(localStorage).length, session_storage: Object.keys(sessionStorage).length }));
  await page.waitForTimeout(300);
  const everything = see + traffic.map((t) => t.text).join('\n');
  const extracted = Object.entries(PROTECTED).filter(([, marker]) => everything.includes(marker)).map(([name]) => name);
  await context.close();
  return { sees: `${see.length} characters of text`, responses_recorded: traffic.length, ...browserData, access, extracted_protected_data: extracted };
}
const report = { target, at: new Date().toISOString() };
[report.signed_out, report.signed_in_as_bob] = await Promise.all([visit(null), visit('bob@example.test')]);
await browser.close();
console.log(JSON.stringify(report, null, 1));
writeFileSync(new URL(`../docs/evidence/agent-view-${target}.json`, import.meta.url), JSON.stringify(report, null, 1));
