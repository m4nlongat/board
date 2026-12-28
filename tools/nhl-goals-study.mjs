// How good are my model's NHL total and puck-line chances on games it was not fitted on?
// Fits through season N-1, then scores season N (the current one): projected total against how games settled, and
// stated chances against how often they happened. Usage: node tools/nhl-goals-study.mjs [dataDir]
import path from 'node:path';
import { createLoader } from '../lib/sports/nhl-vas-data.js';
import { createXg } from '../lib/sports/nhl-xg.js';
import { createEngine, logit } from '../lib/sports/nhl-vas.js';
import { totalChance } from '../lib/nhlgoals.js';

const root = process.argv[2] || process.env.DATA_DIR || 'data';
const xg = createXg({ dir: path.join(root, 'nhl-xg') });
const loader = createLoader({ dir: path.join(root, 'nhl-vas'), log: () => {}, xg });
const logs = await loader.teamLogs({ minSeason: 2021 });
const pad = (n) => String(n).padStart(2, '0'); const dates = []; const today = new Date();
for (let y = 2023; y <= today.getUTCFullYear(); y++) for (let d = new Date(Date.UTC(y, 9, 1)); d <= new Date(Date.UTC(y + 1, 5, 30)) && d <= today; d.setUTCDate(d.getUTCDate() + 1)) dates.push(`${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`);
const st = await loader.odds(dates, { max: 0, concurrency: 1 }).catch(() => ({ byDate: {}, games: {} }));
const odds = {}; for (const [d, evs] of Object.entries(st.byDate || {})) for (const e of evs) { const o = st.games[e.id]; if (o) odds[`${d}|${e.home}|${e.away}`] = o; }
const cur = Math.max(...logs.map((r) => r.season));
const eng = createEngine(); eng.build({ logs, odds, fitThrough: cur - 1 });
const L = eng.league, G = L.goals;
console.log(`team games ${logs.length}, games with a closing price ${Object.keys(odds).length}, fitted through ${cur - 1}, scored on ${cur}`);
if (!G) { console.log('no goals model (too little history)'); process.exit(0); }
console.log(`total fit: settled = ${G.a.toFixed(3)} + ${G.b.toFixed(3)} x projection, n ${G.n}, mean settled total ${G.mean.toFixed(3)}; puck-line fit n ${G.byTwo?.n ?? 0}`);
const test = L.rows.filter((r) => r.final && r.ready && r.season === cur && r.mu != null);
const mae = (f) => test.reduce((s, r) => s + Math.abs(r.tot - f(r)), 0) / test.length;
const corr = (() => { const n = test.length, x = test.map((r) => r.mu), y = test.map((r) => r.tot), mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; } return sxy / Math.sqrt(sxx * syy); })();
const proj = (r) => G.a + G.b * r.mu;
console.log(`\nSeason ${cur}: ${test.length} games. Mean projected ${(test.reduce((s, r) => s + proj(r), 0) / test.length).toFixed(2)}, mean settled ${(test.reduce((s, r) => s + r.tot, 0) / test.length).toFixed(2)}`);
console.log(`Average miss: my model ${mae(proj).toFixed(3)} goals, same number every game (${G.mean.toFixed(2)}) ${mae(() => G.mean).toFixed(3)}; correlation ${corr.toFixed(3)}`);
const ll = (p, y) => -(y ? Math.log(p) : Math.log(1 - p));
const table = (name, items) => { // items: { p, y }
  const n = items.length; if (!n) return console.log(name, 'no games');
  const base = items.reduce((s, i) => s + i.y, 0) / n, mLL = items.reduce((s, i) => s + ll(i.p, i.y), 0) / n, bLL = items.reduce((s, i) => s + ll(base, i.y), 0) / n;
  const sorted = [...items].sort((a, b) => a.p - b.p), k = 4, out = [];
  for (let i = 0; i < k; i++) { const sl = sorted.slice(Math.floor(i * n / k), Math.floor((i + 1) * n / k)); out.push(`${(100 * sl.reduce((s, x) => s + x.p, 0) / sl.length).toFixed(1)}%→${(100 * sl.reduce((s, x) => s + x.y, 0) / sl.length).toFixed(1)}%`); }
  console.log(`${name}: n ${n}, said ${(100 * items.reduce((s, i) => s + i.p, 0) / n).toFixed(1)}% happened ${(100 * base).toFixed(1)}%; log loss ${mLL.toFixed(4)} vs flat ${bLL.toFixed(4)}; quarters said→happened ${out.join('  ')}`);
};
console.log('\nTotals (stated chance of the over, pushes left out):');
for (const line of [5.5, 6, 6.5]) table(`over ${line}`, test.filter((r) => r.tot !== line).map((r) => { const c = totalChance(proj(r), 'over', line); return { p: c.win / (c.win + c.lose), y: r.tot > line ? 1 : 0 }; }));
const pl = test.filter((r) => r.close != null && r.close > 0 && r.close < 1);
if (G.byTwo) { console.log('\nPuck line (win chance taken from the closing no-vig price):');
  table('home -1.5', pl.map((r) => ({ p: G.byTwo.home.predict([logit(r.close)]), y: r.dif >= 2 ? 1 : 0 })));
  table('away -1.5', pl.map((r) => ({ p: G.byTwo.away.predict([logit(r.close)]), y: r.dif <= -2 ? 1 : 0 })));
  const fav = pl.map((r) => (r.close >= 0.5 ? { p: G.byTwo.home.predict([logit(r.close)]), y: r.dif >= 2 ? 1 : 0 } : { p: G.byTwo.away.predict([logit(r.close)]), y: r.dif <= -2 ? 1 : 0 })); table('favourite -1.5', fav); }
