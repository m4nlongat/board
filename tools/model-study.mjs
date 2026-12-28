// Which settings make my model's numbers closest to what happened? Walk-forward, and honest about the order of things:
// settings are chosen on seasons BEFORE the current one, then the current season is scored once with the winner.
// For every test season the fit sees only earlier seasons, and every rating sees only earlier games.
// Usage: node tools/model-study.mjs nhl|nfl|ncaaf [dataDir] [--set '{"halfLife":12}']
import fs from 'node:fs';
import path from 'node:path';
import { createLoader as nhlLoader } from '../lib/sports/nhl-vas-data.js';
import { createXg } from '../lib/sports/nhl-xg.js';
import { createEngine as nhlEngine, logistic, DEFAULTS as NHL_DEFAULTS } from '../lib/sports/nhl-vas.js';
import { hockeyPreds } from '../lib/performance.js';

const sport = process.argv[2] || 'nhl', root = (process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : '') || process.env.DATA_DIR || 'data';
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const ll = (p, y) => -(y ? Math.log(p) : Math.log(1 - p));
const fmt = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ');

// Coordinate search: change one setting at a time, keep a change only when it lowers the score, repeat until nothing moves.
const SET = process.argv.indexOf('--set') > 0 ? JSON.parse(process.argv[process.argv.indexOf('--set') + 1]) : null;   // score these settings, skip the search
async function search(start, grid, score, label) {
  if (SET) return { ...start, ...SET };
  let best = { ...start }, bs = await score(best); console.log(`${label} start   ${bs.toFixed(5)}  ${fmt(best)}`);
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const [k, vals] of Object.entries(grid)) for (const v of vals) {
      if (best[k] === v) continue; const s = await score({ ...best, [k]: v });
      if (s < bs - 1e-5) { best = { ...best, [k]: v }; bs = s; moved = true; console.log(`${label} better  ${bs.toFixed(5)}  ${fmt(best)}`); }
    }
    if (!moved) break;
  }
  return best;
}

if (sport === 'nhl') {
  const xg = createXg({ dir: path.join(root, 'nhl-xg') }), loader = nhlLoader({ dir: path.join(root, 'nhl-vas'), log: () => {}, xg });
  const logs = await loader.teamLogs({ minSeason: 2021 });
  const pad = (n) => String(n).padStart(2, '0'), dates = [], today = new Date();
  for (let y = 2023; y <= today.getUTCFullYear(); y++) for (let d = new Date(Date.UTC(y, 9, 1)); d <= new Date(Date.UTC(y + 1, 5, 30)) && d <= today; d.setUTCDate(d.getUTCDate() + 1)) dates.push(`${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`);
  const st = await loader.odds(dates, { max: 0, concurrency: 1 }).catch(() => ({ byDate: {}, games: {} }));
  const odds = {}; for (const [d, evs] of Object.entries(st.byDate || {})) for (const e of evs) { const o = st.games[e.id]; if (o) odds[`${d}|${e.home}|${e.away}`] = o; }
  let so = new Map(); try { so = new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(root, 'nhl-shootouts.json'), 'utf8'))).filter(([, v]) => v != null)); } catch { console.log('no shootout winners on disk: run the server once so it loads them'); }
  const cur = Math.max(...logs.map((r) => r.season));
  console.log(`team games ${logs.length}, closing prices ${Object.keys(odds).length}, shootout winners ${so.size}, current season ${cur}`);

  // Out-of-sample chances for the given seasons under one set of settings.
  const cache = new Map();
  function preds(P, useSo = true) {
    const key = JSON.stringify([P, useSo]); if (cache.has(key)) return cache.get(key);
    const eng = nhlEngine({ params: P }); eng.build({ logs, odds, fitThrough: null, so: useSo ? so : null });
    const rows = eng.league.rows.filter((r) => r.final && r.ready), out = [];
    for (const S of [...new Set(rows.map((r) => r.season))].sort()) {
      const tr = rows.filter((r) => r.season < S && r.y != null); if (tr.length < 900) continue;
      const fit = logistic(tr.map((r) => r.f), tr.map((r) => r.y), P.lambda1);
      for (const r of rows.filter((x) => x.season === S)) out.push({ gid: r.gid, season: S, p: fit.predict(r.f), c: r.close > 0 && r.close < 1 ? r.close : null, key: `${String(r.date).slice(0, 4)}-${String(r.date).slice(4, 6)}-${String(r.date).slice(6, 8)}|${r.home}|${r.away}`, tie: r.dif === 0, reg: r.dif > 0 ? 1 : 0 });
    }
    for (const q of out) q.y = q.tie ? (so.has(q.key) ? (so.get(q.key) ? 1 : 0) : null) : q.reg;   // always graded on the real winner
    cache.set(key, out); return out;
  }
  const score = (P, seasons) => mean(preds(P).filter((q) => q.y != null && seasons(q.season)).map((q) => ll(q.p, q.y)));
  function report(name, Q) {
    const G = Q.filter((q) => q.y != null), M = G.filter((q) => q.c != null);
    const ret = M.filter((q) => q.p !== q.c).map((q) => { const home = q.p > q.c, pc = home ? q.c : 1 - q.c, win = home ? q.y === 1 : q.y === 0; return win ? 1 / pc - 1 : -1; });
    const se = Math.sqrt(mean(ret.map((x) => (x - mean(ret)) ** 2)) / ret.length);
    // The trust dial, in log-odds: how much of my model's disagreement with the close is real (one-step logistic slope).
    let num = 0, den = 0; for (const q of M) { const g = Math.log(q.p / (1 - q.p)) - Math.log(q.c / (1 - q.c)); num += g * (q.y - q.c); den += g * g * q.c * (1 - q.c); }
    console.log(`  ${name.padEnd(26)} games ${String(G.length).padStart(4)}  log loss ${mean(G.map((q) => ll(q.p, q.y))).toFixed(4)}  | with a closing price ${M.length}: mine ${mean(M.map((q) => ll(q.p, q.y))).toFixed(4)} close ${mean(M.map((q) => ll(q.c, q.y))).toFixed(4)}  winners ${(100 * mean(M.map((q) => ((q.p > 0.5) === (q.y === 1) ? 1 : 0)))).toFixed(1)}% (close ${(100 * mean(M.map((q) => ((q.c > 0.5) === (q.y === 1) ? 1 : 0)))).toFixed(1)}%)  return ${(100 * mean(ret)).toFixed(1)}% ±${(164.5 * se).toFixed(1)}  dial ${(num / den).toFixed(2)}`);
  }
  const eng0 = nhlEngine(); eng0.build({ logs, odds, fitThrough: null, so });
  const formula = hockeyPreds(eng0.league.rows, so).map((q) => ({ ...q, y: q.won == null ? null : q.won ? 1 : 0 }));
  const before = (s) => s < cur, grid = { halfLife: [6, 9, 12, 18, 25, 40, 60, 100], carry: [0, 0.1, 0.2, 0.35, 0.5, 0.7, 0.9], k: [0.5, 1, 2, 5, 10, 20, 40], lambda1: [1, 3, 10, 30, 100, 300, 1000], extra: [false, true], mktLr: [0, 0.1, 0.2, 0.35, 0.5], mktCarry: [0.6, 0.8, 1] };
  const best = await search({ ...NHL_DEFAULTS }, grid, (P) => score(P, before), 'nhl');
  console.log(`\nChosen on seasons before ${cur}: ${fmt(best)}`);
  for (const [lab, ok] of [[`Seasons before ${cur} (used to choose)`, before], [`Season ${cur} (never used to choose)`, (s) => s === cur]]) {
    console.log(`\n${lab}`);
    const ids = new Set(preds(best).filter((q) => ok(q.season)).map((q) => q.gid));
    report('posted formula (today)', formula.filter((q) => ids.has(q.id)));
    report('fit, shootouts as losses', preds({ ...NHL_DEFAULTS }, false).filter((q) => ok(q.season)));
    report('fit, shootouts fixed', preds({ ...NHL_DEFAULTS }).filter((q) => ok(q.season)));
    report('fit, chosen settings', preds(best).filter((q) => ok(q.season)));
    for (const S of [...new Set(preds(best).filter((q) => ok(q.season)).map((q) => q.season))]) if (!ok(cur)) report(`  chosen, season ${S}`, preds(best).filter((q) => q.season === S));
  }
}

if (sport === 'nfl' || sport === 'ncaaf') {
  const { footballPreds, lineMarket } = await import('../lib/performance.js');
  const nfl = sport === 'nfl', mod = await import(nfl ? '../lib/sports/nfl-vas.js' : '../lib/sports/ncaaf-vas.js');
  let input, cfg;
  if (nfl) {
    const { createLoader } = await import('../lib/sports/nfl-vas-data.js'); const loader = createLoader({ dir: path.join(root, 'nfl-vas') });
    const games = await loader.games({ refresh: false }), last = Math.max(...games.filter((g) => g.final).map((g) => g.season));
    let aggs = []; for (let s = 2017; s <= last; s++) aggs = aggs.concat(await loader.pbpSeason(s, { current: false }));
    input = { games: games.filter((g) => g.season >= 2017), aggs, opens: {}, fitThrough: null }; cfg = { close: 'spreadClose', closeT: 'totalClose', minTrain: 500 };
  } else {
    const { createLoader } = await import('../lib/sports/ncaaf-vas-data.js'); const dir = path.join(root, 'ncaaf-vas'), loader = createLoader({ dir });
    const seasons = []; for (let s = 2022; s <= new Date().getUTCFullYear(); s++) { try { seasons.push(await loader.season(s, { current: false })); } catch { /* season not on disk */ } }
    input = { seasons, odds: JSON.parse(fs.readFileSync(path.join(dir, 'odds.json'), 'utf8')), fitThrough: null }; cfg = { close: 'close', closeT: 'closeTotal', minTrain: 400 };
  }
  const cache = new Map();
  function preds(P) {
    const key = JSON.stringify(P); if (cache.has(key)) return cache.get(key);
    const eng = mod.createEngine({ params: P }); eng.build(input);
    const out = footballPreds(eng.league.rows, { ...cfg, lambdaM: P.lambdaM, lambdaT: P.lambdaT }); cache.set(key, out); return out;
  }
  const cur = Math.max(...preds({ ...mod.DEFAULTS }).map((q) => q.season)), before = (s) => s < cur;
  const rmse = (Q, f) => Math.sqrt(mean(Q.map(f)));
  // Margin and total share the ratings, so the ratings are scored on both; each fit's own penalty only moves its own error.
  const score = (P) => { const Q = preds(P).filter((q) => before(q.season)); return rmse(Q, (q) => (q.m - q.y) ** 2) + rmse(Q, (q) => (q.t - q.yt) ** 2); };
  const grid = nfl
    ? { halfLife: [8, 12, 16, 24, 32, 48], carry: [0.1, 0.25, 0.4, 0.6, 0.8], kTeam: [1, 3, 6, 10], kQb: [40, 120, 300], qbHalf: [150, 300, 600], lambdaM: [2, 6, 20, 60, 200], lambdaT: [2, 6, 20, 60, 200], level: [false, true], mktLr: [0, 0.15, 0.3, 0.5], mktLrT: [0, 0.15, 0.3, 0.5], mktCarry: [0.7, 0.9, 1] }
    : { halfLife: [5, 9, 14, 20], carry: [0.5, 0.7, 0.85], k: [0.5, 1, 2, 4], mktLr: [0.2, 0.4, 0.6], mktCarry: [0.85, 0.95, 1], lambdaM: [2, 8, 30, 100], lambdaT: [2, 8, 30, 100], mktLrT: [0, 0.15, 0.3, 0.5] };
  const best = await search({ ...mod.DEFAULTS }, grid, score, sport);
  console.log(`\nChosen on seasons before ${cur}: ${fmt(best)}`);
  const B = { unit: 'points', bands: [[0, 1.5], [1.5, 3], [3, 5], [5, Infinity]] };
  function report(name, Q) {
    const line = (M, what) => `${what} bias ${mean(M.raw.map((q) => q.m - q.y)).toFixed(2)} (close ${mean(M.raw.map((q) => q.c - q.y)).toFixed(2)}) miss ${mean(M.raw.map((q) => Math.abs(q.m - q.y))).toFixed(3)} (close ${mean(M.raw.map((q) => Math.abs(q.c - q.y))).toFixed(3)}) side ${M.bigNote.split(' ')[0]} ${M.big} dial ${M.dial ? `${M.dial.b.toFixed(2)} [${M.dial.lo.toFixed(2)}, ${M.dial.hi.toFixed(2)}]` : '-'}`;
    const run = (pairs, key, what) => ({ ...lineMarket(pairs, { ...B, key, label: key, what }), raw: pairs.filter((q) => q.c != null) });
    console.log(`  ${name.padEnd(18)} games ${Q.length}  rmse ${rmse(Q, (q) => (q.m - q.y) ** 2).toFixed(3)} / ${rmse(Q, (q) => (q.t - q.yt) ** 2).toFixed(3)}\n      ${line(run(Q, 'spread', 'spread'), 'spread')}\n      ${line(run(Q.map((q) => ({ m: q.t, c: q.ct, y: q.yt })), 'total', 'total'), 'total ')}`);
  }
  for (const [lab, ok] of [[`Seasons before ${cur} (used to choose)`, before], [`Season ${cur} (never used to choose)`, (s) => s === cur]]) {
    console.log(`\n${lab}`); report('today', preds({ ...mod.DEFAULTS }).filter((q) => ok(q.season))); report('chosen settings', preds(best).filter((q) => ok(q.season)));
    if (!ok(cur)) for (const S of [...new Set(preds(best).map((q) => q.season))].filter(ok)) report(`  chosen ${S}`, preds(best).filter((q) => q.season === S));
  }
}
