// Which way of removing the bookmaker's margin matches real results best?
// Data: nflverse closing moneylines for both sides of every game with a result (data/nfl-vas/games.csv).
// Same scoring code the site runs on its own recorded prices (lib/devig-eval.js, served at /api/calibration).
// Usage: node tools/devig-study.mjs [--from 2006] [--json]
import fs from 'node:fs';
import { evaluate, verdict } from '../lib/devig-eval.js';
import { DEFAULT_METHOD } from '../lib/devig.js';

const args = process.argv.slice(2);
const FROM = Number(args[args.indexOf('--from') + 1] || 2006);
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const [head, ...body] = parseCsv(fs.readFileSync(new URL('../data/nfl-vas/games.csv', import.meta.url), 'utf8'));
const ix = Object.fromEntries(head.map((h, i) => [h, i]));
const games = []; let ties = 0;
for (const r of body) {
  const season = Number(r[ix.season]), res = r[ix.result];
  if (!(season >= FROM) || res === '' || r[ix.home_moneyline] === '' || r[ix.away_moneyline] === '') continue;
  if (Number(res) === 0) { ties++; continue; }
  games.push({ season, hm: Number(r[ix.home_moneyline]), am: Number(r[ix.away_moneyline]), homeWin: Number(res) > 0 ? 1 : 0 });
}
const R = evaluate(games), V = verdict(R, { current: DEFAULT_METHOD });
const f = (x, d = 5) => (x >= 0 ? '+' : '') + x.toFixed(d);
console.log(`NFL closing moneylines ${FROM}-${games.at(-1).season}: ${R.games} games with a result (${ties} ties left out). Average margin ${(R.margin * 100).toFixed(2)}%.\n`);
console.log('1. Which method predicts the winner better? (home side, lower is better; difference against the multiplicative split, 95% interval)');
for (const [m, v] of Object.entries(R.methods)) console.log(`   ${m.padEnd(15)} logloss ${v.logLoss.toFixed(5)}  brier ${v.brier.toFixed(5)}  ${m === 'multiplicative' ? '(baseline)' : `${f(v.diff)} [${v.lo.toFixed(5)}, ${v.hi.toFixed(5)}]`}`);
console.log('\n2. Longshots: what each method said against what happened. z within +/-2 means it cannot be told apart from the results.');
for (const [label, L] of Object.entries(R.longshots)) {
  if (!L.n) continue;
  console.log(`\n   ${label}: ${L.n} sides, ${L.wins} won (${(L.wins / L.n * 100).toFixed(1)}%). A $1 bet on each returned ${(L.roi * 100).toFixed(1)}% (95% interval ${(L.roiLo * 100).toFixed(1)}% to ${(L.roiHi * 100).toFixed(1)}%).`);
  for (const [m, v] of Object.entries(L.methods)) console.log(`   ${m.padEnd(15)} said ${(v.said * 100).toFixed(2)}% to win   z ${f(v.z, 2)}   said EV ${(v.ev * 100).toFixed(1)}%`);
}
console.log(`\n3. ${V.text}  Method in use: ${DEFAULT_METHOD}${V.enough ? ` (worst |z| ${V.currentWorstZ.toFixed(2)})` : ''}.`);
if (args.includes('--json')) fs.writeFileSync(new URL('../data/devig-study.json', import.meta.url), JSON.stringify({ R, V }, null, 1));
