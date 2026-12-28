// The mathematics of a player prop. No imports: the same file runs in the server, the page and tools/props-study.mjs.
//
// A book posts one line and two prices, so it states one probability: the chance of going over that line. Books post
// different lines, so those statements cannot be compared until each is turned into the thing they share: how much the
// player is expected to do. That takes a curve, the spread of real results around an expectation. The market gives the
// centre and settled games give the spread (lib/propcurves.json, fitted by tools/props-study.mjs).
//
//   flow   yards, attempts, pitches: a gamma rounded to whole units, variance = phi * mean^d. With `a`, a share
//          exp(-a * mean^b) of games end on exactly zero (the player never touched the ball) and the gamma covers the rest.
//   count  touchdowns, goals, hits: a negative binomial, variance = mean + alpha * mean^2 (alpha 0 is a Poisson)

const LG = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
export function lnGamma(x) { let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const c of LG) s += c / ++y; return -t + Math.log(2.5066282746310005 * s / x); }
// Regularised lower incomplete gamma P(a, x): a series below a + 1, a continued fraction above it.
export function gammaP(a, x) {
  if (!(x > 0)) return 0;
  const front = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) { let ap = a, d = 1 / a, s = d; for (let i = 0; i < 500; i++) { d *= x / ++ap; s += d; if (d < s * 1e-12) break; } return Math.min(1, s * front); }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) { const an = -i * (i - a); b += 2; d = 1 / (an * d + b || 1e-300); c = b + an / c || 1e-300; const e = d * c; h *= e; if (Math.abs(e - 1) < 1e-12) break; }
  return Math.max(0, 1 - front * h);
}
export const logit = (p) => Math.log(p / (1 - p));
export const expit = (z) => 1 / (1 + Math.exp(-z));

export const zeroShare = (c, mu) => (c.a ? Math.exp(-c.a * mu ** c.b) : 0);

// Chance of k or fewer.
export function cdf(c, mu, k) {
  if (k < 0) return 0;
  if (c.kind === 'flow') {
    const z = zeroShare(c, mu), m = mu / (1 - z), v = c.phi * m ** c.d;
    return z + (1 - z) * gammaP(m * m / v, (k + 0.5) * m / v);
  }
  const a = c.alpha || 0; let p, s;
  if (a < 1e-6) { p = Math.exp(-mu); s = p; for (let i = 1; i <= k; i++) { p *= mu / i; s += p; } return Math.min(1, s); }
  const r = 1 / a, q = mu / (mu + r); p = (1 - q) ** r; s = p;
  for (let i = 1; i <= k; i++) { p *= q * (r + i - 1) / i; s += p; }
  return Math.min(1, s);
}
// { over, push, under } at a line. Whole-number lines can push.
export function split(c, mu, line) {
  const k = Math.floor(line + 1e-9), below = cdf(c, mu, k);
  if (Math.abs(line - k) > 1e-9) return { over: 1 - below, push: 0, under: below };
  const under = cdf(c, mu, k - 1);
  return { over: 1 - below, push: below - under, under };
}
export const overShare = (c, mu, line) => { const s = split(c, mu, line); return s.over / (s.over + s.under); };
// The expectation a book must hold for its fair chance of the over at its line to be p.
export function meanFrom(c, p, line) {
  let lo = Math.log(0.002), hi = Math.log(line * 6 + 100);
  for (let i = 0; i < 34; i++) { const m = (lo + hi) / 2; if (overShare(c, Math.exp(m), line) < p) lo = m; else hi = m; }
  return Math.exp((lo + hi) / 2);
}
export function sdOf(c, mu) {
  if (c.kind !== 'flow') return Math.sqrt(mu + (c.alpha || 0) * mu * mu);
  const z = zeroShare(c, mu), m = mu / (1 - z); return Math.sqrt((1 - z) * (c.phi * m ** c.d + m * m) - mu * mu);
}
// The value with a share p of results at or below it.
export function quantile(c, mu, p) { let lo = -1, hi = Math.ceil(mu + 12 * sdOf(c, mu) + 6); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf(c, mu, m) >= p) hi = m; else lo = m; } return hi; }

// ---- several results in the same game -------------------------------------------------------------------------------
// Two results in one game are not independent. Each is mapped to a standard normal through its own curve, the normals are
// given the correlations measured on settled games, and the chance of all of them is read off the joint normal.
export const phi = (x) => (x >= 0 ? 0.5 + 0.5 * gammaP(0.5, x * x / 2) : 0.5 - 0.5 * gammaP(0.5, x * x / 2));
export function probit(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.3577518672690, -30.66479806614716, 2.506628277459239], b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572],
    c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  if (p < 0.02425) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - 0.02425) return -probit(1 - p);
  const q = p - 0.5, r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
const GX = [0.1488743389816312, 0.4333953941292472, 0.6794095682990244, 0.8650633666889845, 0.9739065285171717], GW = [0.2955242247147529, 0.2692667193099963, 0.2190863625159820, 0.1494513491505806, 0.0666713443086881];
// P(X < h and Y < k) for standard normals with correlation r (Drezner and Wesolowsky's integral, Gauss-Legendre).
export function bvn(h, k, r, ph = phi(h), pk = phi(k)) {
  if (Math.abs(r) < 1e-9) return ph * pk;
  const top = Math.asin(Math.max(-0.999, Math.min(0.999, r))), parts = Math.abs(r) > 0.8 ? 4 : 1, hk = h * k, hs = (h * h + k * k) / 2; let s = 0;
  for (let n = 0; n < parts; n++) { const mid = top * (n + 0.5) / parts, half = top / parts / 2;
    for (let i = 0; i < 5; i++) for (const sg of [-1, 1]) { const sn = Math.sin(mid + sg * half * GX[i]); s += GW[i] * half * Math.exp((sn * hk - hs) / (1 - sn * sn)); } }
  return Math.max(0, Math.min(ph, pk, ph * pk + s / (2 * Math.PI)));
}
export function cholesky(R) {
  const n = R.length, L = R.map((r) => r.map(() => 0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = R[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]; if (i === j) { if (s <= 1e-9) return null; L[i][i] = Math.sqrt(s); } else L[i][j] = s / L[j][j]; }
  return L;
}
// Chance that every leg lands. ps are single-leg chances, R the correlations of the legs' latent normals. Two legs are
// exact; more use Genz's separation of variables on a fixed Halton sequence, so the same legs always give the same answer.
export function together(ps, R, points = 4000) {
  const n = ps.length; if (n === 1) return ps[0];
  const z = ps.map((p) => probit(Math.max(1e-9, Math.min(1 - 1e-9, p))));
  if (n === 2) return bvn(z[0], z[1], R[0][1], ps[0], ps[1]);
  let L = cholesky(R); for (let t = 0.98; !L && t > 0; t -= 0.02) L = cholesky(R.map((r, i) => r.map((v, j) => (i === j ? 1 : v * t))));   // pairs measured one at a time can disagree as a set
  const base = [2, 3, 5, 7, 11, 13, 17, 19], halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  let sum = 0; const y = new Array(n);
  for (let m = 1; m <= points; m++) {
    let e = phi(z[0] / L[0][0]), f = e;
    for (let i = 1; i < n && f > 1e-14; i++) { y[i - 1] = probit(Math.max(1e-12, Math.min(1 - 1e-12, halton(m, base[i - 1]) * e))); let s = 0; for (let j = 0; j < i; j++) s += L[i][j] * y[j]; e = phi((z[i] - s) / L[i][i]); f *= e; }
    sum += f;
  }
  return sum / points;
}

// ---- which measured link applies to two legs ---------------------------------------------------------------------------
// Links are stored by relation (same player, teammates, opponents, or the game's own total) and by each side's stat and role.
// stats: the player's own expected amounts, by stat. A back is a player whose rushing outweighs his receiving.
export function role(league, stats) {
  const s = (k) => stats[k];
  if (league === 'NHL') return s('goalie_saves') != null ? 'G' : 'S';
  if (league === 'MLB') return s('pitching_strikeouts') != null || s('pitching_outs') != null ? 'P' : 'B';
  if (s('passing_yards') != null) return 'QB'; if (s('kicking_totalPoints') != null || s('fieldGoals_made') != null) return 'K';
  if (s('rushing_yards') == null && s('receiving_yards') == null && s('receiving_receptions') == null && (s('defense_combinedTackles') != null || s('defense_sacks') != null)) return 'D';
  return (s('rushing_yards') || 0) > (s('receiving_yards') || 0) * 0.8 ? 'RB' : 'WR';
}
export const pairKey = (rel, a, b) => `${rel}|${a < b ? `${a}|${b}` : `${b}|${a}`}`;
export const relation = (homeA, homeB, same) => (same ? 'same' : homeA < 0 || homeB < 0 ? 'game' : homeA === homeB ? 'mate' : 'opp');

// How many of a team's likeliest scorers are added up against its total. A fixed number, because how deep into the bench the
// books post prices changes from game to game and would move the sum on its own.
export const TOP = { NFL: 8, NCAAF: 8, NHL: 12, MLB: 9 };
export const TOP_RECEIVERS = 4;

// ---- the best price on a prop ----------------------------------------------------------------------------------------
// A book's row is [book, line, over price, under price, amount it expects, over return, under return, far from the rest].
// The returns are the average return of a 1 stake if the other books are right (lib/propfair.js), so the best price is
// the highest of them. With a line, only prices at that line count; with a side, only that side. A book that sits far
// from the rest is left out. `p` is the chance the other books give that side, which is what makes a price fair; on a
// whole-number line some of the chance is a returned bet, so no single fair price exists and `p` is null.
const decimal = (o) => (o > 0 ? 1 + o / 100 : 1 + 100 / -o);
export function bestPrice(books, line, side) {
  let top = null;
  for (const b of books) {
    if (b[7] || (line != null && b[1] !== line)) continue;
    for (const [k, i, e] of [['over', 2, 5], ['under', 3, 6]]) if ((!side || side === k) && b[i] != null && b[e] != null && (!top || b[e] > top.ev)) top = { side: k, book: b[0], line: b[1], odds: b[i], ev: b[e] };
  }
  if (top) top.p = top.line % 1 ? (1 + top.ev) / decimal(top.odds) : null;
  return top;
}
