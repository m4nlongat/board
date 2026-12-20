// Scores the de-vig methods against real results. Input: games [{ season?, hm, am, homeWin }] where hm and am are the
// American moneylines of the home and away side just before the game and homeWin is 1 or 0 (ties left out).
// Used by tools/devig-study.mjs (nflverse history) and by /api/calibration (this site's own recorded Pinnacle prices).
import { METHODS, implied, decimal } from './devig.js';

const NAMES = Object.keys(METHODS);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const clamp = (p) => Math.min(1 - 1e-9, Math.max(1e-9, p));
const logLoss = (p, y) => -(y ? Math.log(clamp(p)) : Math.log(1 - clamp(p)));
const brier = (p, y) => (p - y) ** 2;
const CUTS = [['+400 or longer', 400], ['+300 or longer', 300], ['+200 or longer', 200]];

export function evaluate(games) {
  const P = {}; for (const m of NAMES) P[m] = games.map((g) => { const f = METHODS[m]([implied(g.hm), implied(g.am)]); return f ? f[0] : null; });
  const idx = games.map((_, i) => i).filter((i) => NAMES.every((m) => P[m][i] != null));
  const out = { games: idx.length, margin: idx.length ? mean(idx.map((i) => implied(games[i].hm) + implied(games[i].am) - 1)) : null, methods: {}, longshots: {} };
  if (idx.length < 30) return out;
  const base = idx.map((i) => logLoss(P.multiplicative[i], games[i].homeWin));
  for (const m of NAMES) {
    const ll = idx.map((i) => logLoss(P[m][i], games[i].homeWin)), br = idx.map((i) => brier(P[m][i], games[i].homeWin));
    const d = ll.map((x, j) => x - base[j]), se = sd(d) / Math.sqrt(d.length), md = mean(d);
    out.methods[m] = { logLoss: mean(ll), brier: mean(br), diff: md, lo: md - 1.96 * se, hi: md + 1.96 * se };
  }
  for (const [label, minAm] of CUTS) {
    const side = [];
    for (const i of idx) for (const s of [0, 1]) {
      const g = games[i], am = s === 0 ? g.hm : g.am; if (am < minAm) continue;
      const p = {}; for (const m of NAMES) p[m] = s === 0 ? P[m][i] : 1 - P[m][i];
      side.push({ am, won: s === 0 ? g.homeWin : 1 - g.homeWin, p });
    }
    const n = side.length; if (!n) { out.longshots[label] = { n: 0 }; continue; }
    const wins = side.reduce((s, x) => s + x.won, 0), roi = side.map((x) => x.won * decimal(x.am) - 1);
    const rm = mean(roi), rse = n > 1 ? sd(roi) / Math.sqrt(n) : null;
    const L = { n, wins, roi: rm, roiLo: rse == null ? null : rm - 1.96 * rse, roiHi: rse == null ? null : rm + 1.96 * rse, methods: {} };
    for (const m of NAMES) {
      const v = side.reduce((s, x) => s + x.p[m] * (1 - x.p[m]), 0), exp = side.reduce((s, x) => s + x.p[m], 0);
      L.methods[m] = { said: exp / n, z: v > 0 ? (wins - exp) / Math.sqrt(v) : null, ev: mean(side.map((x) => x.p[m] * decimal(x.am) - 1)) };
    }
    out.longshots[label] = L;
  }
  return out;
}

// The method whose longshot predictions sit closest to what happened (smallest worst-case |z| over the cuts that have
// at least `minSides` sides). Not a verdict: with few results nothing can be told apart, and verdict() says so.
export function verdict(res, { minSides = 150, current = null } = {}) {
  const cuts = Object.values(res.longshots).filter((l) => l.n >= minSides);
  if (!cuts.length) return { enough: false, text: `Not enough longshot results yet (need ${minSides} sides priced +200 or longer).` };
  const worst = (m) => Math.max(...cuts.map((c) => Math.abs(c.methods[m].z ?? 0)));
  const ranked = Object.keys(METHODS).map((m) => [m, worst(m)]).sort((a, b) => a[1] - b[1]);
  const apart = ranked[ranked.length - 1][1] > 2;      // some method is rejected at about 2 sigma
  const cur = current && ranked.find(([m]) => m === current);
  return { enough: true, closest: ranked[0][0], ranked, distinguishable: apart, currentWorstZ: cur ? cur[1] : null,
    text: apart ? `Closest: ${ranked[0][0]}. At least one method is rejected by the results.` : `Closest: ${ranked[0][0]}, but no method is rejected (worst |z| ${ranked[ranked.length - 1][1].toFixed(2)}): the results cannot separate them yet.` };
}
