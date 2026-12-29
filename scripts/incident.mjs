import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { BASE, Client, demoPassword, sleep } from './client.mjs';

const good = process.argv[2];
const compose = (release, ...args) => execFileSync('docker', ['compose', ...args], { env: { ...process.env, RELEASE: release }, stdio: 'pipe' });
const firing = async () => (await (await fetch('http://localhost:9090/api/v1/alerts')).json()).data.alerts.filter((a) => a.state === 'firing').map((a) => a.labels.alertname);
const WANTED = ['ReleasedPageBroken', 'BrowsersCannotReachApi', 'NobodyIsGenerating'];
const PEOPLE = [11, 12, 13, 14, 15, 16].map((n) => `load${n}@example.test`);
// Sign in once to stay below the login limit.
const owners = await Promise.all(PEOPLE.map((email) => new Client().login(email)));
const wallets = async () => Promise.all(owners.map(async (user) => (await user.request('/api/me')).data.available));

while ((await firing()).some((name) => WANTED.includes(name))) await sleep(5000);
// Normal traffic first, or NobodyIsGenerating fires too early.
const healthy = await new Client().login('load17@example.test');
const { data: { templates } } = await healthy.request('/api/templates');
if ((await healthy.generate(templates[0].slug)).status !== 202) throw new Error('The system must work before the incident');
await sleep(10_000);  // wait for a scrape
const before = await wallets();

const start = Date.now();
const since = () => Math.round((Date.now() - start) / 1000);
compose('incident', 'up', '-d', '--no-deps', '--no-build', '--wait', 'edge');
console.log(`${since()} s  broken page is live`);

const browser = await chromium.launch({ channel: 'chrome' });
const seen = {}; let clicks = 0, message = '', stop = false;
const people = (async () => {
  for (let n = 0; !stop; n++) {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.goto(BASE);
      await page.getByLabel('Email').fill(PEOPLE[n % PEOPLE.length]);
      await page.getByLabel('Password').fill(demoPassword());
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.getByLabel('Product name').fill('Oak desk lamp');
      await page.getByRole('button', { name: /^Generate video/ }).click();
      message = await page.getByRole('alert').innerText({ timeout: 8000 });
      clicks++;
    } catch (error) { console.log(`   a click did not finish: ${String(error).slice(0, 90)}`); }
    await context.close();
    await sleep(16_000);
  }
})();

while (WANTED.some((name) => !(name in seen)) && since() < 420) {
  for (const name of await firing()) if (WANTED.includes(name) && !(name in seen)) { seen[name] = since(); console.log(`${seen[name]} s  ALERT ${name}`); }
  await sleep(1000);
}
if (process.env.SHOTS) execFileSync('node', ['scripts/shots.mjs', 'incident'], { stdio: 'inherit' });
stop = true; await people; await browser.close();

const back = Date.now();
execFileSync('bash', ['scripts/rollback.sh', good], { stdio: 'pipe' });
const rollback = Math.round((Date.now() - back) / 1000);
console.log(`Rolled back and tested in ${rollback} s`);
const after = await wallets();
const report = {
  at: new Date(start).toISOString(), alert_seconds_after_release: seen, clicks_that_failed: clicks, person_saw: message,
  rollback_seconds_with_smoke_test: rollback, credits_before: before, credits_after: after, credits_lost: before.reduce((sum, n, i) => sum + n - after[i], 0),
};
console.log(JSON.stringify(report, null, 1));
writeFileSync('docs/evidence/incident.json', JSON.stringify(report, null, 1));
process.exit(Object.keys(seen).length === WANTED.length && report.credits_lost === 0 && Object.values(seen).every((s) => s < 300) ? 0 : 1);
