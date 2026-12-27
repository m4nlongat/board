// Snapshots the closing-line / final-score history into lib/catalog so the ladders have their data on every deploy (data/
// is not in the repo): margins-<sport>.json (spread, favorite's margin) and totals-<sport>.json (total, combined score).
// Rerun after a season to refresh: node tools/build-margins.mjs
import fs from 'node:fs';
import { loadSamples, loadTotals } from '../lib/marginsamples.js';
const only = process.argv[2];                      // margins | totals (default both)
for (const [kind, load] of [['margins', loadSamples], ['totals', loadTotals]]) for (const sport of ['nfl', 'ncaaf']) {
  if (only && only !== kind) continue;
  const { samples } = await load(sport);
  const out = { sport, built: new Date().toISOString().slice(0, 10), n: samples.length, seasons: [Math.min(...samples.map((x) => x.season)), Math.max(...samples.map((x) => x.season))], s: samples.map((x) => x.s), d: samples.map((x) => x.d) };
  fs.writeFileSync(new URL(`../lib/catalog/${kind}-${sport}.json`, import.meta.url), JSON.stringify(out));
  console.log(kind, sport, out.n, 'games', out.seasons.join('-'));
}
