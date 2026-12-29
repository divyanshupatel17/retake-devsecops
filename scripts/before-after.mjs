// Builds docs/visuals/before-after.html from the evidence files.
import { readFileSync, writeFileSync } from 'node:fs';
const read = (path) => JSON.parse(readFileSync(`docs/evidence/${path}.json`, 'utf8'));
const [load1, load2, scrape1, scrape2, incident] = ['load/1-before', 'load/3-queue-50-slots', 'scrape-before', 'scrape-after', 'incident'].map(read);
const alerts = Object.values(incident.alert_seconds_after_release).sort((a, b) => a - b);
const n = (value) => value.toLocaleString('en-US');
const bar = (label, value, max, text, kind) => `<div class="row"><span class="who">${label}</span><span class="track"><i class="${kind}" style="width:${Math.max(value / max * 100, 0.4)}%"></i><b>${text}</b></span></div>`;
const block = (title, change, rows) => `<section><div><h2>${title}</h2><p>${change}</p></div><div>${rows.map(([what, max, before, after]) => `<div class="what">${what}</div>${bar('Before', before[0], max, before[1], 'bad')}${bar('After', after[0], max, after[1], 'good')}`).join('')}</div></section>`;

writeFileSync('docs/visuals/before-after.html', `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="base.css"><style>
section{border-top:1.6px solid var(--ink);padding:20px 0 26px;display:grid;grid-template-columns:410px 1fr;column-gap:50px}
h2{font-size:24px;line-height:1.25;margin:0}section p{margin:8px 0 0;color:var(--soft);font-size:17px}
.what{font-weight:600;margin:0 0 5px}.row+.what{margin-top:18px}
.row{display:grid;grid-template-columns:70px 1fr;align-items:center;margin:4px 0}.who{color:var(--soft);font-size:16px}
.track{display:flex;align-items:center;gap:10px;padding-right:285px}.track i{height:22px;flex:none}.track b{font-weight:600;font-size:17px;white-space:nowrap}
.bad{background:#b8452f}.good{background:var(--green)}</style>
<main><h1>Before and after</h1><p class="lead">The same test ran against both systems. "Before" is a small copy of the design in the brief with common mistakes. The last one compares with the times in the brief.</p>
${block('50 people click Generate together', 'Fix: answer at once with a job id, make the video in a worker, and charge only when it exists.', [
  ['People who got a video', 50, [load1.videos_received, `${load1.videos_received} of 50`], [load2.videos_received, `${load2.videos_received} of 50`]],
  ['Credits paid for nothing', load1.credits_paid_for_nothing, [load1.credits_paid_for_nothing, `${load1.credits_paid_for_nothing}`], [load2.credits_paid_for_nothing, `${load2.credits_paid_for_nothing}`]]])}
${block('A script without login copies the template library', 'Fix: the API cannot read prompts, and it limits how much each address and account can read.', [
  ['Templates copied, out of 1,202', 1202, [scrape1.one_fast.templates, `${n(scrape1.one_fast.templates)} in ${(scrape1.one_fast.complete_after_ms / 1000).toFixed(1)} s, with secret prompts`], [scrape2.forty_addresses.templates, `${scrape2.forty_addresses.templates}, no prompts, even with 40 addresses`]]])}
${block('A release calls the wrong address', 'Fix: the build is refused. If it gets out anyway, three separate alerts look from outside.', [
  ['Time from the first failure until somebody knows', 140 * 60, [140 * 60, '2 h 20 min, from a customer'], [alerts[0], `${alerts[0]} s for the first alert, ${Math.floor(alerts.at(-1) / 60)} min ${alerts.at(-1) % 60} s for the third`]]])}
</main>`);
