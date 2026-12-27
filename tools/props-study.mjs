// Fits and tests everything the Props page rests on, from settled games with every book's closing price.
//   node tools/props-study.mjs NFL NHL NCAAF MLB      writes lib/propcurves.json (one block per league)
// Input: data/odds-history/<LEAGUE>.jsonl (tools/fetch-odds-history.mjs) and <LEAGUE>.box.jsonl (tools/fetch-box-scores.mjs).
// Everything reported is judged on the later 40% of games by curves fitted on the first 60%; the saved curves then use all games.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as P from '../lib/propmath.js';
import { consensus, ev } from '../lib/propfair.js';
import { implied, decimal, fair } from '../lib/devig.js';

const DROP = new Set(['unknown', 'prizepicks', 'underdog', 'sleeper']);   // pick'em apps post flat prices, not a market
export const STATS = {
  NFL: ['passing_yards', 'passing_touchdowns', 'passing_completions', 'passing_attempts', 'passing_interceptions', 'passing_longestCompletion', 'passing+rushing_yards', 'rushing_yards', 'rushing_attempts', 'rushing_longestRush', 'receiving_yards', 'receiving_receptions', 'receiving_longestReception', 'rushing+receiving_yards', 'touchdowns', 'kicking_totalPoints', 'fieldGoals_made', 'defense_combinedTackles', 'defense_sacks'],
  NHL: ['points', 'assists', 'goals+assists', 'shots_onGoal', 'powerPlay_goals+assists', 'blocks', 'goalie_saves'],
  MLB: ['batting_hits', 'batting_totalBases', 'batting_homeRuns', 'batting_RBI', 'points', 'batting_hits+runs+rbi', 'batting_singles', 'batting_doubles', 'batting_stolenBases', 'batting_basesOnBalls', 'batting_strikeouts', 'pitching_strikeouts', 'pitching_outs', 'pitching_hits', 'pitching_basesOnBalls', 'pitching_earnedRuns'],
};
STATS.NCAAF = STATS.NFL;
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length, r3 = (x) => (x == null ? null : +x.toFixed(4));
let seed = 1; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

function read(file, each) { if (!existsSync(file)) return; for (const l of readFileSync(file, 'utf8').split('\n')) { if (!l) continue; let j; try { j = JSON.parse(l); } catch { continue; } each(j); } }
export function load(league) {
  // Did the bet stand? A player with no line sat out. Baseball books void a batter who did not start, and the feed does not say
  // who started, so a batter with a single trip to the plate is taken for a substitute.
  const took = (x, stat) => !!x && (league !== 'MLB' || stat.startsWith('pitching') || (x.batting_atBats || 0) + (x.batting_basesOnBalls || 0) + (x.batting_hitByPitch || 0) + (x.batting_sacrificeFlies || 0) + (x.batting_sacrificeBunts || 0) >= 2);
  const box = {}, rows = [], absent = [], seen = new Set();
  read(`data/odds-history/${league}.box.jsonl`, (b) => { box[b.id] = b; });
  read(`data/odds-history/${league}.jsonl`, (g) => {
    if (seen.has(g.id)) return; seen.add(g.id); const b = box[g.id];
    const pair = (base, over, under) => { const O = g.odds[`${base}-${over}`]?.[1] || {}, U = g.odds[`${base}-${under}`]?.[1] || {}, out = [];
      for (const [book, x] of Object.entries(O)) { if (DROP.has(book) || x[2] == null) continue; const line = over === 'yes' ? 0.5 : x[3]; if (line == null) continue; const u = U[book]; out.push({ book, line, over: x[2], under: u && u[2] != null && (over === 'yes' || u[3] === line) ? u[2] : null }); } return out; };
    const add = (stat, who, x, home, out = false) => {
      const q = pair(`${stat}-${who}-game-ou`, 'over', 'under'); const have = new Map(q.map((z) => [z.book, z]));
      for (const z of pair(`${stat}-${who}-game-yn`, 'yes', 'no')) { const h = have.get(z.book); if (!h) q.push(z); else if (h.under == null && z.under != null && h.line === 0.5) Object.assign(h, z); }
      if (q.length && x != null) (out ? absent : rows).push({ g: g.id, d: g.start, stat, who, home, x, q });
    };
    add('points', 'home', b?.score?.[1] ?? g.odds['points-home-game-ou-over']?.[0], 1); add('points', 'away', b?.score?.[0] ?? g.odds['points-away-game-ou-over']?.[0], 0);
    add('points', 'all', b?.score?.[0] != null ? b.score[0] + b.score[1] : g.odds['points-all-game-ou-over']?.[0], -1);
    if (!b) return;
    const done = new Set();
    for (const [k, [score]] of Object.entries(g.odds)) { const [stat, who, period] = k.split('-'); if (period !== 'game' || ['home', 'away', 'all'].includes(who) || done.has(stat + who) || !STATS[league].includes(stat)) continue; done.add(stat + who); add(stat, who, Math.max(0, score ?? 0), b.side[who], !took(b.box[who], stat)); }
  });
  for (const r of rows) if (['home', 'away'].includes(r.who)) r.stat = 'team_points'; else if (r.who === 'all') r.stat = 'game_points';
  rows.absent = absent; return rows;   // absent: priced but did not play. Bets void, so only the adds-up sums use them.
}

function simplex(f, x0, step, iters = 110) {
  let S = [x0, ...x0.map((_, i) => x0.map((v, j) => v + (i === j ? step[j] : 0)))].map((x) => [x, f(x)]);
  for (let k = 0; k < iters; k++) { S.sort((a, b) => a[1] - b[1]); const n = x0.length, c = x0.map((_, j) => mean(S.slice(0, n).map((s) => s[0][j]))), w = S[n][0], at = (t) => c.map((v, j) => v + t * (v - w[j])); const r = at(1), fr = f(r);
    if (fr < S[0][1]) { const e = at(2), fe = f(e); S[n] = fe < fr ? [e, fe] : [r, fr]; } else if (fr < S[n - 1][1]) S[n] = [r, fr]; else { const q = at(-0.5), fq = f(q); if (fq < S[n][1]) S[n] = [q, fq]; else S = S.map((s, i) => { if (!i) return s; const z = s[0].map((v, j) => (v + S[0][0][j]) / 2); return [z, f(z)]; }); }
    if (Math.abs(S[n][1] - S[0][1]) < 1e-4) break; }
  S.sort((a, b) => a[1] - b[1]); return S[0];
}
// For fitting, the centre is the average fair chance at the most posted line, so it does not depend on the curve being fitted.
const modal = (q) => { const c = new Map(); for (const z of q) c.set(z.line, (c.get(z.line) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1])[0][0]; };
function anchor(r) { if (r.a !== undefined) return r.a; const two = r.q.filter((z) => z.under != null); r.a = null; if (!two.length) return null; const line = modal(two), ps = two.filter((z) => z.line === line).map((z) => fair([z.over, z.under])).filter((f) => f && f.margin < 0.3).map((f) => P.logit(Math.min(0.99, Math.max(0.01, f.p[0])))); if (ps.length) r.a = { line, p: P.expit(mean(ps)) }; return r.a; }
const KINDS = { count: { x: [-2], s: [1], c: (t) => ({ kind: 'count', alpha: Math.exp(t[0]) }) }, flow: { x: [0.5, 1.3], s: [0.5, 0.2], c: (t) => ({ kind: 'flow', phi: Math.exp(t[0]), d: t[1] }) }, zero: { x: [2, 1.1, -1.2, 0.8], s: [0.5, 0.2, 0.5, 0.15], c: (t) => ({ kind: 'flow', phi: Math.exp(t[0]), d: t[1], a: Math.exp(t[2]), b: t[3] }) } };
function nll(c, R) { let s = 0; for (const r of R) { const m = P.meanFrom(c, r.a.p, r.a.line); s -= Math.log(Math.max(1e-7, P.cdf(c, m, r.x) - P.cdf(c, m, r.x - 1))); } return s / R.length; }
function fitCurve(R, kind) { const S = R.length > 1500 ? R.filter((_, i) => i % Math.ceil(R.length / 1500) === 0) : R, K = KINDS[kind]; const [t] = simplex((t) => (kind !== 'count' && (t[1] < 0.2 || t[1] > 2.4 || t[3] < 0.2 || t[3] > 2) ? 1e9 : nll(K.c(t), S)), K.x, K.s); const c = K.c(t); for (const k in c) if (typeof c[k] === 'number') c[k] = +c[k].toPrecision(5); if (c.kind === 'count' && c.alpha < 0.002) c.alpha = 0; return c; }

// Share interval by games: whole games are resampled, because results inside one game move together.
function gameCI(byGame, stat, n = 600) { const k = Object.keys(byGame), v = []; for (let b = 0; b < n; b++) { const J = []; for (let i = 0; i < k.length; i++) J.push(byGame[k[Math.floor(rnd() * k.length)]]); v.push(stat(J)); } v.sort((a, b) => a - b); return [v[Math.floor(n * 0.025)], v[Math.floor(n * 0.975)]]; }

// ---- correlations ------------------------------------------------------------------------------------------------
const npdf = (x) => Math.exp(-x * x / 2) / 2.5066282746310002;
function latent(rows, curves, hair, league, pool) {
  const G = {};
  for (const r of rows) { const c = curves[r.stat]; if (!c) continue; r.f ||= consensus(c, r.q, hair[r.stat], pool[r.stat]); if (!r.f) continue; const pl = ((G[r.g] ||= {})[r.who] ||= { home: r.home, st: {} }); pl.st[r.stat] = r; }
  for (const g of Object.values(G)) for (const [who, pl] of Object.entries(g)) { const mus = Object.fromEntries(Object.entries(pl.st).map(([k, r]) => [k, r.f.mu])); const ro = ['home', 'away', 'all'].includes(who) ? null : P.role(league, mus);
    pl.v = Object.entries(pl.st).map(([k, r]) => { const c = curves[k], lo = P.cdf(c, r.f.mu, r.x - 1), hi = Math.min(1 - 1e-6, Math.max(lo + 1e-7, P.cdf(c, r.f.mu, r.x))); const a = lo <= 1e-7 ? -9 : P.probit(lo), b = hi >= 1 - 1e-6 ? 9 : P.probit(hi); return { key: ro ? `${k}@${ro}` : k, r, a, b, e: (npdf(a) - npdf(b)) / Math.max(1e-7, hi - lo) }; }); }
  return G;
}
const CAP = 24000;   // a random sample of this many pairs per link is plenty, and baseball has millions
function pairs(G) {
  const T = {};
  for (const [g, pls] of Object.entries(G)) { const L = Object.entries(pls); for (let i = 0; i < L.length; i++) for (let j = i; j < L.length; j++) { const A = L[i][1], B = L[j][1], same = i === j; for (let m = 0; m < A.v.length; m++) for (let n = same ? m + 1 : 0; n < B.v.length; n++) { const a = A.v[m], b = B.v[n]; const l = (T[P.pairKey(P.relation(A.home, B.home, same), a.key, b.key)] ||= []); l.seen = (l.seen || 0) + 1; if (l.length < CAP) l.push([g, a, b]); else { const k = Math.floor(rnd() * l.seen); if (k < CAP) l[k] = [g, a, b]; } } } }
  return T;
}
function correlate(T, minN = 80) {
  const out = {};
  for (const [k, L] of Object.entries(T)) {
    if (L.length < minN) continue; const v1 = mean(L.map((x) => x[1].e ** 2)), v2 = mean(L.map((x) => x[2].e ** 2)); if (k.split('|')[1] !== k.split('|')[2] && v1 * v2 === 0) continue;
    const m1 = mean(L.map((x) => x[1].e)), m2 = mean(L.map((x) => x[2].e)), cv = mean(L.map((x) => (x[1].e - m1) * (x[2].e - m2))); let rho = cv / (v1 * v2);
    if (k.startsWith('same') || Math.abs(rho) > 0.25) {   // first-order estimate is not enough for strong links: maximise the likelihood of the observed cells
      const S = L.length > 700 ? L.filter((_, i) => i % Math.ceil(L.length / 700) === 0) : L;
      const f = (r) => { let s = 0; for (const [, a, b] of S) s -= Math.log(Math.max(1e-9, P.bvn(a.b, b.b, r) - P.bvn(a.a, b.b, r) - P.bvn(a.b, b.a, r) + P.bvn(a.a, b.a, r))); return s; };
      let lo = -0.97, hi = 0.97; for (let i = 0; i < 14; i++) { const x = lo + 0.382 * (hi - lo), y = lo + 0.618 * (hi - lo); if (f(x) < f(y)) hi = y; else lo = x; } rho = (lo + hi) / 2;
    }
    const by = {}; for (const [g, a, b] of L) by[g] = (by[g] || 0) + (a.e - m1) * (b.e - m2) - cv; const se = Math.sqrt(Object.values(by).reduce((s, x) => s + x * x, 0)) / L.length / (v1 * v2);
    out[k] = { rho: Math.max(-0.97, Math.min(0.97, rho)), se, n: L.length };
  }
  for (const rel of ['same', 'mate', 'opp', 'game']) { const E = Object.entries(out).filter(([k]) => k.startsWith(`${rel}|`)).map(([, v]) => v); if (!E.length) continue; const tau2 = Math.max(1e-5, mean(E.map((e) => e.rho ** 2)) - mean(E.map((e) => e.se ** 2))); for (const e of E) e.r = e.rho * tau2 / (tau2 + e.se ** 2); }
  return out;
}

// ---- one league --------------------------------------------------------------------------------------------------
function study(league, file) {
  const rows = load(league); if (!rows.length) return null; const dates = [...new Set(rows.map((r) => r.d))].sort(), cut = dates[Math.floor(dates.length * 0.6)];
  const by = {}; for (const r of rows) (by[r.stat] ||= []).push(r); const out = { games: new Set(rows.map((r) => r.g)).size, from: dates[0].slice(0, 10), to: dates.at(-1).slice(0, 10), stats: {} }, early = {}, hair = {}, late = {}, pool = {};
  const log = (...a) => console.log(...a); log(`\n${league}: ${out.games} games ${out.from} to ${out.to}`);
  for (const [stat, R0] of Object.entries(by).sort((a, b) => b[1].length - a[1].length)) {
    const R = R0.filter(anchor), tr = R.filter((r) => r.d < cut), te = R.filter((r) => r.d >= cut);
    const ratios = R0.flatMap((r) => { const two = r.q.filter((z) => z.under != null && z.line === 0.5).map((z) => fair([z.over, z.under])).filter((f) => f && f.margin < 0.3), one = r.q.filter((z) => z.under == null && z.line === 0.5).map((z) => implied(z.over)).filter((x) => x > 0.01 && x < 0.95); if (two.length < 1 || !one.length) return []; return [Math.log(mean(two.map((f) => f.p[0]))) / Math.log(mean(one))]; }).filter((x) => x > 0.5 && x < 2);
    if (ratios.length >= 100) { ratios.sort((a, b) => a - b); hair[stat] = +Math.max(1, ratios[ratios.length >> 1]).toFixed(3); }
    if (tr.length < 90 || te.length < 50) { log('  too few', stat, R.length); if (file.NFL?.stats?.[stat] && league === 'NCAAF') { out.stats[stat] = { ...file.NFL.stats[stat], borrowed: 'NFL', n: R.length }; early[stat] = late[stat] = file.NFL.stats[stat].curve; } continue; }
    const kinds = stat === 'team_points' || stat === 'game_points' || mean(R.map((r) => r.a.line)) > 3 ? Object.keys(KINDS) : ['count'];
    const F = kinds.map((k) => { const c = fitCurve(tr, k); return { k, c, tr: nll(c, tr), te: nll(c, te) }; }).sort((a, b) => a.tr - b.tr); let best = F[0]; const simple = F.find((f) => f.k === 'count'); if (simple && simple.tr - best.tr < 2 / tr.length) best = simple;
    early[stat] = best.c; late[stat] = fitCurve(R, best.k); let lo = 0, hi = 0; const mus = []; for (const r of te) { const m = P.meanFrom(best.c, r.a.p, r.a.line), a = P.cdf(best.c, m, r.x - 1), b = P.cdf(best.c, m, r.x), u = a + (b - a) * rnd(); mus.push(r.x - m); if (u < 0.1) lo++; else if (u > 0.9) hi++; }
    out.stats[stat] = { curve: late[stat], n: R.length, haircut: hair[stat] || null, pit: [lo / te.length, 1 - (lo + hi) / te.length, hi / te.length].map(r3) };
    log(`  ${stat.padEnd(27)} n ${String(R.length).padStart(5)} ${best.k.padEnd(5)} test ${F.map((f) => `${f.k} ${f.te.toFixed(4)}`).join('  ')}  PIT ${out.stats[stat].pit.map((x) => (100 * x).toFixed(0)).join('/')} bias ${mean(mus).toFixed(2)} haircut ${hair[stat] || '-'} ${JSON.stringify(late[stat])}`);
  }
  // Where some books post both sides and others only the over: does averaging the one-sided prices in help? Kept only when it clearly does.
  for (const [stat, R] of Object.entries(by)) { const h = hair[stat], c = late[stat]; if (!h || !c || stat.endsWith('_points')) continue; const o = {}; for (const r of R) { if (r.q.filter((z) => z.under == null).length < 3 || !r.q.some((z) => z.under != null)) continue; const a = consensus(c, r.q, h), b = consensus(c, r.q, h, true); if (!a || !b || a.sides !== 2) continue; const y = r.x >= 1 ? 1 : 0, l = (m) => { const p = 1 - P.cdf(c, m, 0); return -Math.log(Math.max(1e-5, y ? p : 1 - p)); }, z = (o[r.g] ||= [0, 0]); z[0]++; z[1] += l(b.mu) - l(a.mu); }
    const n = Object.values(o).reduce((s, z) => s + z[0], 0); if (n < 1000) continue; const ci = gameCI(o, (J) => J.reduce((s, z) => s + z[1], 0) / J.reduce((s, z) => s + z[0], 0)); if (ci[1] < 0) { pool[stat] = true; out.stats[stat].pool = true; log('  one-sided prices help', stat, ci); } }
  // consensus against single books, calibration, other books' lines, and what gaps paid: held-out games only
  const test = rows.filter((r) => r.d >= cut && early[r.stat] && !['team_points', 'game_points'].includes(r.stat)); const cal = Array.from({ length: 10 }, () => [0, 0, 0]), comp = {}, mv = {}, gaps = { '0-2': {}, '2-5': {}, '5-10': {}, '10+': {} }; const ll = (y, p) => -Math.log(Math.max(1e-6, y ? p : 1 - p));
  for (const r of test) {
    const c = early[r.stat], f = consensus(c, r.q, hair[r.stat], pool[r.stat]); if (!f || f.n < 2) continue; const L = modal(r.q), s = P.split(c, f.mu, L);
    if (r.x !== L) { const p = s.over / (s.over + s.under), y = r.x > L ? 1 : 0, b = cal[Math.min(9, Math.floor(p * 10))]; b[0]++; b[1] += p; b[2] += y; }
    for (const q of f.books) {
      if (q.off || !q.vs) continue; const t = P.split(c, q.vs.mu, q.line), p = t.over / (t.over + t.under);
      if (r.x !== q.line && q.sides === 2) { const y = r.x > q.line ? 1 : 0; const z = ((comp[q.book] ||= {})[r.g] ||= [0, 0, 0]); z[0]++; z[1] += ll(y, p) - ll(y, q.p); if (q.line !== L) { const w = (mv[r.g] ||= [0, 0, 0, 0]); w[0]++; w[1] += ll(y, p); w[2] += ll(y, q.p); } }
      for (const side of ['over', 'under']) { const e = q.vs[side]; if (e == null || e < 0 || e > 0.5) continue; const w = r.x === q.line ? 0 : (r.x > q.line) === (side === 'over') ? decimal(q[side]) - 1 : -1; const z = (gaps[e < 0.02 ? '0-2' : e < 0.05 ? '2-5' : e < 0.1 ? '5-10' : '10+'][r.g] ||= [0, 0, 0]); z[0]++; z[1] += w; z[2] += e; }
    }
  }
  const tot = (o, i) => Object.values(o).reduce((s, z) => s + z[i], 0), ratio = (J) => J.reduce((s, z) => s + z[1], 0) / Math.max(1, J.reduce((s, z) => s + z[0], 0));
  out.calibration = cal.map((b, i) => (b[0] < 30 ? null : { from: i / 10, n: b[0], said: r3(b[1] / b[0]), happened: r3(b[2] / b[0]) })).filter(Boolean);
  out.gaps = Object.entries(gaps).map(([band, o]) => { const n = tot(o, 0); return n < 50 ? { band, n } : { band, n, promised: r3(tot(o, 2) / n), paid: r3(tot(o, 1) / n), ci: gameCI(o, ratio).map(r3) }; });
  const C = Object.entries(comp).map(([b, o]) => ({ book: b, n: tot(o, 0), d: tot(o, 1) / tot(o, 0), ci: gameCI(o, ratio, 300) })).filter((x) => x.n > 400).sort((a, b) => a.d - b.d); out.vsBooks = { tested: C.length, better: C.filter((x) => x.ci[1] < 0).length, worse: C.filter((x) => x.ci[0] > 0).length };
  log('  calibration', out.calibration.map((b) => `${(100 * b.said).toFixed(0)}>${(100 * b.happened).toFixed(0)} (${b.n})`).join('  ')); log('  gaps', JSON.stringify(out.gaps)); log('  consensus of the others vs each book (log loss, negative = consensus better)', C.map((x) => `${x.book} ${(x.d * 1e4).toFixed(0)} [${x.ci.map((v) => (v * 1e4).toFixed(0)).join(',')}]`).join('; '));
  out.moved = { n: tot(mv, 0), curve: r3(tot(mv, 1) / tot(mv, 0)), book: r3(tot(mv, 2) / tot(mv, 0)) }; log('  at lines moved off the common one', JSON.stringify(out.moved));
  // Leans: does a stat's over come in as often as the prices say, and what did each side pay at the best price on the common line?
  const LT = {}, half = dates[dates.length >> 1];
  for (const r of rows) {
    const c = late[r.stat]; if (!c) continue; const f = consensus(c, r.q, hair[r.stat], pool[r.stat]); if (!f || f.sides !== 2 || f.n < 3) continue; const B = f.books.filter((b) => !b.off && b.sides === 2), k = modal(B); if (r.x === k) continue;
    const at = B.filter((b) => b.line === k), y = r.x > k ? 1 : 0, z = ((LT[r.stat] ||= {})[r.g] ||= [0, 0, 0, 0, r.d < half ? 0 : 1]);
    z[0]++; z[1] += y - P.overShare(c, f.mu, k); z[2] += y ? Math.max(...at.map((b) => decimal(b.over))) - 1 : -1; z[3] += y ? -1 : Math.max(...at.map((b) => decimal(b.under))) - 1;
  }
  for (const [stat, o] of Object.entries(LT)) {
    const g = Object.values(o), at = (i, J = g) => J.reduce((s, z) => s + z[i], 0) / Math.max(1, J.reduce((s, z) => s + z[0], 0)), n = tot(o, 0); if (n < 150) continue;
    const m = at(1), se = Math.sqrt(g.reduce((s, z) => s + (z[1] - m * z[0]) ** 2, 0)) / n, side = m < 0 ? 3 : 2, ci = (i) => gameCI(o, (J) => at(i, J)).map(r3), halves = [0, 1].map((h) => at(1, g.filter((z) => z[4] === h))), t = m / se;
    // Every stat is tested at once, so the bar is 3 standard errors, the same sign in both halves, and a best-price return above zero.
    const L = { n, gap: r3(m), ci: ci(1), t: +t.toFixed(1), halves: halves.map(r3), side: side === 3 ? 'under' : 'over', paid: r3(at(side)), paidCi: ci(side) }; L.holds = Math.abs(t) >= 3 && halves[0] * halves[1] > 0 && L.paidCi[0] > 0; out.stats[stat].lean = L;
    if (Math.abs(t) >= 2) log(`  lean ${stat} ${JSON.stringify(L)}`);
  }
  // correlations: fitted on the early games, tested on the late ones, then refitted on all
  const use = rows.filter((r) => early[r.stat]), T1 = correlate(pairs(latent(use.filter((r) => r.d < cut), early, hair, league, pool)));
  for (const r of use) delete r.f; const G2 = pairs(latent(use.filter((r) => r.d >= cut), early, hair, league, pool)), J = {}; let cells = 0;
  for (const [k, L] of Object.entries(G2)) { const e = T1[k]; if (!e || k.startsWith('same')) { if (!e) continue; } if (Math.abs(e.r) < 0.03) continue; const S = L.length > 1500 ? L.filter(() => rnd() < 1500 / L.length) : L;
    for (const [g, a, b] of S) { const pa = a.r.f, la = modal(a.r.q), lb = modal(b.r.q), sa = P.overShare(early[a.r.stat], pa.mu, la), sb = P.overShare(early[b.r.stat], b.r.f.mu, lb); if (a.r.x === la || b.r.x === lb || !(sa > 0.01 && sa < 0.99 && sb > 0.01 && sb < 0.99)) continue; const both = P.bvn(P.probit(sa), P.probit(sb), e.r), ya = a.r.x > la, yb = b.r.x > lb; const p = ya && yb ? both : ya ? sa - both : yb ? sb - both : 1 - sa - sb + both, q = (ya ? sa : 1 - sa) * (yb ? sb : 1 - sb); const rel = k.split('|')[0]; for (const w of [rel, 'all']) { const z = ((J[w] ||= {})[g] ||= [0, 0]); z[0]++; z[1] += Math.log(Math.max(1e-6, q)) - Math.log(Math.max(1e-6, p)); } cells++; } }
  out.jointTest = Object.fromEntries(Object.entries(J).map(([k, o]) => [k, { n: tot(o, 0), gain: +(tot(o, 1) / tot(o, 0)).toFixed(5), ci: gameCI(o, ratio, 400).map((x) => +x.toFixed(5)) }])); log('  joint prices vs treating legs as separate (log loss, negative = better)', JSON.stringify(out.jointTest));
  for (const r of use) delete r.f; const LG = latent(use, late, hair, league, pool), T = correlate(pairs(LG)); out.links = Object.fromEntries(Object.entries(T).filter(([, e]) => Math.abs(e.r) >= 0.02).map(([k, e]) => [k, [+e.r.toFixed(3), +e.se.toFixed(3), e.n]])); log('  links kept', Object.keys(out.links).length); for (const [k, v] of Object.entries(out.links).filter(([k]) => !k.startsWith('same')).sort((a, b) => Math.abs(b[1][0] / b[1][1]) - Math.abs(a[1][0] / a[1][1])).slice(0, 14)) log('    ', k, v.join(' '));
  for (const r of rows.absent) if (late[r.stat]) { r.f = consensus(late[r.stat], r.q, hair[r.stat], pool[r.stat]); if (r.f) ((LG[r.g] ||= {})[r.who] ||= { home: r.home, st: {} }).st[r.stat] = r; }
  out.addsUp = addsUp(league, LG); log('  adds up', JSON.stringify(out.addsUp));
  return out;
}
// How the players' expectations relate to the game's own prices on settled games: the usual share of the team the priced
// players make up, and how far a game normally strays from it.
function addsUp(league, G) {
  const SC = { NFL: 'touchdowns', NCAAF: 'touchdowns', NHL: 'points', MLB: 'points' }[league], TOP = P.TOP[league], S = [], Y = [];
  for (const [id, g] of Object.entries(G)) { const mu = (w, k) => g[w]?.st[k]?.f?.mu, all = mu('all', 'game_points'), both = mu('home', 'team_points') + mu('away', 'team_points'), fix = Number.isFinite(all + both) ? (all - both) / 2 : null;
   for (const [side, h] of [['away', 0], ['home', 1]]) { const team = Object.entries(g).filter(([w, p]) => !['home', 'away', 'all'].includes(w) && p.home === h).map(([, p]) => p.st);
    const sc = team.filter((s) => s[SC]?.f && s[SC].f.books.length >= 4).map((s) => s[SC].f.mu).sort((a, b) => b - a); if (fix != null && sc.length >= TOP) S.push([mu(side, 'team_points') + fix, sc.slice(0, TOP).reduce((a, b) => a + b, 0), id, TOP]);
    const qb = team.map((s) => s.passing_yards?.f?.mu).filter(Boolean), rec = team.map((s) => (s.passing_yards ? null : s.receiving_yards?.f?.mu)).filter(Boolean).sort((a, b) => b - a).slice(0, P.TOP_RECEIVERS); if (qb.length === 1 && rec.length === P.TOP_RECEIVERS) Y.push([qb[0], rec.reduce((a, b) => a + b, 0), rec.length]); } }
  const ols = (R) => { const mx = mean(R.map((r) => r[1])), my = mean(R.map((r) => r[0])), sl = R.reduce((s, r) => s + (r[1] - mx) * (r[0] - my), 0) / R.reduce((s, r) => s + (r[1] - mx) ** 2, 0), ic = my - sl * mx, sd = Math.sqrt(R.reduce((s, r) => s + (r[0] - ic - sl * r[1]) ** 2, 0) / (R.length - 2)), v = mean(R.map((r) => (r[0] - my) ** 2)); return { slope: r3(sl), base: r3(ic), sd: r3(sd), r2: r3(1 - sd * sd / v), n: R.length, players: r3(mean(R.map((r) => r.at(-1)))) }; };
  // The two teams stray together, so a game's usual gap is measured on whole games rather than assumed.
  const sco = S.length > 60 ? ols(S) : null; if (sco) { const by = {}; for (const r of S) (by[r[2]] ||= []).push(r[0] - sco.base - sco.slope * r[1]); const T = Object.values(by).filter((v) => v.length === 2).map(([a, b]) => (a + b) ** 2); sco.sdGame = r3(Math.sqrt(mean(T))); }
  return { scoring: sco, passing: Y.length > 60 ? ols(Y) : null };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const file = existsSync('lib/propcurves.json') ? JSON.parse(readFileSync('lib/propcurves.json', 'utf8')) : {};
  // --adds recomputes only the adds-up block from the saved curves.
  const args = process.argv.slice(2), adds = args.includes('--adds'), save = () => writeFileSync('lib/propcurves.json', `${JSON.stringify(file)}\n`);
  for (const league of args.filter((a) => !a.startsWith('--'))) {
    if (!adds) { const r = study(league, file); if (r) { file[league] = r; save(); } continue; }
    const K = file[league].stats, rows = load(league), G = {};
    for (const r of [...rows, ...rows.absent]) { const k = K[r.stat]; if (!k) continue; r.f = consensus(k.curve, r.q, k.haircut, !!k.pool); if (r.f) ((G[r.g] ||= {})[r.who] ||= { home: r.home, st: {} }).st[r.stat] = r; }
    file[league].addsUp = addsUp(league, G); console.log(league, JSON.stringify(file[league].addsUp)); save();
  }
}
