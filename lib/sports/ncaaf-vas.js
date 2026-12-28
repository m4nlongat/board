// NCAAF VAS engine (refit from docs/research-ncaaf.md). Walk-forward, exponentially weighted (half-life 9 games, 0.7 carried
// between seasons), opponent-adjusted offense/defense ratings shrunk (1 pseudo-game) to the league mean of the team's
// division; a market rating updated online from closing spreads (lr 0.4, carry 0.95, hfa 2); rest. Stage 1 ridge for the
// home margin and the total; stage 2 ridge (variant A, open-safe) for the open->close move of the spread and the total.
// A read needs predicted closing-line value >= 1.0 pt; >= 1.5 is a strong read. Variant A is UNPROVEN in the research
// (the proven variant B needs several books' openers captured live, which this server now records for the future).
import { ridge, normCdf } from './nfl-vas.js';
export const MODEL_VERSION = 'ncaaf-vas-refit-v2';
// Defaults for the ratings and the two fits. tools/model-study.mjs chose them walk-forward on seasons before the current one.
export const DEFAULTS = { halfLife: 5, carry: 0.5, k: 2, mktLr: 0.6, mktCarry: 0.85, lambdaM: 100, lambdaT: 100, mktLrT: 0.5 };
export const BEFORE = { halfLife: 9, carry: 0.7, k: 1, mktLr: 0.4, mktCarry: 0.95, lambdaM: 8, lambdaT: 8, mktLrT: 0 };   // the settings before the study, kept for comparison
const HFA = 2, SD = 15.8, TOTAL_SD = 16.57, LAMBDA2 = 6;
const STATS = ['pf', 'pa', 'epa', 'repa', 'pepa', 'fdr', 'expl', 'ypp', 'st', 'plays', 'depa', 'drepa', 'dpepa', 'dfdr', 'dexpl', 'dypp'];
const P5 = new Set(['SEC', 'Big Ten', 'Big 12', 'ACC', 'Pac-12', 'FBS Independents']);
const ew = () => ({ s: 0, w: 0 });
const round = (x, d = 3) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

export function createEngine({ log = () => {}, params = {} } = {}) {
  const { halfLife: HALF_LIFE, carry: CARRY, k: K, mktLr: MKT_LR, mktCarry: MKT_CARRY, lambdaM: LAMBDA_M, lambdaT: LAMBDA_T, mktLrT: MKT_LR_T } = { ...DEFAULTS, ...params }, lam = 0.5 ** (1 / HALF_LIFE);
  let L = null;
  const tierOf = (g) => { const p = (c) => P5.has(c || ''); if (g.hdiv !== 'fbs' || g.adiv !== 'fbs') return 'FCS'; if (p(g.hconf) && p(g.aconf)) return 'P5'; if (!p(g.hconf) && !p(g.aconf)) return 'G5'; return 'MIX'; };
  function newTeam(div) { const t = { season: null, last: null, games: 0, mkt: 0, mktT: 0, div }; for (const k of STATS) t[k] = ew(); return t; }
  const lgMean = (lg, div, k) => { const e = lg[div]?.[k]; return e && e.w ? e.s / e.w : 0; };
  const rating = (t, lg, k) => (t[k].s + K * lgMean(lg, t.div, k)) / (t[k].w + K) - lgMean(lg, 'fbs', k);
  function features(h, a, g, lg) {
    const d = (k) => rating(h, lg, k) - rating(a, lg, k), s = (k) => rating(h, lg, k) + rating(a, lg, k);
    const tier = tierOf(g); const rest = Math.max(-14, Math.min(14, (h.restDays ?? 7) - (a.restDays ?? 7)));
    const margin = [d('pf'), d('pa'), d('epa'), d('repa'), d('pepa'), d('fdr'), d('expl'), d('ypp'), d('st'), d('plays'), d('depa'), d('drepa'), d('dpepa'), d('dfdr'), d('dexpl'), d('dypp'), h.mkt - a.mkt, g.neutral ? 1 : 0, g.conf ? 1 : 0, rest, tier === 'FCS' ? (g.hdiv === 'fbs' ? 1 : -1) : 0, tier === 'MIX' ? (P5.has(g.hconf || '') ? 1 : -1) : 0];
    const total = [s('pf'), s('pa'), s('epa'), s('repa'), s('pepa'), s('fdr'), s('expl'), s('ypp'), s('plays'), s('depa'), s('dpepa'), s('drepa'), g.neutral ? 1 : 0, g.conf ? 1 : 0, tier === 'FCS' ? 1 : 0, tier === 'P5' ? 1 : 0];
    // How far the totals of each team's EARLIER games closed from the usual total (never this game's line).
    if (MKT_LR_T) total.push((lg.mktT?.w ? lg.mktT.s / lg.mktT.w : 52) + h.mktT + a.mktT);
    return { margin, total, tier, ctx: { pfSum: s('pf'), paSum: s('pa'), mktDiff: h.mkt - a.mkt } };
  }
  function update(t, opp, me, them, lg, season) {
    if (t.season !== season) { if (t.season != null) { for (const k of STATS) { t[k].s *= CARRY; t[k].w *= CARRY; } t.mkt *= MKT_CARRY; t.mktT *= MKT_CARRY; } t.season = season; }
    const v = { pf: me.pf, pa: me.pa, epa: me.epa, repa: me.repa, pepa: me.pepa, fdr: me.fdr, expl: me.expl, ypp: me.ypp, st: me.st, plays: me.plays, depa: them.epa, drepa: them.repa, dpepa: them.pepa, dfdr: them.fdr, dexpl: them.expl, dypp: them.ypp };
    const adj = { pf: 'pa', pa: 'pf', epa: 'depa', repa: 'drepa', pepa: 'dpepa', fdr: 'dfdr', expl: 'dexpl', ypp: 'dypp', depa: 'epa', drepa: 'repa', dpepa: 'pepa', dfdr: 'fdr', dexpl: 'expl', dypp: 'ypp' };
    for (const k of STATS) { let x = v[k]; if (x == null || !Number.isFinite(x)) continue; if (adj[k]) x -= rating(opp, lg, adj[k]); t[k].s = t[k].s * lam + x; t[k].w = t[k].w * lam + 1; const e = ((lg[t.div] ||= {})[k] ||= ew()); e.s = e.s * (0.5 ** (1 / 1500)) + v[k]; e.w = e.w * (0.5 ** (1 / 1500)) + 1; }
    t.games++;
  }
  // seasons: [{ season, games, stats, teams }], odds: { gid: {close, closeTotal, open, openTotal} }
  function rolling(train, rows, fkey, ykey, fallback) {
    const bySeason = new Map();
    for (const s of new Set(rows.map((r) => r.season))) { const tr = train.filter((r) => r.season < s); bySeason.set(s, tr.length >= 400 ? ridge(tr.map((r) => r.f[fkey]), tr.map((r) => r[ykey]), fkey === 'total' ? LAMBDA_T : LAMBDA_M) : fallback); }
    return (r) => (bySeason.get(r.season) || fallback).predict(r.f[fkey]);
  }
  function build({ seasons, odds = {}, fitThrough = null }) {
    const t0 = Date.now(); const teams = new Map(), lg = {}; const rows = [];
    const statByKey = new Map(); for (const S of seasons) for (const s of S.stats) statByKey.set(s.gid + '|' + s.teamId, s);
    const divOf = {}; for (const S of seasons) for (const [id, t] of Object.entries(S.teams)) divOf[id] = t.division;
    const T = (id, div) => { if (!teams.has(id)) teams.set(id, newTeam(div || divOf[id] || 'fcs')); const t = teams.get(id); if (div) t.div = div; return t; };
    const all = seasons.flatMap((S) => S.games).sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id.localeCompare(b.id));
    for (const g of all) {
      if (!g.homeId || !g.awayId) continue;
      const h = T(g.homeId, g.hdiv), a = T(g.awayId, g.adiv);
      const day = Date.parse(g.date) / 86400e3; h.restDays = h.lastDay != null ? Math.round(day - h.lastDay) : 7; a.restDays = a.lastDay != null ? Math.round(day - a.lastDay) : 7;
      const f = features(h, a, g, lg); const o = odds[g.id] || null;
      rows.push({ id: g.id, season: g.season, week: g.week, date: g.date, homeId: g.homeId, awayId: g.awayId, home: g.home, away: g.away, f, ready: h.games >= 3 && a.games >= 3 && g.hdiv === 'fbs' && g.adiv === 'fbs', result: g.result, total: g.total, final: g.final, close: o?.close ?? null, closeTotal: o?.closeTotal ?? null, open: o?.open ?? null, openTotal: o?.openTotal ?? null, prevH: h.prevAny || null, prevA: a.prevAny || null });
      h.prevAny = g.id; a.prevAny = g.id;
      if (!g.final) continue;
      const me = statByKey.get(g.id + '|' + g.homeId), them = statByKey.get(g.id + '|' + g.awayId);
      const hSnap = { ...h, ...Object.fromEntries(STATS.map((k) => [k, { ...h[k] }])) }, aSnap = { ...a, ...Object.fromEntries(STATS.map((k) => [k, { ...a[k] }])) };
      if (me && them) { update(h, aSnap, me, them, lg, g.season); update(a, hSnap, them, me, lg, g.season); }
      if (MKT_LR_T && o?.closeTotal != null) { const L0 = (lg.mktT ||= ew()), base = L0.w ? L0.s / L0.w : o.closeTotal, err = o.closeTotal - (base + h.mktT + a.mktT); h.mktT += MKT_LR_T / 2 * err; a.mktT += MKT_LR_T / 2 * err; L0.s = L0.s * (0.5 ** (1 / 800)) + o.closeTotal; L0.w = L0.w * (0.5 ** (1 / 800)) + 1; }
      if (o?.close != null) { const err = (o.close - HFA * (g.neutral ? 0 : 1)) - (h.mkt - a.mkt); h.mkt += MKT_LR / 2 * err; a.mkt -= MKT_LR / 2 * err; }
      h.last = g; a.last = g; h.lastDay = day; a.lastDay = day;
    }
    const train = rows.filter((r) => r.final && r.ready && r.result != null && (fitThrough == null || r.season <= fitThrough));
    const fit1m = ridge(train.map((r) => r.f.margin), train.map((r) => r.result), LAMBDA_M);
    const fit1t = ridge(train.map((r) => r.f.total), train.map((r) => r.total), LAMBDA_T);
    const x2 = (r, fair) => [fair - r.open, r.open, r.f.ctx.mktDiff, r.f.tier === 'FCS' ? 1 : 0, r.f.tier === 'P5' ? 1 : 0, r.week || 0];
    const x2t = (r, fair) => [fair - r.openTotal, r.openTotal, r.f.ctx.pfSum, r.f.ctx.paSum, r.f.tier === 'FCS' ? 1 : 0];
    const s2 = rows.filter((r) => r.final && r.ready && r.open != null && r.open !== 0 && r.close != null &&   // ESPN gives 0 for a missing opener; kept, it teaches the move as the whole closing spread
       (fitThrough == null || r.season <= fitThrough));
    const s2t = rows.filter((r) => r.final && r.ready && r.openTotal != null && r.closeTotal != null && (fitThrough == null || r.season <= fitThrough));
    const oosM = rolling(train, s2, 'margin', 'result', fit1m), oosT = rolling(train, s2t, 'total', 'total', fit1t);
    const fit2 = s2.length >= 80 ? ridge(s2.map((r) => x2(r, oosM(r))), s2.map((r) => r.close - r.open), LAMBDA2) : null;
    const fit2t = s2t.length >= 80 ? ridge(s2t.map((r) => x2t(r, oosT(r))), s2t.map((r) => r.closeTotal - r.openTotal), LAMBDA2) : null;
    // No extrapolation: a read may not be larger than the largest move the fit itself produced on its own training games.
    const moveCap = fit2 ? Math.max(...s2.map((r) => Math.abs(fit2.predict(x2(r, oosM(r)))))) : 0;
    const moveCapT = fit2t ? Math.max(...s2t.map((r) => Math.abs(fit2t.predict(x2t(r, oosT(r)))))) : 0;
    const corr = (x, y) => { const n = x.length; if (n < 3) return null; const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; } return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null; };
    L = { lambdaM: LAMBDA_M, lambdaT: LAMBDA_T, teams, lg, rows, fit1m, fit1t, fit2, fit2t, moveCap, moveCapT, x2, x2t, built: Date.now(), fitThrough, stats: { stage1: { n: train.length, rmseMargin: round(fit1m.rmse), rmseTotal: round(fit1t.rmse), lambda: LAMBDA_M, lambdaTotal: LAMBDA_T }, stage2: { spread: fit2 ? { n: s2.length, corr: round(corr(s2.map((r) => fit2.predict(x2(r, oosM(r)))), s2.map((r) => r.close - r.open))) } : { n: s2.length }, total: fit2t ? { n: s2t.length, corr: round(corr(s2t.map((r) => fit2t.predict(x2t(r, oosT(r)))), s2t.map((r) => r.closeTotal - r.openTotal))) } : { n: s2t.length } }, ms: Date.now() - t0 } };
    log(`ncaaf-vas built: ${rows.length} games, stage1 n=${train.length} rmse margin ${L.stats.stage1.rmseMargin} total ${L.stats.stage1.rmseTotal}, stage2 spread n=${s2.length} corr ${L.stats.stage2.spread.corr ?? '-'}, total n=${s2t.length} corr ${L.stats.stage2.total.corr ?? '-'} in ${L.stats.ms} ms`);
    return L.stats;
  }
  // Predicted CLV in points for the side the move favours, then the EV at -110 under a normal around the close.
  const clvPts = (move) => Math.abs(move);
  function check({ seasons, odds, season }) {
    const saved = L; build({ seasons: seasons.filter((S) => S.season <= season), odds, fitThrough: season - 1 });
    const test = L.rows.filter((r) => r.season === season && r.final && r.ready && r.open != null && r.close != null);
    const out = { season, n: test.length, bets: 0, clvEvPct: null, beatClose: null, corr: null };
    if (L.fit2 && test.length) {
      const preds = test.map((r) => L.fit2.predict(L.x2(r, L.fit1m.predict(r.f.margin)))), actual = test.map((r) => r.close - r.open);
      const n = preds.length; const mx = preds.reduce((a, b) => a + b, 0) / n, my = actual.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (preds[i] - mx) * (actual[i] - my); sxx += (preds[i] - mx) ** 2; syy += (actual[i] - my) ** 2; } out.corr = round(sxx && syy ? sxy / Math.sqrt(sxx * syy) : null);
      let ev = 0, beat = 0, bets = 0;
      test.forEach((r, i) => { const mv = preds[i]; if (Math.abs(mv) < 1.0) return; bets++; const homeSide = mv > 0; // market expected to move toward home: bet home at the open number
        const pWin = homeSide ? 1 - normCdf((r.open - r.close) / SD) : normCdf((r.open - r.close) / SD); ev += pWin * (1 + 100 / 110) - 1; if ((homeSide && r.close > r.open) || (!homeSide && r.close < r.open)) beat++; });
      out.bets = bets; out.clvEvPct = bets ? round(100 * ev / bets, 2) : null; out.beatClose = bets ? round(beat / bets) : null;
    }
    L = saved; return out;
  }
  // anchor = { openSpread (home-favoured positive), openTotal, fairMargin, fairTotal, at }; current = { spread, total } in the same convention.
  function read({ gid, anchor = null, current = {} }) {
    if (!L) return { status: 'LOADING', note: 'Model history is still loading.' };
    const row = L.rows.find((r) => r.id === String(gid)); if (!row) return { status: 'OFF', note: 'Game not in the model schedule.' };
    const h = L.teams.get(row.homeId), a = L.teams.get(row.awayId);
    const byId = L.byId || (L.byId = new Map(L.rows.map((r) => [r.id, r])));
    const prevFinal = (id) => !id || byId.get(id)?.final === true || byId.get(id)?.season !== row.season;
    if (!h || !a || !prevFinal(row.prevH) || !prevFinal(row.prevA)) return { status: 'WAIT', note: 'Reads start once both teams have played their previous game, the way the model was tested.' };
    if (!row.ready) return { status: 'WAIT', note: 'Both teams need three FBS games of history before the model reads.' };
    const fairMargin = L.fit1m.predict(row.f.margin), fairTotal = L.fit1t.predict(row.f.total);
    const out = { status: 'OK', model: MODEL_VERSION, margin: fairMargin, total: fairTotal, sd: SD, winHome: normCdf(fairMargin / SD), tier: 'PASS', variant: 'A', spread: { status: 'UNPROVEN' }, move: null, note: anchor ? undefined : 'No opening spread anchored yet.' };
    if (anchor?.openSpread != null && L.fit2) {
      const fairOpen = anchor.fairMargin ?? fairMargin;
      const move = L.fit2.predict(L.x2({ open: anchor.openSpread, f: row.f, week: row.week }, fairOpen));
      const clv = clvPts(move); const outside = Math.abs(move) > L.moveCap;   // beyond anything the fit produced on its own training games
      const tier = outside ? 'PASS' : clv >= 1.5 ? 'STRONG' : clv >= 1.0 ? 'READ' : clv >= 0.5 ? 'WEAK' : 'PASS';
      out.tier = tier; out.move = { margin: move, clv, side: move > 0 ? 'home' : 'away', openSpread: anchor.openSpread, fairOpen, expected: anchor.openSpread + move, currentSpread: current.spread ?? null, anchoredAt: anchor.at ? new Date(anchor.at).toISOString() : null, label: tier === 'STRONG' ? 'Strong read (unproven variant A)' : tier === 'READ' ? 'Read (unproven variant A)' : tier === 'WEAK' ? 'Weak' : 'No read' };
    }
    if (anchor?.openTotal != null && L.fit2t) { const fairOpenT = anchor.fairTotal ?? fairTotal; const mv = L.fit2t.predict(L.x2t({ openTotal: anchor.openTotal, f: row.f }, fairOpenT)); out.totalMove = { move: mv, openTotal: anchor.openTotal, expected: anchor.openTotal + mv, currentTotal: current.total ?? null, tier: Math.abs(mv) >= 1.0 && Math.abs(mv) <= L.moveCapT ? 'READ' : 'PASS' }; }
    return out;
  }
  const status = () => (L ? { built: new Date(L.built).toISOString(), games: L.rows.length, fitThrough: L.fitThrough, ...L.stats } : null);
  return { build, check, read, status, get league() { return L; } };
}
