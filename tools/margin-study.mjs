// Does the margin model price other spread numbers correctly? Leave-one-season-out: for every game, build the model from
// the other seasons, anchor it to the sharp price at the game's own closing number (where history has two-way odds, else
// an even split), then predict whether the favorite covers at numbers 0.5 to 3 points away. Scored against the real margin.
// Compared with a bell curve (same anchor, spread of margins fitted on the other seasons).
// Usage: node tools/margin-study.mjs [nfl|ncaaf] [--all] [--h0 1.0 --h1 0.06]
// NFL scores only games with a two-way closing spread price to anchor on; --all adds the rest with an even split.
import fs from 'node:fs';
import { createMarginModel, tiltTo, cut } from '../lib/margin.js';
import { loadSamples } from '../lib/marginsamples.js';

const sport = process.argv[2] === 'ncaaf' ? 'ncaaf' : 'nfl';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const ONLY_ANCHORED = sport === 'nfl' && !process.argv.includes('--all');   // the product always has a sharp price to anchor on
const { samples, anchors } = await loadSamples(sport, { withOdds: true });
const seasons = [...new Set(samples.map((x) => x.season))].sort();
const phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
function erf(x) { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }
const OFFS = [0, -3, -2.5, -2, -1.5, -1, -0.5, 0.5, 1, 1.5, 2, 2.5, 3];
const clampP = (p) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const acc = { tilt: [], normal: [], plain: [] };   // plain = history with no anchor (no tilt)
let n = 0, gi = 0;
for (const season of seasons) {
  const train = samples.filter((x) => x.season !== season), test = samples.filter((x) => x.season === season);
  const model = createMarginModel(train, { h0: arg('--h0', 1.0), h1: arg('--h1', 0.06) });
  const sd = Math.sqrt(train.reduce((s, x) => s + (x.d - x.s) ** 2, 0) / train.length);
  const cache = new Map();
  for (const g of test) {
    if (g.s === 0) continue;
    if (ONLY_ANCHORED && g.anchor == null) continue;
    let base = cache.get(g.s); if (!base) { base = model.pmf(g.s); cache.set(g.s, base); }
    const anchor = g.anchor ?? 0.5;                                      // fav cover prob given no push at g.s
    const t = tiltTo(base.p, g.s, anchor);
    // bell curve with the same anchor: mean mu so that P(d > s | no push) = anchor
    const mu = g.s + sd * invPhi(anchor) * -1;
    for (const off of OFFS) {
      const L = g.s + off, y = g.d > L ? 1 : g.d < L ? 0 : null; if (y == null) continue;
      const c = cut(t.p, L), pt = c.win / (c.win + c.lose);
      const pp = cut(base.p, L), pplain = pp.win / (pp.win + pp.lose);
      const win = 1 - phi((L + (Number.isInteger(L) ? 0.5 : 0) - mu) / sd), lose = phi((L - (Number.isInteger(L) ? 0.5 : 0) - mu) / sd);
      const pn = win / (win + lose);
      for (const [k, p] of [['tilt', pt], ['normal', pn], ['plain', pplain]]) acc[k].push({ off, p: clampP(p), y, gi, cross: crosses(g.s, L) });
    }
    n++; gi++;
  }
}
function invPhi(p) { let lo = -8, hi = 8; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (phi(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; }
function crosses(a, b) { const keys = [3, 6, 7, 10, 14]; const [x, y] = a < b ? [a, b] : [b, a]; return keys.filter((k) => k > x && k < y).length + keys.filter((k) => k === a || k === b).length * 0; }
const ll = (r) => -r.reduce((s, x) => s + (x.y ? Math.log(x.p) : Math.log(1 - x.p)), 0) / r.length;
const br = (r) => r.reduce((s, x) => s + (x.p - x.y) ** 2, 0) / r.length;
console.log(`${sport.toUpperCase()}: ${n} games (seasons ${seasons[0]}-${seasons.at(-1)}, leave one season out), ${acc.tilt.length} spread-number predictions\n`);
console.log('model     logloss  brier    (lower is better)');
for (const k of ['tilt', 'normal', 'plain']) console.log(`${k.padEnd(9)} ${ll(acc[k]).toFixed(5)}  ${br(acc[k]).toFixed(5)}`);
// paired difference with 95% interval
const d = acc.tilt.map((x, i) => (x.y ? -Math.log(x.p) : -Math.log(1 - x.p)) - (acc.normal[i].y ? -Math.log(acc.normal[i].p) : -Math.log(1 - acc.normal[i].p)));
const m = d.reduce((s, x) => s + x, 0) / d.length, se = Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0) / (d.length - 1) / d.length);
console.log(`\nkey-number model minus bell curve, log loss: ${m.toFixed(5)} [${(m - 1.96 * se).toFixed(5)}, ${(m + 1.96 * se).toFixed(5)}]`);
const z0 = acc.tilt.filter((x) => x.off === 0);
{ const e = z0.reduce((s, x) => s + x.p, 0), w = z0.reduce((s, x) => s + x.y, 0), v = z0.reduce((s, x) => s + x.p * (1 - x.p), 0);
  console.log(`\nLevel: at the closing number itself the sharp price said the favorite covers ${(e / z0.length * 100).toFixed(1)}%; it did ${(w / z0.length * 100).toFixed(1)}% (z ${((w - e) / Math.sqrt(v)).toFixed(2)}, n ${z0.length}). The ladder inherits the anchor's level; what the table below should show is the same gap at every distance, not a growing one.`); }
console.log('\nCalibration of the key-number model by distance from the closing number (predicted vs actual cover rate; z = (actual - predicted) / sqrt(sum p(1-p))):');
for (const off of OFFS) {
  const r = acc.tilt.filter((x) => x.off === off); const exp = r.reduce((s, x) => s + x.p, 0), won = r.reduce((s, x) => s + x.y, 0), v = r.reduce((s, x) => s + x.p * (1 - x.p), 0);
  console.log(`  ${(off > 0 ? '+' : '') + off}  n ${String(r.length).padStart(5)}  predicted ${(exp / r.length * 100).toFixed(1)}%  actual ${(won / r.length * 100).toFixed(1)}%  z ${((won - exp) / Math.sqrt(v)).toFixed(2)}`);
}
const key = [0, 1, 2].map((c) => { const r = acc.tilt.filter((x) => Math.min(2, x.cross) === c); const exp = r.reduce((s, x) => s + x.p, 0), won = r.reduce((s, x) => s + x.y, 0), v = r.reduce((s, x) => s + x.p * (1 - x.p), 0); return `crossing ${c === 2 ? '2+' : c} key number${c === 1 ? '' : 's'}: n ${r.length} predicted ${(exp / r.length * 100).toFixed(1)}% actual ${(won / r.length * 100).toFixed(1)}% z ${((won - exp) / Math.sqrt(v)).toFixed(2)}`; });
console.log('\n' + key.join('\n'));
