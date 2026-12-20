// Snapshots the closing-spread / final-margin history into lib/catalog/margins-<sport>.json so the margin model has its
// data on every deploy (data/ is not in the repo). Rerun after a season to refresh: node tools/build-margins.mjs
import fs from 'node:fs';
import { loadSamples } from '../lib/marginsamples.js';
for (const sport of ['nfl', 'ncaaf']) {
  const { samples } = await loadSamples(sport);
  const out = { sport, built: new Date().toISOString().slice(0, 10), n: samples.length, seasons: [Math.min(...samples.map((x) => x.season)), Math.max(...samples.map((x) => x.season))], s: samples.map((x) => x.s), d: samples.map((x) => x.d) };
  fs.writeFileSync(new URL(`../lib/catalog/margins-${sport}.json`, import.meta.url), JSON.stringify(out));
  console.log(sport, out.n, 'games', out.seasons.join('-'));
}
