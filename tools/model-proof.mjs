// Does the NFL margin model know something the closing line does not? Walk-forward test on finished games.
// The model's features are built walk-forward (each game sees only earlier games), and for each test season the stage-1
// ridge is refit on earlier seasons only, so every prediction here is one the model could have made before kickoff.
// Scored against the closing spread (nflverse consensus) and the final margin.
//   1. error: RMSE of model vs closing line against the real margin
//   2. information: regress (margin - close) on (model - close); slope b = how much of the disagreement is real
//   3. betting: the model's side vs the close, win rate vs the 52.38% a -110 price needs
//   4. probability: log loss of cover chances at the closing number, model vs an even market (paired, bootstrap CI)
// Usage: node tools/model-proof.mjs [nfl|ncaaf] [--from 2019] [--lambda 6]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine, ridge } from '../lib/sports/nfl-vas.js';
import { createLoader } from '../lib/sports/nfl-vas-data.js';
import { createEngine as createCfbEngine } from '../lib/sports/ncaaf-vas.js';
import { createLoader as createCfbLoader } from '../lib/sports/ncaaf-vas-data.js';
import { createMarginModel, tiltTo, tiltMean, meanOf, mirror, cut } from '../lib/margin.js';
import { loadSamples } from '../lib/marginsamples.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const sport = process.argv[2] === 'ncaaf' ? 'ncaaf' : 'nfl';
const FROM = arg('--from', sport === 'nfl' ? 2019 : 2024), LAMBDA = arg('--lambda', sport === 'nfl' ? 6 : 8);
let rows, last;
if (sport === 'nfl') {
  const loader = createLoader({ dir: path.join(root, 'data/nfl-vas') });
  const games = await loader.games({ refresh: false });
  last = Math.max(...games.filter((g) => g.final).map((g) => g.season));
  const seasons = []; for (let s = 2017; s <= last; s++) seasons.push(s);
  let aggs = []; for (const s of seasons) aggs = aggs.concat(await loader.pbpSeason(s, { current: false }));
  const engine = createEngine();
  engine.build({ games: games.filter((g) => seasons.includes(g.season)), aggs, opens: {}, fitThrough: null });
  rows = engine.league.rows.filter((r) => r.final && r.ready && r.result != null && r.spreadClose != null && r.type === 'REG').map((r) => ({ ...r, close: r.spreadClose }));
} else {
  const dir = path.join(root, 'data/ncaaf-vas');
  const loader = createCfbLoader({ dir });
  const odds = JSON.parse(fs.readFileSync(path.join(dir, 'odds.json'), 'utf8'));
  const seasons = []; for (let s = 2022; s <= 2026; s++) seasons.push(await loader.season(s, { current: false }));
  last = Math.max(...seasons.flatMap((X) => X.games.filter((g) => g.final).map((g) => g.season)));
  const engine = createCfbEngine();
  engine.build({ seasons, odds, fitThrough: null });
  rows = engine.league.rows.filter((r) => r.final && r.ready && r.result != null && r.close != null);
}
// out-of-sample predictions
const preds = [];
for (let S = FROM; S <= last; S++) {
  const tr = rows.filter((r) => r.season < S), te = rows.filter((r) => r.season === S);
  if (tr.length < (sport === 'nfl' ? 500 : 300) || !te.length) continue;
  const fit = ridge(tr.map((r) => r.f.margin), tr.map((r) => r.result), LAMBDA);
  for (const r of te) preds.push({ season: S, id: r.id, m: fit.predict(r.f.margin), c: r.close, y: r.result });
}
console.log(`${sport.toUpperCase()}: ${preds.length} games, seasons ${FROM}-${last}`);

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
function boot(a, f = mean, B = 2000) { // percentile bootstrap of f over resampled games
  let s = 0x9e3779b9; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const out = []; for (let b = 0; b < B; b++) { const x = new Array(a.length); for (let i = 0; i < a.length; i++) x[i] = a[Math.floor(rnd() * a.length)]; out.push(f(x)); }
  out.sort((p, q) => p - q); return [out[Math.floor(B * 0.025)], out[Math.floor(B * 0.975)]];
}
const f3 = (x) => (x == null ? '-' : x.toFixed(3));

// 1. error
const eM = preds.map((p) => p.y - p.m), eC = preds.map((p) => p.y - p.c);
const rmse = (e) => Math.sqrt(mean(e.map((x) => x * x)));
const dSq = preds.map((_, i) => eM[i] ** 2 - eC[i] ** 2);
console.log(`\n1. error vs the final margin`);
console.log(`   model RMSE ${f3(rmse(eM))}   closing line RMSE ${f3(rmse(eC))}   mean squared-error gap ${f3(mean(dSq))} [${boot(dSq).map(f3)}]  (positive = model worse)`);
console.log(`   mean error: model ${f3(mean(eM))}, line ${f3(mean(eC))} (home margin above the prediction)`);

// 2. information in the disagreement
const gap = preds.map((p) => p.m - p.c), resid = preds.map((p) => p.y - p.c);
function slope(x, y) { const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0; for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; } return sxy / sxx; }
const idx = preds.map((_, i) => i);
const bAll = slope(gap, resid);
const [bLo, bHi] = boot(idx, (ii) => slope(ii.map((i) => gap[i]), ii.map((i) => resid[i])));
console.log(`\n2. information beyond the line: (margin - close) = a + b * (model - close)`);
console.log(`   b = ${f3(bAll)}  95% CI [${f3(bLo)}, ${f3(bHi)}]   gap sd ${f3(sd(gap))} points`);
console.log(`   b = 0: the model adds nothing; b = 1: its disagreement is exactly right`);
for (let S = FROM; S <= last; S++) { const ii = idx.filter((i) => preds[i].season === S); if (ii.length < 50) continue; console.log(`     ${S} n=${ii.length} b=${f3(slope(ii.map((i) => gap[i]), ii.map((i) => resid[i])))}  gap sd ${f3(sd(ii.map((i) => gap[i])))}`); }

// 3. ATS
console.log(`\n3. betting the model's side against the closing line (flat -110, pushes dropped; break-even 52.38%)`);
function wilson(w, n) { const z = 1.96, p = w / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [(c - h) / d, (c + h) / d]; }
for (const t of [0, 1, 2, 3, 4]) {
  let w = 0, n = 0;
  for (const p of preds) { if (Math.abs(p.m - p.c) < t || p.m === p.c) continue; const cover = p.y - p.c; if (cover === 0) continue; n++; if ((p.m > p.c) === (cover > 0)) w++; }
  const [lo, hi] = wilson(w, n); const roi = ((w * (1 + 100 / 110) - n) / n) * 100;
  console.log(`   gap >= ${t}: ${w}/${n} = ${(100 * w / n).toFixed(1)}%  [${(100 * lo).toFixed(1)}, ${(100 * hi).toFixed(1)}]  ROI ${roi.toFixed(1)}%`);
}

// 4. probability at the closing number, model basis vs an even market
console.log(`\n4. favorite-covers probability at the closing number (log loss; lower is better)`);
const { samples } = await loadSamples(sport);
const ll = { market: [], model: [], shrunk: [] };
const clamp = (p) => Math.min(1 - 1e-6, Math.max(1e-6, p));
let nUsed = 0;
for (let S = FROM; S <= last; S++) {
  const mm = createMarginModel(samples.filter((x) => x.season < S));
  const trainP = preds.filter((p) => p.season < S);
  const bS = trainP.length > 300 ? slope(trainP.map((p) => p.m - p.c), trainP.map((p) => p.y - p.c)) : 0;
  const cache = new Map(), mcache = new Map();
  const marketAt = (L) => { const k = Math.round(L * 2) / 2; if (!mcache.has(k)) mcache.set(k, tiltTo(mm.pmf(Math.max(0.5, k)).p, k, 0.5).p); return mcache.get(k); };
  const pCover = (muFav, L) => {            // chance the favorite covers L given no push; margin mean muFav (favorite's side)
    const key = Math.round(Math.abs(muFav) * 4) / 4; let b = cache.get(key); if (!b) { b = mm.pmf(Math.max(0.5, key)); cache.set(key, b); }
    const start = muFav >= 0 ? b.p : mirror(b.p); const t = tiltMean(start, muFav); const c = cut(t.p, L); return c.win / (c.win + c.lose);
  };
  for (const p of preds.filter((q) => q.season === S)) {
    const L = Math.abs(p.c); if (L === 0) continue;
    const homeFav = p.c > 0, y = homeFav ? p.y : -p.y, d = y - L; if (d === 0) continue;
    const sgn = homeFav ? 1 : -1, muModel = sgn * p.m;
    const win = d > 0;
    const loss = (pf) => -Math.log(clamp(win ? pf : 1 - pf));
    // what My Books does: the market-anchored distribution (even money here), its mean moved toward the model by the weight b
    const base = marketAt(L), w = Math.max(0, Math.min(1, bS));
    const nudged = tiltMean(base, meanOf(base) + w * (muModel - L)), cN = cut(nudged.p, L);
    ll.market.push(loss(0.5)); ll.model.push(loss(pCover(muModel, L))); ll.shrunk.push(loss(cN.win / (cN.win + cN.lose))); nUsed++;
  }
}
const pair = (a, b) => { const d = a.map((x, i) => x - b[i]); return `${f3(mean(d))} [${boot(d).map(f3)}]`; };
console.log(`   n=${nUsed}  market (even) ${f3(mean(ll.market))}   model ${f3(mean(ll.model))}   model nudged by prior-season b ${f3(mean(ll.shrunk))}`);
console.log(`   model minus market ${pair(ll.model, ll.market)}   (negative = model better)`);
console.log(`   nudged minus market ${pair(ll.shrunk, ll.market)}`);

// 5. NFL only: the opening line (ESPN openers kept in data/nfl-vas/opens.json), where a stale number could still leave room
if (sport === 'nfl') {
  const opens = JSON.parse(fs.readFileSync(path.join(root, 'data/nfl-vas/opens.json'), 'utf8'));
  const rowsO = [];
  let signOk = 0, signN = 0;
  for (const p of preds) {
    const o = opens[p.id]; if (!o || o.spread == null || o.spread === 0 || o.closeSpread == null) continue;
    const open = o.spread;                                    // same sign as nflverse here (checked: median gap to the close 1.0, vs 8.0 flipped)
    signN++; if (Math.abs(-o.closeSpread - p.c) <= 1) signOk++;
    if (Math.abs(open - p.c) > 7) continue;                   // a mis-parsed opener, not a real move
    rowsO.push({ ...p, open });
  }
  console.log(`\n5. against the opening line (${rowsO.length} games with an opener; closing numbers agree with nflverse on ${signOk}/${signN})`);
  const g2 = rowsO.map((p) => p.m - p.open), r2 = rowsO.map((p) => p.y - p.open);
  const b2 = slope(g2, r2), [l2, h2] = boot(rowsO.map((_, i) => i), (ii) => slope(ii.map((i) => g2[i]), ii.map((i) => r2[i])));
  console.log(`   b vs open = ${f3(b2)}  95% CI [${f3(l2)}, ${f3(h2)}]   open RMSE ${f3(rmse(rowsO.map((p) => p.y - p.open)))}  model RMSE ${f3(rmse(rowsO.map((p) => p.y - p.m)))}  close RMSE ${f3(rmse(rowsO.map((p) => p.y - p.c)))}`);
  const mv = rowsO.map((p) => p.c - p.open);
  const bm = slope(g2, mv), [lm, hm] = boot(rowsO.map((_, i) => i), (ii) => slope(ii.map((i) => g2[i]), ii.map((i) => mv[i])));
  console.log(`   mean |close - open| ${f3(mean(mv.map(Math.abs)))} points (a typical NFL week moves ~0.5-0.7); sd of the move ${f3(sd(mv))}`);
  console.log(`   move = a + b * (model - open): b = ${f3(bm)} [${f3(lm)}, ${f3(hm)}]  (the share of the opener's error the market fixed by itself, in the direction of the model)`);
  const bySeason = {}; for (const p of rowsO) bySeason[p.season] = (bySeason[p.season] || 0) + 1; console.log('   openers by season', JSON.stringify(bySeason));
  let w = 0, n = 0;
  for (const p of rowsO) { if (Math.abs(p.m - p.open) < 2) continue; const cover = p.y - p.open; if (cover === 0) continue; n++; if ((p.m > p.open) === (cover > 0)) w++; }
  if (n) { const [lo, hi] = wilson(w, n); console.log(`   model side, gap >= 2 vs open: ${w}/${n} = ${(100 * w / n).toFixed(1)}%  [${(100 * lo).toFixed(1)}, ${(100 * hi).toFixed(1)}]`); }
}

// 6. the model's total against the closing total: same walk-forward refit, same slope test. My Books moves the totals ladder
// toward the model by this weight.
let total = null;
{
  const tc = (r) => (sport === 'nfl' ? r.totalClose : r.closeTotal);
  const tr0 = rows.filter((r) => r.total != null && tc(r) > 20), tp = [];
  for (let S = FROM; S <= last; S++) {
    const tr = tr0.filter((r) => r.season < S), te = tr0.filter((r) => r.season === S);
    if (tr.length < (sport === 'nfl' ? 500 : 300) || !te.length) continue;
    const fit = ridge(tr.map((r) => r.f.total), tr.map((r) => r.total), LAMBDA);
    for (const r of te) tp.push({ season: S, m: fit.predict(r.f.total), c: tc(r), y: r.total });
  }
  const g = tp.map((p) => p.m - p.c), e = tp.map((p) => p.y - p.c), b = slope(g, e);
  const [lo, hi] = boot(tp.map((_, i) => i), (ii) => slope(ii.map((i) => g[i]), ii.map((i) => e[i])));
  let w = 0, n = 0; for (const p of tp) { if (p.m === p.c || p.y === p.c) continue; n++; if ((p.m > p.c) === (p.y > p.c)) w++; }
  total = { n: tp.length, weight: Math.max(0, Math.min(1, b)), b: +b.toFixed(3), bCI: [+lo.toFixed(3), +hi.toFixed(3)], rmseModel: +rmse(tp.map((p) => p.y - p.m)).toFixed(3), rmseLine: +rmse(e).toFixed(3), sideWin: +(100 * w / n).toFixed(1), sideN: n };
  console.log(`\n6. totals: model RMSE ${total.rmseModel} vs closing total ${total.rmseLine}, b = ${total.b} [${total.bCI}], model's side ${w}/${n} = ${total.sideWin}%`);
}

if (process.argv.includes('--write')) {
  const out = { sport, built: new Date().toISOString().slice(0, 10), seasons: [FROM, last], n: preds.length, weight: Math.max(0, Math.min(1, bAll)), b: +bAll.toFixed(3), bCI: [+bLo.toFixed(3), +bHi.toFixed(3)], rmseModel: +rmse(eM).toFixed(3), rmseLine: +rmse(eC).toFixed(3),
    logLossModel: +mean(ll.model).toFixed(4), logLossMarket: +mean(ll.market).toFixed(4), logLossNudged: +mean(ll.shrunk).toFixed(4), gapSd: +sd(gap).toFixed(2), total };
  fs.writeFileSync(path.join(root, `lib/catalog/model-proof-${sport}.json`), JSON.stringify(out, null, 1) + '\n');
  console.log('\nwrote', `lib/catalog/model-proof-${sport}.json`, JSON.stringify(out));
}
