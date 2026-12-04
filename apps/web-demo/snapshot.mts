// Hämtar en ögonblicksbild av openfootball-filerna som demosidan behöver.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { COMPETITIONS, openFootballUrl, seasonsBack } from '../../packages/core/src/index';

const out = join(process.argv[2] ?? 'build', 'data');
const now = new Date();
const urls = new Set<string>();
for (const c of COMPETITIONS) {
  const code = c.ids.openfootball;
  if (!code) continue;
  for (const s of seasonsBack(c, now, 3)) urls.add(openFootballUrl(code, s));
}
const index: string[] = [];
let bytes = 0;
for (const url of urls) {
  const res = await fetch(url);
  if (!res.ok) { console.log('saknas', res.status, url); continue; }
  const text = await res.text();
  const rel = url.replace('https://raw.githubusercontent.com/openfootball/', '');
  mkdirSync(dirname(join(out, rel)), { recursive: true });
  writeFileSync(join(out, rel), text);
  index.push(rel);
  bytes += text.length;
}
writeFileSync(join(out, 'index.json'), JSON.stringify({ takenAt: now.toISOString(), files: index }));
console.log(`${index.length} filer, ${(bytes / 1e6).toFixed(1)} MB`);
