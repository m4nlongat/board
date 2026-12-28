// Does the goalie edge help my NHL win chance? Usage: node tools/goalie-study.mjs [dataDir]
// The win chance the site posts comes from the fitted team model (lib/sports/nhl-vas.js), which knows nothing about goalies.
// This adds k x goalie edge to its log-odds. A goalie's figure is goals saved above an average goalie per 100 even-strength
// shots, from the league's own boxscores, counting only games before this one, shrunk toward average by K shots.
// k and K are fitted on last season and scored once on this season. Two versions of the starter: the one who really
// started (the most the goalie edge could add) and the team's most used goalie in its last ten games (what the site can
// know before the game).
import fs from 'node:fs';
import path from 'node:path';
import { createLoader as nhlLoader } from '../lib/sports/nhl-vas-data.js';
import { createXg } from '../lib/sports/nhl-xg.js';
import { createEngine, logistic, DEFAULTS } from '../lib/sports/nhl-vas.js';
import { boxscore } from '../lib/sports/nhl-sources.js';

const root = process.argv[2] || process.env.DATA_DIR || 'data', cacheFile = path.join(root, 'nhl-goalielines.json');
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1), ll = (p, y) => -Math.log(Math.min(0.999, Math.max(0.001, y ? p : 1 - p)));
const lg = (p) => Math.log(p / (1 - p)), sg = (x) => 1 / (1 + Math.exp(-x));
const xg = createXg({ dir: path.join(root, 'nhl-xg') }), loader = nhlLoader({ dir: path.join(root, 'nhl-vas'), log: () => {}, xg });
const logs = await loader.teamLogs({ minSeason: 2021 });
let so = new Map(); try { so = new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(root, 'nhl-shootouts.json'), 'utf8'))).filter(([, v]) => v != null)); } catch { /* no shootout winners: those games drop out */ }
const eng = createEngine({ params: DEFAULTS }); eng.build({ logs, odds: {}, fitThrough: null, so });
const rows = eng.league.rows.filter((r) => r.final && r.ready), cur = Math.max(...rows.map((r) => r.season)), seasons = [cur - 1, cur], P = [];
for (const S of seasons) {
  const tr = rows.filter((r) => r.season < S && r.y != null); const fit = logistic(tr.map((r) => r.f), tr.map((r) => r.y), DEFAULTS.lambda1);
  for (const r of rows.filter((x) => x.season === S)) {
    const key = `${String(r.date).slice(0, 4)}-${String(r.date).slice(4, 6)}-${String(r.date).slice(6, 8)}|${r.home}|${r.away}`;
    const y = r.dif === 0 ? (so.has(key) ? (so.get(key) ? 1 : 0) : null) : r.dif > 0 ? 1 : 0; if (y != null) P.push({ gid: String(r.gid), season: S, p: fit.predict(r.f), y });
  }
}
let lines = {}; try { lines = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { /* first run */ }
const need = P.filter((q) => !(q.gid in lines)); process.stdout.write(`seasons ${seasons.join(', ')}: ${P.length} games, ${need.length} boxscores to fetch `);
const sv = (s) => String(s || '0/0').split('/').map(Number);
for (let i = 0; i < need.length; i += 6) {
  await Promise.all(need.slice(i, i + 6).map(async (q) => {
    const b = await boxscore(q.gid, 864e5).catch(() => null); if (!b) return;
    const side = (k) => ({ team: b[k]?.abbrev, g: (b.playerByGameStats?.[k]?.goalies || []).filter((g) => g.shotsAgainst > 0 || g.starter).map((g) => ({ id: String(g.playerId), st: !!g.starter, es: sv(g.evenStrengthShotsAgainst) })) });
    lines[q.gid] = { date: b.gameDate, home: side('homeTeam'), away: side('awayTeam') };
  }));
  if (i % 120 === 0) { process.stdout.write('.'); fs.writeFileSync(cacheFile, JSON.stringify(lines)); }
}
fs.writeFileSync(cacheFile, JSON.stringify(lines)); console.log();

// Walk the games in order; each goalie's figure uses only the games before.
const byDate = P.filter((q) => lines[q.gid]).sort((a, b) => lines[a.gid].date.localeCompare(lines[b.gid].date) || a.gid.localeCompare(b.gid));
function edges(K) {
  const G = new Map(), team = new Map(); let lsv = 0, lsh = 0;
  const fig = (id) => { const g = G.get(id); if (!g || !lsh) return 0; const avg = lsv / lsh; return (100 * (g.sv - g.sh * avg)) / (g.sh + K); };
  const usual = (t) => { const h = (team.get(t) || []).slice(-10), c = {}; for (const id of h) c[id] = (c[id] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || null; };
  for (const q of byDate) {
    const L = lines[q.gid], st = (s) => (s.g.find((g) => g.st) || s.g[0])?.id;
    q.real = fig(st(L.home)) - fig(st(L.away)); q.guess = fig(usual(L.home.team) || st(L.home)) - fig(usual(L.away.team) || st(L.away));
    for (const s of [L.home, L.away]) {
      for (const g of s.g) { const [a, b] = g.es; const r = G.get(g.id) || { sv: 0, sh: 0 }; r.sv += a; r.sh += b; G.set(g.id, r); lsv += a; lsh += b; }
      const id = st(s); if (id) { const h = team.get(s.team) || []; h.push(id); team.set(s.team, h); }
    }
  }
}
const loss = (Q, k, f) => mean(Q.map((q) => ll(sg(lg(q.p) + k * q[f]), q.y)));
const out = {};
for (const f of ['real', 'guess']) {
  let best = null;
  for (const K of [250, 500, 1000, 2000, 4000]) { edges(K); const tr = byDate.filter((q) => q.season === cur - 1); for (let t = -0.3; t <= 0.3001; t += 0.005) { const k = Math.round(t * 1000) / 1000, v = loss(tr, k, f); if (!best || v < best.v) best = { K, k, v }; } }
  edges(best.K); const te = byDate.filter((q) => q.season === cur);
  const d = te.map((q) => ll(q.p, q.y) - ll(sg(lg(q.p) + best.k * q[f]), q.y)), se = Math.sqrt(mean(d.map((x) => (x - mean(d)) ** 2)) / d.length);
  out[f] = { K: best.K, k: best.k, trainGames: byDate.filter((q) => q.season === cur - 1).length, testGames: te.length, without: +loss(te, 0, f).toFixed(5), with: +loss(te, best.k, f).toFixed(5), gain: +mean(d).toFixed(5), range: [+(mean(d) - 1.645 * se).toFixed(5), +(mean(d) + 1.645 * se).toFixed(5)], liveK: +loss(te, 0.1, f).toFixed(5) };
}
console.log(JSON.stringify(out, null, 1));
