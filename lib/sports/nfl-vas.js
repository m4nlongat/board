// NFL VAS engine (refit from docs/research-nfl.md). Zero dependencies.
//  stage 1: walk-forward, exponentially weighted (half-life 16 games, 25% carried over the summer), shrunk, opponent-adjusted
//           team ratings + projected QB + schedule context -> ridge for home margin and total
//  stage 2: ridge on the stage-1 gap vs the OPEN total plus context -> predicted open->close move; |move| >= 1.0 PROVEN (shown
//           as "Provisional" until the live record confirms it), >= 0.75 LEAN, else PASS. Spreads stay UNPROVEN.
// The original's fitted coefficients were lost; this refits on public data at boot (deterministic for a given data set).
export const MODEL_VERSION = 'nfl-vas-refit-v2';
// Defaults for the ratings and the two fits. tools/model-study.mjs chose them walk-forward on seasons before the current one.
export const DEFAULTS = { halfLife: 8, carry: 0.25, kTeam: 10, kQb: 40, qbHalf: 150, lambdaM: 200, lambdaT: 200, level: false, mktLr: 0.5, mktLrT: 0.5, mktCarry: 0.7 };
export const BEFORE = { halfLife: 16, carry: 0.25, kTeam: 3, kQb: 120, qbHalf: 300, lambdaM: 6, lambdaT: 6, level: false, mktLr: 0, mktLrT: 0, mktCarry: 0.9 };   // the settings before the study, kept for comparison
const HFA = 1.5;
const QB_REPL = -0.15, LAMBDA2 = 4;
export const MARGIN_SD = 13.658, TOTAL_SD = 13.5;
const WEST = new Set(['SEA', 'SF', 'LA', 'LAC', 'LV', 'ARI', 'DEN']);
const STATS = ['off_pass', 'off_rush', 'def_pass', 'def_rush', 'off_succ', 'def_succ', 'st', 'pf', 'pa', 'pace', 'pass_rate'];
const erf = (x) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
export const normCdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));

/* ---------- linear algebra: ridge via normal equations ---------- */
function solve(A, b) {
  const n = b.length; const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12; for (let k = c; k <= n; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c]; if (!f) continue; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r) => r[n]);
}
export function ridge(X, y, lambda) {
  const n = X.length, p = X[0].length;
  const mu = Array(p).fill(0), sd = Array(p).fill(0); for (const r of X) for (let j = 0; j < p; j++) mu[j] += r[j] / n;
  for (const r of X) for (let j = 0; j < p; j++) sd[j] += (r[j] - mu[j]) ** 2 / n; for (let j = 0; j < p; j++) sd[j] = Math.max(Math.sqrt(sd[j]), 1e-6);
  const ym = y.reduce((a, b) => a + b, 0) / n;
  const Z = X.map((r) => r.map((v, j) => (v - mu[j]) / sd[j]));
  const A = Array.from({ length: p }, () => Array(p).fill(0)), bb = Array(p).fill(0);
  for (let i = 0; i < n; i++) { const z = Z[i], yy = y[i] - ym; for (let j = 0; j < p; j++) { bb[j] += z[j] * yy; for (let k = j; k < p; k++) A[j][k] += z[j] * z[k]; } }
  for (let j = 0; j < p; j++) { for (let k = 0; k < j; k++) A[j][k] = A[k][j]; A[j][j] += lambda; }
  const w = solve(A, bb);
  const predict = (r) => ym + r.reduce((s, v, j) => s + w[j] * (v - mu[j]) / sd[j], 0);
  const resid = X.map((r, i) => y[i] - predict(r)); const rmse = Math.sqrt(resid.reduce((s, v) => s + v * v, 0) / n);
  return { w, mu, sd, ym, n, lambda, rmse, predict };
}

/* ---------- walk-forward ratings ---------- */
function ew() { return { s: 0, w: 0 }; }
function newTeam() { const t = { season: null, last: null, qb: null, games: 0, mkt: 0, mktT: 0 }; for (const k of STATS) t[k] = ew(); return t; }

export function createEngine({ log = () => {}, params = {} } = {}) {
  const { halfLife: HALF_LIFE, carry: CARRY, kTeam: K_TEAM, kQb: K_QB, qbHalf: QB_HALF, lambdaM: LAMBDA_M, lambdaT: LAMBDA_T, level: LEVEL, mktLr: MKT_LR, mktLrT: MKT_LR_T, mktCarry: MKT_CARRY } = { ...DEFAULTS, ...params };
  const lam = 0.5 ** (1 / HALF_LIFE), lamQ = 0.5 ** (1 / QB_HALF), mean = (e, mu) => (e.s + K_TEAM * mu) / (e.w + K_TEAM);
  let league = null;   // { teams: Map, qbs: Map, lg: {stat: {s,w}}, rows: [...], fit1m, fit1t, fit2, built }
  const lgMean = (lg, k) => (lg[k].w ? lg[k].s / lg[k].w : 0);

  // Per-game pre-game features for home (h) vs away (a) given current states.
  function features(h, a, qh, qa, g, lg) {
    const r = (t, k) => mean(t[k], lgMean(lg, k)) - lgMean(lg, k);
    const q = (x) => (x ? { epa: (x.s + K_QB * QB_REPL) / (x.w + K_QB), exp: Math.log1p(x.n) } : { epa: QB_REPL, exp: 0 });
    const Qh = q(qh), Qa = q(qa);
    const rest = (g.hrest ?? 7) - (g.arest ?? 7);
    const bye = ((g.hrest ?? 7) >= 13 ? 1 : 0) - ((g.arest ?? 7) >= 13 ? 1 : 0), short = ((g.hrest ?? 7) <= 5 ? 1 : 0) - ((g.arest ?? 7) <= 5 ? 1 : 0);
    const dome = /dome|closed/i.test(g.roof || '') ? 1 : 0;
    const early = (g.time || '').slice(0, 5) <= '13:00';
    const wcEarly = (WEST.has(g.away) && early && !WEST.has(g.home) ? 1 : 0) - (WEST.has(g.home) && early && !WEST.has(g.away) ? 1 : 0);
    const diff = (k) => r(h, k) - r(a, k), sum = (k) => r(h, k) + r(a, k);
    const margin = [diff('off_pass'), diff('off_rush'), diff('def_pass'), diff('def_rush'), diff('off_succ'), diff('def_succ'), diff('st'), diff('pf'), diff('pa'), diff('pace'), diff('pass_rate'), Qh.epa - Qa.epa, Qh.exp - Qa.exp, Math.max(-10, Math.min(10, rest)), bye, short, g.neutral ? 1 : 0, g.div ? 1 : 0, dome, wcEarly];
    const total = [sum('off_pass'), sum('off_rush'), sum('def_pass'), sum('def_rush'), sum('off_succ'), sum('def_succ'), sum('pf'), sum('pa'), sum('pace'), sum('pass_rate'), Qh.epa + Qa.epa, Qh.exp + Qa.exp, dome, g.neutral ? 1 : 0, g.div ? 1 : 0, Math.abs(rest) > 6 ? 1 : 0];
    // What the closing lines of each team's EARLIER games said about it (never this game's line): a team rating in points
    // for the spread, and how far its games' totals closed from the league's usual total.
    if (MKT_LR) margin.push(h.mkt - a.mkt);
    if (MKT_LR_T) total.push((lg.mktT?.w ? lg.mktT.s / lg.mktT.w : 44) + h.mktT + a.mktT);
    if (LEVEL) total.push(2 * lgMean(lg, 'pf'));   // how much the league is scoring lately: the level the sums above sit on
    return { margin, total, ctx: { pfSum: sum('pf'), paSum: sum('pa'), defPassSum: sum('def_pass'), qbSum: Qh.epa + Qa.epa, dome } };
  }
  function update(team, opp, agg, lg, season) {
    if (team.season !== season) { if (team.season != null) for (const k of STATS) { team[k].s *= CARRY; team[k].w *= CARRY; } team.season = season; }
    const v = {};
    const oppAdj = (k, complement) => mean(opp[complement], lgMean(lg, complement)) - lgMean(lg, complement);
    v.off_pass = (agg.db ? agg.pepa / agg.db : lgMean(lg, 'off_pass')) - oppAdj('off_pass', 'def_pass');
    v.off_rush = (agg.ru ? agg.repa / agg.ru : lgMean(lg, 'off_rush')) - oppAdj('off_rush', 'def_rush');
    v.def_pass = (agg.oppDb ? agg.oppPepa / agg.oppDb : lgMean(lg, 'def_pass')) - oppAdj('def_pass', 'off_pass');
    v.def_rush = (agg.oppRu ? agg.oppRepa / agg.oppRu : lgMean(lg, 'def_rush')) - oppAdj('def_rush', 'off_rush');
    v.off_succ = agg.plays ? agg.succ / agg.plays : lgMean(lg, 'off_succ'); v.def_succ = agg.oppPlays ? agg.oppSucc / agg.oppPlays : lgMean(lg, 'def_succ');
    v.st = agg.stepa - (agg.oppStepa || 0); v.pf = agg.pf; v.pa = agg.pa; v.pace = agg.plays; v.pass_rate = agg.plays ? agg.db / agg.plays : 0.55;
    for (const k of STATS) { team[k].s = team[k].s * lam + v[k]; team[k].w = team[k].w * lam + 1; lg[k].s = lg[k].s * (0.5 ** (1 / 512)) + v[k]; lg[k].w = lg[k].w * (0.5 ** (1 / 512)) + 1; }
    team.games++;
  }
  function updateQb(qbs, team, agg) {
    let best = null; for (const [id, q] of Object.entries(agg.qbs || {})) { const x = qbs.get(id) || { s: 0, w: 0, n: 0, name: q.name }; x.s = x.s * lamQ ** q.db + q.epa; x.w = x.w * lamQ ** q.db + q.db; x.n += q.db; x.name = q.name || x.name; qbs.set(id, x); if (!best || q.db > best.db) best = { id, db: q.db }; }
    if (best) team.qb = best.id;
  }

  // Builds the league state and the fits from schedule rows + per-game-team aggregates. `opens` = { gameId: {spread,total} }.
  function build({ games, aggs, opens = {}, fitThrough = null, openSeasons = null }) {
    const t0 = Date.now();
    const byGame = new Map(); for (const a of aggs) { const m = byGame.get(a.gid) || {}; m[a.team] = a; byGame.set(a.gid, m); }
    const teams = new Map(), qbs = new Map(), lg = {}; for (const k of STATS) lg[k] = ew();
    const T = (abbr) => { if (!teams.has(abbr)) teams.set(abbr, newTeam()); return teams.get(abbr); };
    const rows = [];
    const order = [...games].filter((g) => g.type === 'REG' || g.type !== 'REG').sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) || a.id.localeCompare(b.id));
    for (const g of order) {
      const h = T(g.home), a = T(g.away);
      const f = features(h, a, h.qb && qbs.get(h.qb), a.qb && qbs.get(a.qb), g, lg);
      const row = { id: g.id, season: g.season, week: g.week, type: g.type, date: g.date, home: g.home, away: g.away, f, ready: h.games >= 4 && a.games >= 4, result: g.result, total: g.total, final: g.final, spreadClose: g.spreadClose, totalClose: g.totalClose, open: opens[g.id] || null, hqb: h.qb, aqb: a.qb, prevH: h.prevAny || null, prevA: a.prevAny || null };
      rows.push(row); h.prevAny = g.id; a.prevAny = g.id;
      if (!g.final) continue;
      for (const t of [h, a]) if (t.mseason !== g.season) { if (t.mseason != null) { t.mkt *= MKT_CARRY; t.mktT *= MKT_CARRY; } t.mseason = g.season; }
      if (MKT_LR && g.spreadClose != null) { const err = g.spreadClose - HFA * (g.neutral ? 0 : 1) - (h.mkt - a.mkt); h.mkt += MKT_LR / 2 * err; a.mkt -= MKT_LR / 2 * err; }
      if (MKT_LR_T && g.totalClose != null) { const L0 = (lg.mktT ||= ew()), base = L0.w ? L0.s / L0.w : g.totalClose, err = g.totalClose - (base + h.mktT + a.mktT); h.mktT += MKT_LR_T / 2 * err; a.mktT += MKT_LR_T / 2 * err; L0.s = L0.s * (0.5 ** (1 / 256)) + g.totalClose; L0.w = L0.w * (0.5 ** (1 / 256)) + 1; }
      const m = byGame.get(g.id); if (!m || !m[g.home] || !m[g.away]) { h.last = g; a.last = g; continue; }
      const H = m[g.home], A = m[g.away];
      const aggFor = (me, op, pf, pa) => ({ ...me, oppDb: op.db, oppPepa: op.pepa, oppRu: op.ru, oppRepa: op.repa, oppPlays: op.plays, oppSucc: op.succ, oppStepa: op.stepa, pf, pa });
      // opponent adjustment uses the ratings before this game for both sides
      const hv = aggFor(H, A, g.hs, g.as), av = aggFor(A, H, g.as, g.hs);
      const aSnap = JSON.parse(JSON.stringify(a)), hSnap = JSON.parse(JSON.stringify(h));
      update(h, aSnap, hv, lg, g.season); update(a, hSnap, av, lg, g.season);
      updateQb(qbs, h, H); updateQb(qbs, a, A); h.last = g; a.last = g;
    }
    // stage 1 fit: finished games that are ready, up to fitThrough season
    const train = rows.filter((r) => r.final && r.ready && r.result != null && (fitThrough == null || r.season <= fitThrough));
    const fit1m = ridge(train.map((r) => r.f.margin), train.map((r) => r.result), LAMBDA_M);
    const fit1t = ridge(train.map((r) => r.f.total), train.map((r) => r.total), LAMBDA_T);
    // stage 2 fit (totals): games with an open total and a close total
    const s2rows = rows.filter((r) => r.final && r.ready && r.open?.total != null && r.totalClose != null && (fitThrough == null || r.season <= fitThrough) && (!openSeasons || openSeasons.includes(r.season)));
    const x2 = (r, fairTotal) => [fairTotal - r.open.total, r.open.total, r.f.ctx.pfSum, r.f.ctx.paSum, r.f.ctx.defPassSum, r.f.ctx.qbSum, r.f.ctx.dome];
    const oos = rollingTotal(train, s2rows, fit1t);
    const fit2 = s2rows.length >= 60 ? ridge(s2rows.map((r) => x2(r, oos(r))), s2rows.map((r) => r.totalClose - r.open.total), LAMBDA2) : null;
    const corr2 = fit2 ? correlation(s2rows.map((r) => fit2.predict(x2(r, oos(r)))), s2rows.map((r) => r.totalClose - r.open.total)) : null;
    league = { lambdaM: LAMBDA_M, lambdaT: LAMBDA_T, teams, qbs, lg, rows, fit1m, fit1t, fit2, x2, built: Date.now(), fitThrough, stats: { stage1: { n: train.length, rmseMargin: round(fit1m.rmse, 3), rmseTotal: round(fit1t.rmse, 3), lambda: LAMBDA_M, lambdaTotal: LAMBDA_T }, stage2: fit2 ? { n: s2rows.length, corr: round(corr2, 3), lambda: LAMBDA2 } : { n: s2rows.length, note: 'not enough games with an opener' }, ms: Date.now() - t0 } };
    log(`nfl-vas built: ${rows.length} games, stage1 n=${train.length} rmse margin ${league.stats.stage1.rmseMargin} total ${league.stats.stage1.rmseTotal}, stage2 n=${s2rows.length} corr ${league.stats.stage2.corr ?? '-'} in ${league.stats.ms} ms`);
    return league.stats;
  }
  const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
  // Out-of-sample stage-1 predictions for the stage-2 rows: for each season, a stage-1 fit on the earlier seasons only.
  function rollingTotal(train, rows, fallback) {
    const bySeason = new Map();
    for (const s of new Set(rows.map((r) => r.season))) { const tr = train.filter((r) => r.season < s); bySeason.set(s, tr.length >= 300 ? ridge(tr.map((r) => r.f.total), tr.map((r) => r.total), LAMBDA_T) : fallback); }
    return (r) => (bySeason.get(r.season) || fallback).predict(r.f.total);
  }
  function correlation(x, y) { const n = x.length; if (n < 3) return null; const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; } return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null; }

  // Rolling-origin check for one season S: fit on < S, score bets at the open total vs the close total (plain normal, flat -110).
  function check({ games, aggs, opens, season, openSeasons }) {
    const saved = league;
    build({ games: games.filter((g) => g.season <= season), aggs, opens, fitThrough: season - 1, openSeasons: openSeasons.filter((s) => s < season) });
    const L = league; const test = L.rows.filter((r) => r.season === season && r.final && r.ready && r.open?.total != null && r.totalClose != null);
    const out = { season, n: test.length, bets: 0, clvEvPct: null, beatClose: null, corr: null };
    if (L.fit2 && test.length) {
      const preds = test.map((r) => L.fit2.predict(L.x2(r, L.fit1t.predict(r.f.total)))), actual = test.map((r) => r.totalClose - r.open.total);
      out.corr = round(correlation(preds, actual), 3);
      let ev = 0, beat = 0, n = 0;
      test.forEach((r, i) => { const mv = preds[i]; if (Math.abs(mv) < 1.0) return; n++; const over = mv > 0; const pWin = over ? 1 - normCdf((r.open.total - r.totalClose) / TOTAL_SD) : normCdf((r.open.total - r.totalClose) / TOTAL_SD); ev += pWin * (1 + 100 / 110) - 1; if ((over && r.totalClose > r.open.total) || (!over && r.totalClose < r.open.total)) beat++; });
      out.bets = n; out.clvEvPct = n ? round(100 * ev / n, 2) : null; out.beatClose = n ? round(beat / n, 3) : null;
    }
    league = saved; return out;
  }

  // Live read for one upcoming (or in-play / final) game. anchor = { openTotal, openSpread, fairOpen, at } captured by the caller
  // when the line was first seen after both teams' previous games were final; currentTotal = the market's total now.
  function read({ home, away, season, week, anchor = null, currentTotal = null }) {
    if (!league) return { status: 'LOADING', note: 'Model history is still loading.' };
    const L = league; const row = L.rows.find((r) => r.season === season && r.home === home && r.away === away && (week == null || r.week === week));
    if (!row) return { status: 'OFF', note: 'Game not in the model schedule.' };
    const h = L.teams.get(home), a = L.teams.get(away);
    const byId = L.byId || (L.byId = new Map(L.rows.map((r) => [r.id, r])));
    const prevFinal = (id) => !id || byId.get(id)?.final === true || byId.get(id)?.season !== row.season;
    if (!h || !a || !prevFinal(row.prevH) || !prevFinal(row.prevA)) return { status: 'WAIT', note: 'Reads start once both teams have played their previous game, the way the model was tested.' };
    if (!row.ready) return { status: 'WAIT', note: 'Both teams need four games of history before the model reads.' };
    const f = row.f; const fairMargin = L.fit1m.predict(f.margin), fairTotal = L.fit1t.predict(f.total);
    const out = { status: 'OK', model: MODEL_VERSION, fairTotal, fairMargin, sd: MARGIN_SD, winHome: normCdf(fairMargin / MARGIN_SD), spread: { status: 'UNPROVEN' }, total: { tier: 'PASS', label: 'No read', note: anchor ? undefined : 'No opening total anchored yet.' }, features: { hqb: L.qbs.get(row.hqb)?.name || null, aqb: L.qbs.get(row.aqb)?.name || null } };
    if (anchor?.openTotal != null && L.fit2) {
      const fairOpen = anchor.fairOpen ?? fairTotal;
      const move = L.fit2.predict(L.x2({ open: { total: anchor.openTotal }, f }, fairOpen));
      const tier = Math.abs(move) >= 1.0 ? 'PROVEN' : Math.abs(move) >= 0.75 ? 'LEAN' : 'PASS';
      out.total = { tier, label: tier === 'PROVEN' ? 'Provisional' : tier === 'LEAN' ? 'Lean' : 'No read', move, direction: move > 0 ? 'up' : 'down', openTotal: anchor.openTotal, fairOpen, expected: anchor.openTotal + move, currentTotal: currentTotal ?? null, anchoredAt: anchor.at ? new Date(anchor.at).toISOString() : null };
      if (tier === 'PROVEN') out.total.note = 'Refit of the research model (' + MODEL_VERSION + '); the holdout proof belongs to the original fit, so the live record must re-earn it.';
    }
    return out;
  }
  const status = () => (league ? { built: new Date(league.built).toISOString(), games: league.rows.length, fitThrough: league.fitThrough, ...league.stats } : null);
  return { build, check, read, status, get league() { return league; } };
}
