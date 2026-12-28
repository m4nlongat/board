// Does weather help my NFL totals? Usage: node tools/weather-study.mjs [dataDir]
// My model's total (walk-forward, as on the Performance page) plus a + b1 x wind + b2 x cold + b3 x roof, fitted on every
// season before the one scored, then scored once on each of the last three seasons. Wind and temperature come from
// nflverse's schedule, recorded at kickoff, so this is the most weather could add: the site would have a forecast.
// The same fit on the closing total says whether the market had already priced it.
import fs from 'node:fs';
import path from 'node:path';
import { footballPreds } from '../lib/performance.js';
import * as mod from '../lib/sports/nfl-vas.js';
import { createLoader } from '../lib/sports/nfl-vas-data.js';
import { parseCsvLine } from '../lib/sports/nfl-vas-data.js';

const root = process.argv[2] || process.env.DATA_DIR || 'data', mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const loader = createLoader({ dir: path.join(root, 'nfl-vas') });
const games = await loader.games({ refresh: false }), last = Math.max(...games.filter((g) => g.final).map((g) => g.season));
let aggs = []; for (let s = 2017; s <= last; s++) aggs = aggs.concat(await loader.pbpSeason(s, { current: false }));
const eng = mod.createEngine({ params: mod.DEFAULTS }); eng.build({ games: games.filter((g) => g.season >= 2017), aggs, opens: {}, fitThrough: null });
const P = footballPreds(eng.league.rows, { close: 'spreadClose', closeT: 'totalClose', minTrain: 500, lambdaM: mod.DEFAULTS.lambdaM, lambdaT: mod.DEFAULTS.lambdaT });
const lines = fs.readFileSync(path.join(root, 'nfl-vas/games.csv'), 'utf8').split('\n'), H = parseCsvLine(lines[0]), W = {};
for (const l of lines.slice(1)) { if (!l) continue; const c = parseCsvLine(l), g = (k) => c[H.indexOf(k)]; W[g('game_id')] = { roof: g('roof'), temp: Number(g('temp')), wind: Number(g('wind')) }; }
const feat = (q) => { const w = W[q.id]; if (!w) return null; const out = /outdoors|open/.test(w.roof); return [1, out && Number.isFinite(w.wind) ? w.wind : 0, out && Number.isFinite(w.temp) ? Math.max(0, 50 - w.temp) : 0, out ? 0 : 1]; };
function ols(X, y) {   // small normal equations with a light ridge so a quiet season cannot blow up
  const k = X[0].length, A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => X.reduce((s, x) => s + x[i] * x[j], 0) + (i === j && i ? 1 : 0))), b = Array.from({ length: k }, (_, i) => X.reduce((s, x, n) => s + x[i] * y[n], 0));
  for (let i = 0; i < k; i++) { let m = i; for (let r = i + 1; r < k; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r; [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]]; for (let r = 0; r < k; r++) { if (r === i) continue; const f = A[r][i] / A[i][i]; for (let c = i; c < k; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; } }
  return b.map((v, i) => v / A[i][i]);
}
const Q = P.filter((q) => Number.isFinite(q.t) && Number.isFinite(q.yt) && feat(q)), out = {};
for (const [name, base] of [['my model', (q) => q.t], ['closing total', (q) => q.ct]]) {
  const rows = [];
  for (const S of [last - 2, last - 1, last]) {
    const tr = Q.filter((q) => q.season < S && Number.isFinite(base(q))), te = Q.filter((q) => q.season === S && Number.isFinite(base(q)));
    const b = ols(tr.map(feat), tr.map((q) => q.yt - base(q)));
    for (const q of te) { const adj = feat(q).reduce((s, x, i) => s + x * b[i], 0); rows.push({ S, d: Math.abs(q.yt - base(q)) - Math.abs(q.yt - base(q) - adj), b }); }
    out[`${name} ${S} fit`] = b.map((v) => Math.round(v * 1000) / 1000);
  }
  const d = rows.map((r) => r.d), se = Math.sqrt(mean(d.map((x) => (x - mean(d)) ** 2)) / d.length);
  out[name] = { games: d.length, gainPoints: +mean(d).toFixed(3), range: [+(mean(d) - 1.645 * se).toFixed(3), +(mean(d) + 1.645 * se).toFixed(3)] };
}
console.log(JSON.stringify(out, null, 1));
