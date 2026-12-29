// Release gate: node check-bundle.ts <dir>
import { readdirSync, readFileSync } from 'node:fs';
import { problems } from './bundle.ts';

const dir = process.argv[2] ?? 'dist';
const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(js|css|html|json|map)$/.test(file));
let bad = 0;
for (const file of files) {
  for (const problem of file.endsWith('.map') ? ['source map'] : problems(readFileSync(`${dir}/${file}`, 'utf8'))) {
    console.error(`BLOCKED ${file}: ${problem}`);
    bad++;
  }
}
console.log(`Bundle check: ${files.length} files, ${bad} problems`);
process.exit(bad || files.length === 0 ? 1 : 0);
