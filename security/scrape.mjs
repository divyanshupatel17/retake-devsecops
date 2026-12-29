// Scraping test on our own demo data. Run with scripts/scrape.sh.
import { request } from 'node:http';
import { createHash } from 'node:crypto';

const BASE = process.env.BASE, SECONDS = 20, TARGET = process.env.TARGET;
const ip = (n) => `${process.env.NET}.${100 + n}`;
function get(path, address, { method = 'GET', body, cookie } = {}) {
  const { hostname, port } = new URL(BASE);
  return new Promise((resolve) => {
    const req = request({ hostname, port, path, method, localAddress: address, headers: { host: process.env.HOST_HEADER, origin: `http://${process.env.HOST_HEADER}`, ...(body && { 'content-type': 'application/json' }), ...(cookie && { cookie }) } }, (res) => {
      let text = ''; res.on('data', (part) => { text += part; }); res.on('end', () => { let data = {}; try { data = JSON.parse(text); } catch {} resolve({ status: res.statusCode, data, cookie: res.headers['set-cookie']?.[0].split(';')[0] }); });
    });
    req.on('error', () => resolve({ status: 0, data: {} }));
    req.end(body);
  });
}
function solve({ body, bits, mac }) { for (let counter = 0; ; counter++) if (createHash('sha256').update(`${body}:${counter}`).digest().readUInt32BE(0) >>> (32 - bits) === 0) return { body, mac, counter }; }

async function crawl(addresses, { solves = false } = {}) {
  const found = new Set(), statuses = {}, end = Date.now() + SECONDS * 1000, began = Date.now();
  let prompts = 0, solvedMs = 0, solved = 0, after = 0, complete = 0;
  const one = async (address) => {
    while (Date.now() < end && !complete) {
      const from = after; after += 24;
      const path = TARGET === 'before' ? '/api/templates?limit=5000' : `/api/templates?after=${from % 1224}`;
      const { status, data } = await get(path, address);
      statuses[status] = (statuses[status] ?? 0) + 1;
      for (const row of data.templates ?? []) { found.add(row.slug); if (row.prompt) prompts++; }
      if (found.size >= 1200) complete = Date.now() - began;
      if (data.challenge && solves) {
        const t = performance.now(); const answer = solve(data.challenge); solvedMs += performance.now() - t; solved++;
        await get('/api/challenge/pass', address, { method: 'POST', body: JSON.stringify(answer) });
      }
    }
  };
  await Promise.all(addresses.flatMap((address) => [one(address), one(address)]));
  return { addresses: addresses.length, templates: found.size, of: 1202, with_prompt: prompts, ...(complete && { complete_after_ms: complete }), statuses, ...(solved && { challenges_solved: solved, cpu_ms: Math.round(solvedMs) }) };
}

const report = { target: TARGET, at: new Date().toISOString(), seconds_each: SECONDS };
// Separate addresses, so the parts do not share limits.
[report.one_fast, report.one_that_solves, report.forty_addresses] = await Promise.all([
  crawl([ip(0)]), crawl([ip(1)], { solves: true }), crawl(Array.from({ length: 40 }, (_, i) => ip(10 + i)))]);
if (TARGET === 'after') {
  const trap = await get('/api/templates/export', ip(2));
  report.hidden_link = { trap: trap.status, next_normal_request: (await get('/api/templates', ip(2))).status };
  // The limit per email must hold across addresses.
  const codes = {};
  await Promise.all(Array.from({ length: 30 }, async (_, i) => { const { status } = await get('/api/login', ip(60 + i), { method: 'POST', body: JSON.stringify({ email: 'nobody@example.test', password: `guess ${i}` }) }); codes[status] = (codes[status] ?? 0) + 1; }));
  report.password_guess_from_30_addresses = codes;
  // Each account reads a quarter, below the speed limits.
  const seen = new Set(), answers = {}; let prompts = 0;
  await Promise.all([0, 1, 2, 3].map(async (i) => {
    const address = ip(95 + i);
    const { cookie, status } = await get('/api/login', address, { method: 'POST', body: JSON.stringify({ email: `load${41 + i}@example.test`, password: process.env.PASSWORD }) });
    if (status !== 200) throw new Error(`login ${status}`);
    for (let page = 0; page < 17; page++) {
      const answer = await get(`/api/templates?after=${(i * 13 + page) * 24}`, address, { cookie });
      answers[answer.status] = (answers[answer.status] ?? 0) + 1;
      for (const row of answer.data.templates ?? []) { seen.add(row.slug); if (row.prompt) prompts++; }
    }
  }));
  report.four_signed_in_accounts = { templates: seen.size, of: 1202, with_prompt: prompts, statuses: answers };
}
console.log(JSON.stringify(report, null, 1));
