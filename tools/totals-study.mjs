// Does the totals ladder price other totals correctly? Leave-one-season-out, like tools/margin-study.mjs: build the
// distribution of combined scores from the other seasons, anchor it at the game's own closing total (an even split: the
// history has no two-way total prices), then predict over/under at totals 0.5 to 4 points away. Compared with a bell curve
// with the same anchor. Usage: node tools/totals-study.mjs [nfl|ncaaf]
import { createMarginModel, tiltTo, cut } from '../lib/margin.js';
import { loadTotals } from '../lib/marginsamples.js';
import { TOTAL_SHIFT, shiftTotals } from '../lib/margin.js';

const sport = process.argv[2] === 'ncaaf' ? 'ncaaf' : 'nfl';
const { samples } = await loadTotals(sport);
const seasons = [...new Set(samples.map((x) => x.season))].sort();
function erf(x) { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }
const phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
const OFFS = []; for (let o = -4; o <= 4; o += 0.5) OFFS.push(o);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const ll = (p, y) => -Math.log(Math.min(1 - 1e-6, Math.max(1e-6, y ? p : 1 - p)));
for (const h0 of process.argv.includes('--h0') ? [Number(process.argv[process.argv.indexOf('--h0') + 1])] : [1, 1.5, 2, 3, 4]) {
  const perGame = [], cal = Object.fromEntries(OFFS.map((o) => [o, { p: 0, y: 0, v: 0, n: 0 }]));
  for (const season of seasons) {
    const train = samples.filter((x) => x.season !== season), test = samples.filter((x) => x.season === season);
    const M = createMarginModel(shiftTotals(train), { h0, h1: 0 }), sd = Math.sqrt(mean(train.map((x) => (x.d - x.s) ** 2))), cache = new Map();
    for (const g of test) {
      const s = g.s - TOTAL_SHIFT, k = Math.round(s * 2) / 2;
      let t = cache.get(k); if (!t) { t = tiltTo(M.pmf(k).p, k, 0.5).p; cache.set(k, t); }
      const dl = [];
      for (const off of OFFS) {
        const L = s + off, d = g.d - TOTAL_SHIFT; if (d === L || off === 0) continue;
        const c = cut(t, L), p = c.win / (c.win + c.lose), y = d > L;
        const w = Number.isInteger(L) ? 0.5 : 0, win = 1 - phi((off + w) / sd), lose = phi((off - w) / sd), pn = win / (win + lose);
        dl.push(ll(p, y) - ll(pn, y)); const c0 = cal[off]; c0.p += p; c0.y += y; c0.v += p * (1 - p); c0.n++;
      }
      if (dl.length) perGame.push(mean(dl));
    }
  }
  const m = mean(perGame), se = Math.sqrt(mean(perGame.map((x) => (x - m) ** 2)) / perGame.length);
  const zs = OFFS.filter((o) => cal[o].n).map((o) => (cal[o].y - cal[o].p) / Math.sqrt(cal[o].v));
  console.log(`${sport} h0=${h0} n=${perGame.length}: ladder minus bell curve log loss ${m.toFixed(5)} [${(m - 1.96 * se).toFixed(5)}, ${(m + 1.96 * se).toFixed(5)}], calibration z by distance ${zs.map((z) => z.toFixed(1)).join(' ')}`);
}
