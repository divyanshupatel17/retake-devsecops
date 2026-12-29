// Builds docs/findings.md and the risk map from security/findings.json.
import { readFileSync, writeFileSync } from 'node:fs';
const all = JSON.parse(readFileSync('security/findings.json', 'utf8'));
const ORIGIN = { brief: 'Brief', planted: 'Planted', found: '**Found**', open: 'Open' };
const link = (text) => text.split(', ').filter(Boolean).map((path) => { const name = path.split('/').pop(); return path.includes('*') || !path.includes('/') ? `\`${name}\`` : `[${name}](../${path})`; }).join(', ');
const table = (rows) => ['| # | Severity | Asset | Threat | Evidence before | Business impact | Fix | Owner | Retest |', '|---|---|---|---|---|---|---|---|---|',
  ...rows.map((f) => `| ${f.id} | ${f.severity} | ${f.asset} | ${f.threat} | ${f.before} | ${f.impact} | ${f.control} ([${f.where.split('/').pop()}](../${f.where})) | ${f.owner} | ${f.after}${f.evidence ? `. ${link(f.evidence)}` : ''} |`)].join('\n');
const of = (...from) => all.filter((f) => from.includes(f.from));
writeFileSync('docs/findings.md', `# Findings register

Generated from [\`security/findings.json\`](../security/findings.json) by \`node scripts/findings.mjs\`. Owners are roles.
Critical: all customers or product secrets. High: one customer's data or money. Medium: needs another step. Low: helps an attacker.

## Found during the work

Not planted. Tests, scans and reviews found these.

${table(of('found'))}

## In the "before" system

F-01 comes from the brief. F-02 to F-13 were added to \`baseline/\` on purpose, to run the same tests before and after.

${table(of('brief', 'planted'))}

## Open

${table(of('open'))}
`);

const esc = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const row = (f) => `<tr class="${f.from}"><td class="id">${f.id}</td><td><b>${esc(f.asset)}</b></td><td>${esc(f.threat)}</td><td><span class="sev ${f.severity}">${f.severity}</span>${esc(f.before)}</td><td>${esc(f.control)}</td><td>${f.from === 'open' ? `<span class="sev ${f.severity}">Open</span>Not fixed yet` : `<span class="sev ok">Fixed</span>${esc(f.after)}`}</td></tr>`;
writeFileSync('docs/visuals/risk-map.html', `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="base.css"><style>
main{width:1900px}table{border-collapse:collapse;width:100%;background:#fff;border:1.6px solid var(--ink)}
th{text-align:left;font-size:20px;padding:12px 16px;background:var(--ink);color:#fff}td{vertical-align:top;padding:11px 16px;border-top:1px solid var(--line);font-size:17px;line-height:1.32}
.id{color:var(--soft);white-space:nowrap}.sev{display:inline-block;font-weight:700;font-size:14.5px;color:#fff;padding:2px 9px;border-radius:4px;margin:0 9px 2px 0}
.Critical{background:#7d1a0d}.High{background:#b8452f}.Medium{background:#a06a00}.Low{background:#6b6a64}.ok{background:var(--green)}
.head td{background:#ece8dc;font-weight:700;font-size:18px;padding:9px 16px}</style>
<main><h1>Security assessment</h1><p class="lead">From left to right: what we protect, what can happen, what a test got before, what stops it, and what the same test got afterwards.</p>
<table><colgroup><col style="width:72px"><col style="width:170px"><col style="width:310px"><col style="width:480px"><col style="width:450px"><col></colgroup>
<tr><th></th><th>Asset</th><th>Threat</th><th>Evidence before</th><th>Control</th><th>Evidence after</th></tr>
<tr class="head"><td colspan="6">Found in my own work by tests, scans and review</td></tr>${of('found').map(row).join('')}
<tr class="head"><td colspan="6">In the "before" system: F-01 from the brief, the others planted for the comparison</td></tr>${of('brief', 'planted').map(row).join('')}
<tr class="head"><td colspan="6">Open</td></tr>${of('open').map(row).join('')}</table></main>`);
console.log(`${all.length} findings`);
