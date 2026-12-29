// Renders docs/visuals/*.html to PNG.
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
const names = process.argv.length > 2 ? process.argv.slice(2) : ['architecture', 'trust-boundaries', 'risk-map', 'before-after'];
const browser = await chromium.launch({ channel: 'chrome' });
await Promise.all(names.map(async (name) => {
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1.6 })).newPage();
  await page.goto(pathToFileURL(`docs/visuals/${name}.html`).href);
  await page.locator('main').screenshot({ path: `docs/visuals/${name}.png` });
}));
await browser.close();
