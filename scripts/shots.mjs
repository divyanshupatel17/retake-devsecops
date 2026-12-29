// Usage: node scripts/shots.mjs incident|dashboard|app
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { BASE, demoPassword } from './client.mjs';

const [what = 'dashboard', name = what] = process.argv.slice(2);
const file = (part) => `docs/visuals/${part}.png`;
const browser = await chromium.launch({ channel: 'chrome' });
const open = async (width, height, scale = 1.5) => (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale })).newPage();

async function grafana(minutes, name) {
  const page = await open(1500, 1640, 1);
  await page.goto('http://localhost:3000/login');
  await page.locator('input[name=user]').fill('admin');
  await page.locator('input[name=password]').fill(readFileSync('.secrets/grafana_password', 'utf8').trim());
  await page.locator('button[type=submit]').click();
  await page.waitForURL((url) => !url.pathname.includes('login'));
  await page.goto(`http://localhost:3000/d/studio?kiosk&theme=light&from=now-${minutes}m&to=now`);
  await page.waitForTimeout(6000);
  await page.screenshot({ path: file(name) });
}
if (what === 'dashboard') await grafana(process.env.MINUTES ?? 15, name);
if (what === 'incident') {
  const alerts = await open(1300, 900);
  await alerts.goto('http://localhost:9090/alerts?state=firing');
  await alerts.waitForTimeout(2500);
  await alerts.getByText('ReleasedPageBroken', { exact: true }).click();
  await alerts.waitForTimeout(800);
  await Promise.all([alerts.screenshot({ path: file('alert-firing') }), grafana(10, 'dashboard-incident')]);
}
if (what === 'app') {
  const shoot = async (email, name, width, height) => {
    const page = await open(width, height);
    await page.goto(BASE);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(demoPassword());
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByText('Your videos').waitFor();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: file(name) });
  };
  await Promise.all([shoot('alice@example.test', 'app', 1280, 860), shoot('bob@example.test', 'app-phone', 390, 844)]);
}
await browser.close();
