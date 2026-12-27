// How likely is a spread number to cover once the market has set its line? Football margins pile up on 3, 7, 6, 10 and 14,
// so moving a line across one of them is worth far more than a point of a smooth curve would say. This builds the
// distribution of the favorite's final margin from past games priced near the same spread, keeps that shape, and tilts it
// by one fitted parameter so it reproduces the fair cover probability the sharp book gives at its own number. Every other
// number's win, push and lose chances read off that one distribution, and the same distribution gives the break-even price.
//
// Margins are from the favorite's side: d > 0 means the favorite won by d. A "line" L is the number the favorite lays,
// so the favorite covers at -L when d > L, pushes when d = L (whole numbers only) and loses when d < L.
import { decimal } from './devig.js';

const LO = -90, HI = 100;   // margin support
export const SIDES = { fav: 'fav', dog: 'dog' };

// samples: [{ s: closing spread laid by the favorite (>= 0), d: favorite's final margin (integer) }]
export function createMarginModel(samples, { h0 = 1.0, h1 = 0.06, minEff = 40 } = {}) {
  const S = Float64Array.from(samples, (x) => x.s), D = Int16Array.from(samples, (x) => x.d);
  function pmf(spread) {
    let h = h0 + h1 * spread, p, eff;
    for (let widen = 0; widen < 8; widen++, h *= 1.5) {        // sparse spreads (big favorites) borrow from wider neighbours
      p = new Float64Array(HI - LO + 1); let tot = 0, tot2 = 0;
      for (let i = 0; i < S.length; i++) { const z = (S[i] - spread) / h; if (z > 6 || z < -6) continue; const w = Math.exp(-0.5 * z * z); p[D[i] - LO] += w; tot += w; tot2 += w * w; }
      eff = tot2 > 0 ? tot * tot / tot2 : 0;
      if (eff >= minEff) { for (let k = 0; k < p.length; k++) p[k] /= tot; return { p, eff, h }; }
    }
    throw new Error(`no games near spread ${spread}`);
  }
  return { pmf, n: samples.length };
}

const at = (d) => d - LO;
export function cut(p, L) {                       // favorite at -L: chance to cover, push, lose
  let win = 0, push = 0, lose = 0;
  for (let k = 0; k < p.length; k++) { const d = k + LO; if (d > L) win += p[k]; else if (d === L) push += p[k]; else lose += p[k]; }
  return { win, push, lose };
}
// Exponential tilt: p'(d) ~ p(d) * exp(theta*(d - L)). One parameter, solved so the favorite's chance to cover at L,
// given no push, equals `target`. Bisection on a monotone function; theta is clamped so a bad anchor cannot invent a
// distribution the history never produced.
export function tiltTo(p, L, target, { bound = 0.25 } = {}) {
  const f = (th) => { const q = tilted(p, L, th); const c = cut(q, L); return c.win / (c.win + c.lose); };
  let lo = -bound, hi = bound;
  if (target <= f(lo)) return { p: tilted(p, L, lo), theta: lo, clamped: true };
  if (target >= f(hi)) return { p: tilted(p, L, hi), theta: hi, clamped: true };
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (f(mid) < target) lo = mid; else hi = mid; }
  const theta = (lo + hi) / 2; return { p: tilted(p, L, theta), theta, clamped: false };
}
function tilted(p, L, th) {
  const q = new Float64Array(p.length); let t = 0;
  for (let k = 0; k < p.length; k++) { const w = p[k] * Math.exp(th * (k + LO - L)); q[k] = w; t += w; }
  for (let k = 0; k < q.length; k++) q[k] /= t;
  return q;
}

// A bet's three outcomes. side 'fav' lays L, side 'dog' takes +L.
export function bet(p, side, L) {
  const c = cut(p, L);
  return side === 'fav' ? c : { win: c.lose, push: c.push, lose: c.win };
}
export const evOf = ({ win, lose }, odds) => (win * (decimal(odds) - 1) - lose) * 100;           // percent of stake; a push returns the stake
// The price at which EV equals `edge` percent: win*(dec-1) - lose = edge/100  =>  dec = 1 + (edge/100 + lose) / win.
export function breakEven({ win, lose }, edge = 0) {
  if (!(win > 0)) return null;
  const dec = 1 + (edge / 100 + lose) / win;
  if (!(dec > 1)) return null;
  return dec >= 2 - 1e-9 ? Math.round((dec - 1) * 100) : -Math.round(100 / (dec - 1));   // an even-money price is +100, not -100
}
// Fair american odds for a probability of winning given no push.
export const fairAmerican = (p) => (p > 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p));

// Mirror a distribution about zero (the other team becomes the favorite).
export function mirror(p) { const q = new Float64Array(p.length); for (let k = 0; k < p.length; k++) { const d = k + LO; const j = -d - LO; if (j >= 0 && j < q.length) q[j] = p[k]; } let t = 0; for (const x of q) t += x; for (let k = 0; k < q.length; k++) q[k] /= t; return q; }
export const meanOf = (p) => { let m = 0; for (let k = 0; k < p.length; k++) m += p[k] * (k + LO); return m; };
// Tilt so the expected margin equals `mean` (the projection of a model, which is a mean, not a price).
export function tiltMean(p, mean, { bound = 0.25 } = {}) {
  const f = (th) => meanOf(tilted(p, 0, th));
  let lo = -bound, hi = bound;
  if (mean <= f(lo)) return { p: tilted(p, 0, lo), theta: lo, clamped: true };
  if (mean >= f(hi)) return { p: tilted(p, 0, hi), theta: hi, clamped: true };
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (f(mid) < mean) lo = mid; else hi = mid; }
  const theta = (lo + hi) / 2; return { p: tilted(p, 0, theta), theta, clamped: false };
}

// Totals use the same machinery: the distribution of the combined score is stored moved down by TOTAL_SHIFT points so it
// fits the margin support, and a total of 47.5 becomes the "line" 7.5. Over is the 'fav' side (score above the number).
export const TOTAL_SHIFT = 40;
export const shiftTotals = (samples) => samples.map((x) => ({ s: x.s - TOTAL_SHIFT, d: Math.max(LO, Math.min(HI, x.d - TOTAL_SHIFT)) }));
