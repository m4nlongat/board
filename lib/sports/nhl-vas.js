// NHL VAS engine (refit from docs/research-nhl.md). Team vector from MoneyPuck game logs (xG for/against per 60, goals,
// shots, 5v5 xG share), exponentially weighted, opponent-adjusted and shrunk; rest and back-to-back; logistic stage 1
// for the home win (OT/SO included); ridge stage 2 for the open->close move of the no-vig home probability in logit
// units. Rule from the research: predicted move >= 0.08 -> DIAMOND read; >= 0.05 -> GOLD lean; else PASS.
import { ridge, normCdf } from './nfl-vas.js';
export const MODEL_VERSION = 'nhl-vas-refit-v2';
// Defaults for the ratings and the win fit. tools/model-study.mjs chose them walk-forward on seasons before the current one.
export const DEFAULTS = { halfLife: 6, carry: 0, k: 0.5, lambda1: 300, extra: true, mktLr: 0.5, mktCarry: 1 };
export const BEFORE = { halfLife: 25, carry: 0.5, k: 5, lambda1: 3, extra: false, mktLr: 0, mktCarry: 0.8 };   // the settings before the study, kept for comparison
const LAMBDA2 = 4;
const STATS = ['xgf', 'xga', 'gf', 'ga', 'sf', 'sa', 'xg5'];
const ew = () => ({ s: 0, w: 0 });
const round = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
export const logit = (p) => Math.log(p / (1 - p)), sigmoid = (x) => 1 / (1 + Math.exp(-x));
const implied = (a) => (a > 0 ? 100 / (a + 100) : -a / (-a + 100));
const decimal = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);

// Ridge-penalised logistic regression by IRLS on standardised inputs.
export function logistic(X, y, lambda, iters = 25) {
  if (!X.length) throw new Error('logistic: no training rows');
  const n = X.length, p = X[0].length;
  const mu = Array(p).fill(0), sd = Array(p).fill(0); for (const r of X) for (let j = 0; j < p; j++) mu[j] += r[j] / n;
  for (const r of X) for (let j = 0; j < p; j++) sd[j] += (r[j] - mu[j]) ** 2 / n; for (let j = 0; j < p; j++) sd[j] = Math.max(Math.sqrt(sd[j]), 1e-6);
  const Z = X.map((r) => [1, ...r.map((v, j) => (v - mu[j]) / sd[j])]); const m = p + 1; let w = Array(m).fill(0);
  for (let it = 0; it < iters; it++) {
    const A = Array.from({ length: m }, () => Array(m).fill(0)), b = Array(m).fill(0);
    for (let i = 0; i < n; i++) { const z = Z[i]; const eta = z.reduce((s, v, j) => s + v * w[j], 0); const pi = sigmoid(eta); const wt = Math.max(pi * (1 - pi), 1e-6); const t = eta + (y[i] - pi) / wt; for (let j = 0; j < m; j++) { b[j] += wt * z[j] * t; for (let k = j; k < m; k++) A[j][k] += wt * z[j] * z[k]; } }
    for (let j = 0; j < m; j++) { for (let k = 0; k < j; k++) A[j][k] = A[k][j]; if (j) A[j][j] += lambda; }
    const next = solve(A, b); const delta = next.reduce((s, v, j) => s + Math.abs(v - w[j]), 0); w = next; if (delta < 1e-7) break;
  }
  const predict = (r) => sigmoid(w[0] + r.reduce((s, v, j) => s + w[j + 1] * (v - mu[j]) / sd[j], 0));
  const ll = -X.reduce((s, r, i) => { const q = Math.min(1 - 1e-9, Math.max(1e-9, predict(r))); return s + (y[i] ? Math.log(q) : Math.log(1 - q)); }, 0) / n;
  return { w, mu, sd, n, lambda, logLoss: ll, predict };
}
function solve(A, b) {
  const n = b.length; const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c] || 1e-12; for (let k = c; k <= n; k++) M[c][k] /= d; for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c]; if (!f) continue; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
  return M.map((r) => r[n]);
}

export function createEngine({ log = () => {}, params = {} } = {}) {
  const { halfLife: HALF_LIFE, carry: CARRY, k: K, lambda1: LAMBDA1, extra: EXTRA, mktLr: MKT_LR, mktCarry: MKT_CARRY } = { ...DEFAULTS, ...params }, lam = 0.5 ** (1 / HALF_LIFE);
  let L = null;
  const lgMean = (lg, k) => (lg[k].w ? lg[k].s / lg[k].w : 0);
  const rating = (t, lg, k) => (t[k].s + K * lgMean(lg, k)) / (t[k].w + K) - lgMean(lg, k);
  function newTeam() { const t = { season: null, last: null, games: 0, lastDay: null, sgp: 0, sgd: 0, mkt: 0 }; for (const k of STATS) t[k] = ew(); return t; }
  function features(h, a, lg, day) {
    const d = (k) => rating(h, lg, k) - rating(a, lg, k);
    const hr = h.lastDay != null ? Math.min(7, day - h.lastDay) : 3, ar = a.lastDay != null ? Math.min(7, day - a.lastDay) : 3;
    const f = [d('xgf'), d('xga'), d('gf'), d('ga'), d('sf'), d('sa'), d('xg5'), hr - ar, hr <= 1 ? 1 : 0, ar <= 1 ? 1 : 0];
    // This season's goal difference per game, shrunk while the season is young (the standings' view of a team).
    if (EXTRA) { const gd = (t) => (t.sgp ? (t.sgd / t.sgp) * (t.sgp / (t.sgp + 10)) : 0); f.push(gd(h) - gd(a)); }
    // What the closing prices of each team's EARLIER games said about it, in log-odds (never this game's price).
    if (MKT_LR) f.push(h.mkt - a.mkt);
    return f;
  }
  function update(t, opp, row, lg, season) {
    if (t.season !== season) { if (t.season != null) for (const k of STATS) { t[k].s *= CARRY; t[k].w *= CARRY; } t.season = season; t.sgp = 0; t.sgd = 0; }
    t.sgp++; t.sgd += row.gf - row.ga + (row.sow || 0);
    const per60 = (v) => (row.toi ? (v / row.toi) * 3600 : null);
    const v = { xgf: per60(row.xgf), xga: per60(row.xga), gf: per60(row.gf), ga: per60(row.ga), sf: per60(row.sf), sa: per60(row.sa), xg5: row.xg5 };
    const adj = { xgf: 'xga', xga: 'xgf', gf: 'ga', ga: 'gf', sf: 'sa', sa: 'sf' };
    for (const k of STATS) { let x = v[k]; if (x == null || !Number.isFinite(x)) continue; if (adj[k]) x -= rating(opp, lg, adj[k]); t[k].s = t[k].s * lam + x; t[k].w = t[k].w * lam + 1; lg[k].s = lg[k].s * (0.5 ** (1 / 2000)) + v[k]; lg[k].w = lg[k].w * (0.5 ** (1 / 2000)) + 1; }
    t.games++;
  }
  // logs: team-game rows from the loader; odds: { "<yyyymmdd>|<home>|<away>": { closeHomeProb, openHomeProb, openHome, openAway } }
  // so: who won each shootout, { "yyyy-mm-dd|<home>|<away>": true when the home side won }. A shootout with no winner on
  // record is left out of the win fit rather than counted as a home loss.
  function build({ logs, odds = {}, upcoming = [], fitThrough = null, so = null }) {
    const soWin = (g) => { const v = so instanceof Map ? so.get(`${String(g.date).slice(0, 4)}-${String(g.date).slice(4, 6)}-${String(g.date).slice(6, 8)}|${g.home}|${g.away}`) : null; return v == null ? null : v ? 1 : 0; };
    const t0 = Date.now(); const byGame = new Map();
    for (const r of logs) { const g = byGame.get(r.gid) || { gid: r.gid, season: r.season, date: r.date }; if (r.home) g.h = r; else g.a = r; byGame.set(r.gid, g); }
    const games = [...byGame.values()].filter((g) => g.h && g.a).map((g) => ({ gid: g.gid, season: g.season, date: g.date, home: g.h.team, away: g.a.team, hg: g.h.gf, ag: g.a.gf, final: true, h: g.h, a: g.a }));
    for (const u of upcoming) games.push({ gid: u.gid, season: u.season, date: u.date, home: u.home, away: u.away, final: false });
    games.sort((x, y) => String(x.date).localeCompare(String(y.date)) || String(x.gid).localeCompare(String(y.gid)));
    const teams = new Map(), lg = {}; for (const k of STATS) lg[k] = ew(); const T = (t) => { if (!teams.has(t)) teams.set(t, newTeam()); return teams.get(t); };
    const rows = [];
    for (const g of games) {
      const h = T(g.home), a = T(g.away); const day = Math.floor(Date.parse(`${String(g.date).slice(0, 4)}-${String(g.date).slice(4, 6)}-${String(g.date).slice(6, 8)}T12:00:00Z`) / 86400e3);
      const f = features(h, a, lg, day); const o = odds[`${g.date}|${g.home}|${g.away}`] || null;
      // Projected regulation goals, from what each side creates and allows (expected goals per 60, opponent-adjusted)
      // around the league's scoring rate. Read before this game's result is folded in, so it never sees the answer.
      const base = lgMean(lg, 'gf'), mu = 2 * base + rating(h, lg, 'xgf') + rating(a, lg, 'xga') + rating(a, lg, 'xgf') + rating(h, lg, 'xga');
      rows.push({ gid: g.gid, season: g.season, date: g.date, home: g.home, away: g.away, f, ready: h.games >= 10 && a.games >= 10, y: g.final ? (g.hg !== g.ag ? (g.hg > g.ag ? 1 : 0) : soWin(g)) : null, final: g.final, open: o?.openHomeProb ?? null, close: o?.closeHomeProb ?? null, openHome: o?.openHome ?? null, openAway: o?.openAway ?? null, prevH: h.prevAny || null, prevA: a.prevAny || null, mu: base > 0 && Number.isFinite(mu) ? mu : null,
        // How it settled at a book: overtime or a shootout adds exactly one goal, and only a regulation win can be by two.
        tot: g.final ? g.hg + g.ag + (g.hg === g.ag ? 1 : 0) : null, dif: g.final ? g.hg - g.ag : null });
      h.prevAny = g.gid; a.prevAny = g.gid;
      if (!g.final) continue;
      if (MKT_LR) { for (const t of [h, a]) if (t.mseason !== g.season) { if (t.mseason != null) t.mkt *= MKT_CARRY; t.mseason = g.season; } if (o?.closeHomeProb > 0 && o.closeHomeProb < 1) { const err = logit(o.closeHomeProb) - 0.2 - (h.mkt - a.mkt); h.mkt += MKT_LR / 2 * err; a.mkt -= MKT_LR / 2 * err; } }
      const hSnap = { ...h, ...Object.fromEntries(STATS.map((k) => [k, { ...h[k] }])) }, aSnap = { ...a, ...Object.fromEntries(STATS.map((k) => [k, { ...a[k] }])) };
      const w = g.hg === g.ag ? soWin(g) : null;   // the standings give the shootout winner one goal
      update(h, aSnap, { ...g.h, sow: w === 1 ? 1 : w === 0 ? -1 : 0 }, lg, g.season); update(a, hSnap, { ...g.a, sow: w === 0 ? 1 : w === 1 ? -1 : 0 }, lg, g.season); h.last = g; a.last = g; h.lastDay = day; a.lastDay = day;
    }
    const train = rows.filter((r) => r.final && r.ready && r.y != null && (fitThrough == null || r.season <= fitThrough));
    const fit1 = logistic(train.map((r) => r.f), train.map((r) => r.y), LAMBDA1);
    const x2 = (r, p) => [logit(p) - logit(r.open), logit(r.open), r.f[7], r.f[8] - r.f[9]];
    const s2 = rows.filter((r) => r.final && r.ready && r.y != null && r.open != null && r.close != null && (fitThrough == null || r.season <= fitThrough));
    const bySeason = new Map(); for (const s of new Set(s2.map((r) => r.season))) { const tr = train.filter((r) => r.season < s); bySeason.set(s, tr.length >= 600 ? logistic(tr.map((r) => r.f), tr.map((r) => r.y), LAMBDA1) : fit1); }
    const oos = (r) => (bySeason.get(r.season) || fit1).predict(r.f);
    const fit2 = s2.length >= 100 ? ridge(s2.map((r) => x2(r, oos(r))), s2.map((r) => logit(r.close) - logit(r.open)), LAMBDA2) : null;
    const corr = (x, y) => { const n = x.length; if (n < 3) return null; const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; } return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null; };
    const mktLL = s2.length ? -s2.reduce((s, r) => s + (r.y ? Math.log(r.close) : Math.log(1 - r.close)), 0) / s2.length : null;
    const goals = fitGoals(rows, fitThrough);
    L = { lambda1: LAMBDA1, teams, lg, rows, fit1, fit2, x2, goals, built: Date.now(), fitThrough, stats: { stage1: { n: train.length, logLoss: round(fit1.logLoss), marketCloseLogLoss: round(mktLL), lambda: LAMBDA1 }, stage2: fit2 ? { n: s2.length, corr: round(corr(s2.map((r) => fit2.predict(x2(r, oos(r)))), s2.map((r) => logit(r.close) - logit(r.open))), 3) } : { n: s2.length }, ms: Date.now() - t0 } };
    log(`nhl-vas built: ${rows.length} games, stage1 n=${train.length} logloss ${L.stats.stage1.logLoss} (close ${L.stats.stage1.marketCloseLogLoss}), stage2 n=${s2.length} corr ${L.stats.stage2.corr ?? '-'} in ${L.stats.ms} ms`);
    return L.stats;
  }
  // The goals model. Total: the projection above, rescaled to how games actually settled (a straight-line fit), then a
  // Poisson count around it. Puck line: how often a side with a given win chance wins by two or more, learned from
  // games where the closing no-vig price gives that win chance. Both are fitted on seasons through `fitThrough` only.
  function fitGoals(rows, fitThrough) {
    const ok = (r) => r.final && r.ready && (fitThrough == null || r.season <= fitThrough);
    const tr = rows.filter((r) => ok(r) && r.mu != null && r.tot != null); if (tr.length < 400) return null;
    const n = tr.length, mx = tr.reduce((s, r) => s + r.mu, 0) / n, my = tr.reduce((s, r) => s + r.tot, 0) / n;
    let sxy = 0, sxx = 0; for (const r of tr) { sxy += (r.mu - mx) * (r.tot - my); sxx += (r.mu - mx) ** 2; }
    const b = sxx ? sxy / sxx : 0, a = my - b * mx;
    const pl = rows.filter((r) => ok(r) && r.close != null && r.close > 0 && r.close < 1 && r.dif != null);
    const byTwo = pl.length >= 300 ? { home: logistic(pl.map((r) => [logit(r.close)]), pl.map((r) => (r.dif >= 2 ? 1 : 0)), 1), away: logistic(pl.map((r) => [logit(r.close)]), pl.map((r) => (r.dif <= -2 ? 1 : 0)), 1), n: pl.length } : null;
    return { a, b, n, mean: my, byTwo };
  }
  // My model's goals for one game: the expected final total, and each side's chance to win by two or more given the
  // win chance my model posts. Null until both teams have ten games and the history is built. It needs no schedule row,
  // so a game that started before the last rebuild still has its pregame number.
  function goals({ home, away, pHome }) {
    const G = L?.goals, h = L?.teams.get(home), a = L?.teams.get(away); if (!G || !h || !a || h.games < 10 || a.games < 10) return null;
    // The same projection the fit used, from each team's rating after its last finished game.
    const lg = L.lg, base = lgMean(lg, 'gf'), mu = 2 * base + rating(h, lg, 'xgf') + rating(a, lg, 'xga') + rating(a, lg, 'xgf') + rating(h, lg, 'xga');
    if (!(base > 0) || !Number.isFinite(mu)) return null;
    const out = { total: round(G.a + G.b * mu, 3), home2: null, away2: null };
    if (G.byTwo && pHome > 0 && pHome < 1) { out.home2 = round(G.byTwo.home.predict([logit(pHome)])); out.away2 = round(G.byTwo.away.predict([logit(pHome)])); }
    return out;
  }
  function check({ logs, odds, season, so = null }) {
    const saved = L; build({ logs: logs.filter((r) => r.season <= season), odds, fitThrough: season - 1, so });
    const test = L.rows.filter((r) => r.season === season && r.final && r.ready && r.open != null && r.close != null && r.openHome != null);
    const out = { season, n: test.length, bets: 0, clvEvPct: null, beatClose: null, corr: null };
    if (L.fit2 && test.length) {
      const preds = test.map((r) => L.fit2.predict(L.x2(r, L.fit1.predict(r.f)))), actual = test.map((r) => logit(r.close) - logit(r.open));
      const n = preds.length; const mx = preds.reduce((a, b) => a + b, 0) / n, my = actual.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (preds[i] - mx) * (actual[i] - my); sxx += (preds[i] - mx) ** 2; syy += (actual[i] - my) ** 2; } out.corr = round(sxx && syy ? sxy / Math.sqrt(sxx * syy) : null, 3);
      let ev = 0, beat = 0, bets = 0;
      test.forEach((r, i) => { const mv = preds[i]; if (Math.abs(mv) < 0.08) return; bets++; const home = mv > 0; const pClose = home ? r.close : 1 - r.close; const price = home ? r.openHome : r.openAway; ev += pClose * decimal(price) - 1; if ((home && r.close > r.open) || (!home && r.close < r.open)) beat++; });
      out.bets = bets; out.clvEvPct = bets ? round(100 * ev / bets, 2) : null; out.beatClose = bets ? round(beat / bets, 3) : null;
    }
    L = saved; return out;
  }
  // anchor = { openHomeProb (no-vig), openHome, openAway, pModel, at }; current = { homeProb } (no-vig market now)
  function read({ gid, home, away, anchor = null, current = {} }) {
    if (!L) return { status: 'LOADING', note: 'Model history is still loading.' };
    const row = L.rows.find((r) => String(r.gid) === String(gid)) || L.rows.find((r) => !r.final && r.home === home && r.away === away);
    if (!row) return { status: 'OFF', note: 'Game not in the model schedule.' };
    const h = L.teams.get(row.home), a = L.teams.get(row.away); if (!h || !a || !row.ready) return { status: 'WAIT', note: 'Both teams need ten games of history before the model reads.' };
    const byId = L.byId || (L.byId = new Map(L.rows.map((r) => [String(r.gid), r])));
    const prevFinal = (id) => !id || byId.get(String(id))?.final === true;
    if (!prevFinal(row.prevH) || !prevFinal(row.prevA)) return { status: 'WAIT', note: 'Reads start once both teams have played their previous game.' };
    const p = L.fit1.predict(row.f);
    const out = { status: 'OK', model: MODEL_VERSION, pHome: round(p), tier: 'PASS', move: null, side: null };
    if (anchor?.openHomeProb != null && L.fit2) {
      const pOpen = anchor.pModel ?? p; const mv = L.fit2.predict(L.x2({ open: anchor.openHomeProb, f: row.f }, pOpen));
      const tier = Math.abs(mv) >= 0.08 ? 'DIAMOND' : Math.abs(mv) >= 0.05 ? 'GOLD' : 'PASS';
      out.tier = tier; out.side = mv > 0 ? 'home' : 'away'; out.move = { logit: round(mv), openHomeProb: round(anchor.openHomeProb), expectedHomeProb: round(sigmoid(logit(anchor.openHomeProb) + mv)), currentHomeProb: current.homeProb != null ? round(current.homeProb) : null, anchoredAt: anchor.at ? new Date(anchor.at).toISOString() : null };
    }
    return out;
  }
  const status = () => (L ? { built: new Date(L.built).toISOString(), games: L.rows.length, fitThrough: L.fitThrough, ...L.stats } : null);
  return { build, check, read, goals, status, get league() { return L; } };
}
