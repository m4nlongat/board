// De-vigging: turn a market's quoted prices into fair probabilities that add up to 1.
// A book's prices imply probabilities q_i whose sum B is above 1; the excess (B - 1) is the margin. Methods differ in
// where they take the margin out. All methods take implied probabilities and return fair probabilities (same order).
//   multiplicative  p_i = q_i / B                         margin spread in proportion to q_i
//   additive        p_i = q_i - (B - 1) / n               the same number of points off every side
//   power           p_i = q_i ^ k, k >= 1 with sum = 1    takes proportionally more off small q_i (favorite-longshot bias)
//   shin            Shin (1993): margin attributed to a share z of insider money; z solved so sum = 1
//   odds-ratio      p_i = q_i / (q_i + c (1 - q_i)), c solved so sum = 1   (Cheung / Clarke)
// k, z and c are never chosen by hand: each is solved from the market's own prices so the fair probabilities sum to 1.
// Which method fits real results best is measured by tools/devig-study.mjs; the choice lives in DEFAULT_METHOD.

export const implied = (a) => (a == null || !Number.isFinite(a) || Math.abs(a) < 100 ? null : a > 0 ? 100 / (a + 100) : -a / (-a + 100));
export const decimal = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);

const sum = (a) => a.reduce((s, x) => s + x, 0);
// Monotone root find on [lo, hi]: f(lo) and f(hi) must straddle 0.
function bisect(f, lo, hi, iters = 100) {
  let flo = f(lo);
  for (let i = 0; i < iters; i++) {
    const mid = (lo + hi) / 2, fm = f(mid);
    if ((fm > 0) === (flo > 0)) { lo = mid; flo = fm; } else hi = mid;
  }
  return (lo + hi) / 2;
}

export const METHODS = {
  multiplicative(q) { const B = sum(q); return q.map((x) => x / B); },
  additive(q) {
    const cut = (sum(q) - 1) / q.length, p = q.map((x) => x - cut);
    return p.every((x) => x > 0) ? p : null;       // a big margin on a longshot can push a side below 0: no answer
  },
  power(q) {
    if (sum(q) <= 1) return q.slice();             // no margin to remove
    const k = bisect((k) => sum(q.map((x) => x ** k)) - 1, 1, 8);
    return q.map((x) => x ** k);
  },
  shin(q) {
    const B = sum(q); if (B <= 1) return q.slice();
    const at = (z) => q.map((x) => (Math.sqrt(z * z + 4 * (1 - z) * x * x / B) - z) / (2 * (1 - z)));
    const z = bisect((z) => sum(at(z)) - 1, 0, 0.5);
    return at(z);
  },
  'odds-ratio'(q) {
    if (sum(q) <= 1) return q.slice();
    const c = bisect((c) => sum(q.map((x) => x / (x + c * (1 - x)))) - 1, 1, 50);
    return q.map((x) => x / (x + c * (1 - x)));
  },
};
export const METHOD_NAMES = Object.keys(METHODS);
// Chosen from the out-of-sample study (see tools/devig-study.mjs and docs/devig.md).
export const DEFAULT_METHOD = 'shin';

// fair(odds[], method) -> { p: [...], B, margin } or null. odds are American.
export function fair(odds, method = DEFAULT_METHOD) {
  const q = odds.map(implied); if (q.some((x) => x == null)) return null;
  const f = METHODS[method]; if (!f) throw new Error('unknown devig method ' + method);
  let p = f(q); if (!p || p.some((x) => !(x > 0 && x < 1))) return null;
  p = p.map((x) => Math.round(x * 1e12) / 1e12);   // solver noise below 1e-12 must not tip an even market over 50%
  return { p, B: sum(q), margin: sum(q) - 1 };
}

// EV in percent of a $1 stake at `odds` when the true win probability is p.
export const evPct = (p, odds) => (p * decimal(odds) - 1) * 100;

// The value of a price under every method: the chosen one, plus the lowest and highest across methods.
// A price whose lowest EV is below zero only has an edge if you trust one method over another.
export function evUnderMethods(pairOdds, side, price, { method = DEFAULT_METHOD, methods = ['multiplicative', 'power', 'shin', 'odds-ratio'] } = {}) {
  const out = {};
  for (const m of methods) { const f = fair(pairOdds, m); if (f) out[m] = { p: f.p[side], ev: evPct(f.p[side], price) }; }
  const evs = Object.values(out).map((x) => x.ev);
  return { main: out[method] || null, byMethod: out, low: evs.length ? Math.min(...evs) : null, high: evs.length ? Math.max(...evs) : null };
}
