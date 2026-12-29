// Fails on broken links, images and anchors in the docs.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
const files = ['README.md', ...readdirSync('docs').filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`)];
const anchor = (heading) => heading.toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').trim().replace(/ /g, '-');
let bad = 0, checked = 0;
for (const file of files) for (const [, target] of readFileSync(file, 'utf8').matchAll(/\]\(([^)\s]+)\)/g)) {
  if (/^https?:/.test(target)) continue;
  checked++;
  const [path, id] = target.split('#');
  const full = path ? join(dirname(file), path) : file;
  const found = existsSync(full) && (!id || readFileSync(full, 'utf8').split('\n').some((line) => /^#+ /.test(line) && anchor(line.replace(/^#+ /, '')) === id));
  if (!found) { bad++; console.log(`${file}: ${target} does not exist`); }
}
console.log(`Links: ${checked} checked, ${bad} broken`);
process.exit(bad ? 1 : 0);
