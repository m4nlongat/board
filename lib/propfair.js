// From the books' posted prices on one player stat to one fair curve, and back to every book's price.
// 1. Each book's two prices give its own fair chance of the over at its own line (margin removed by Shin, lib/devig.js).
// 2. Through the stat's curve that chance becomes the amount the book expects of the player (lib/propmath.js).
// 3. The books' expectations are averaged. Learned weights per book were tested on settled games and did not beat a plain
//    average, so every book counts once.
// 4. A book's own price is judged against the average of the OTHER books, never against itself.
import { fair, implied, decimal } from './devig.js';
import * as P from './propmath.js';

const MAX_MARGIN = 0.3;   // two prices further apart than this are not one market
export function readQuote(curve, q, haircut) {
  const o = implied(q.over), u = implied(q.under);
  if (q.line == null || (o == null && u == null)) return null;
  if (o != null && u != null) {
    const f = fair([q.over, q.under]); if (!f || f.margin > MAX_MARGIN || f.margin < -0.03) return null;
    const p = Math.max(0.004, Math.min(0.996, f.p[0]));
    return { ...q, p, margin: f.margin, sides: 2, mu: P.meanFrom(curve, p, q.line) };
  }
  if (o == null || !haircut || o >= 0.97) return null;
  const p = o ** haircut;      // only one side posted: its margin cannot be solved, so the measured average is taken out
  return { ...q, p, margin: null, sides: 1, mu: P.meanFrom(curve, p, q.line) };
}
const gmean = (a) => Math.exp(a.reduce((s, x) => s + Math.log(x), 0) / a.length);
const median = (a) => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
// EV of one unit at American odds, pushes returned.
export const ev = (s, odds, side) => { const w = side === 'over' ? s.over : s.under, l = side === 'over' ? s.under : s.over; return w * (decimal(odds) - 1) - l; };
export const fairOdds = (p) => { const d = 1 / p; return d >= 2 ? Math.round((d - 1) * 100) : -Math.round(100 / (d - 1)); };

// `pool` (measured per stat) averages one-sided prices in with the two-sided ones; otherwise they only stand in when no book
// posts both sides.
export function consensus(curve, quotes, haircut, pool = false) {
  const all = quotes.map((q) => readQuote(curve, q, haircut)).filter(Boolean); if (!all.length) return null;
  const two = all.filter((q) => q.sides === 2), base = two.length && !pool ? two : all;
  // A quote more than one spread from the middle book is a different market or a bad feed row: shown, not averaged.
  const mid = median(base.map((q) => q.mu)), sd = P.sdOf(curve, mid);
  for (const q of all) q.off = base.length > 2 && Math.abs(q.mu - mid) > sd;
  const used = base.filter((q) => !q.off), mu = gmean(used.map((q) => q.mu));
  const spread = used.length > 1 ? Math.sqrt(used.reduce((s, q) => s + Math.log(q.mu / mu) ** 2, 0) / (used.length - 1)) : null;
  for (const q of all) {
    const others = used.filter((x) => x.book !== q.book); if (others.length < 2) { q.vs = null; continue; }
    const m = gmean(others.map((x) => x.mu)), s = P.split(curve, m, q.line);
    q.vs = { mu: m, n: others.length, over: q.over == null ? null : ev(s, q.over, 'over'), under: q.under == null ? null : ev(s, q.under, 'under') };
  }
  return { mu, n: used.length, sides: two.length ? 2 : 1, spread, books: all };
}
