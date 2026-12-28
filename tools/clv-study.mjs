// Does the site's edge math find prices the market later agrees with? Closing-line value, measured on settled games.
// Input: data/odds-history/<LEAGUE>.jsonl (tools/fetch-odds-history.mjs): every book's first and last price for each game.
//
// A "pick" is what the Edges page would have flagged at the open: a book's opening price that beats the reference's
// no-vig opening price on the same number by at least MIN percent. Its closing-line value is what that same price is
// worth against the reference's no-vig CLOSING price. Above zero means the market moved toward the pick.
// The season is split in two by date: the recipe (how the margin is removed, which books are the reference, how big
// an edge has to be) is chosen on the first half and scored once on the second.
// Caveat, stated wherever the result is shown: a book's "open" is its own first price, and books do not all open at
// the same moment, so some picks compare a stale opener with a fresher reference.
//   node tools/clv-study.mjs [NFL NCAAF NHL MLB] [--json out.json]
import fs from 'node:fs'; import readline from 'node:readline'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { fair, evPct, implied, METHOD_NAMES } from '../lib/devig.js';

const here = path.dirname(fileURLToPath(import.meta.url)), DIR = path.join(here, '..', 'data', 'odds-history');
const argv = process.argv.slice(2), jsonAt = argv.indexOf('--json'), OUT = jsonAt >= 0 ? argv[jsonAt + 1] : null;
const LEAGUES = argv.filter((a, i) => /^[A-Z]+$/.test(a) && i !== jsonAt + 1); if (!LEAGUES.length) LEAGUES.push('NFL', 'NCAAF', 'NHL', 'MLB');
export const MARKETS = { ml: ['points-home-game-ml-home', 'points-away-game-ml-away'], spread: ['points-home-game-sp-home', 'points-away-game-sp-away'], total: ['points-all-game-ou-over', 'points-all-game-ou-under'] };
export const SHARP = ['pinnacle', 'circa', 'novig', 'prophetexchange', 'betonline', 'bookmaker'];
// confirm = Pinnacle sets the edge, and the price must also beat every other sharp book that has the same number.
export const REFS = { pinnacle: ['pinnacle'], sharp: SHARP, market: null, confirm: ['pinnacle'] };   // null = every book that prices the game
export const YARD = { books: ['pinnacle'], method: 'shin' };
const SKIP = new Set(['unknown', 'polymarket', 'kalshi', 'prophetexchange', 'novig', 'sporttrade']);   // exchanges and unnamed feeds are not picks (commission, no fixed price)
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null), median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const ci = (a) => { const n = a.length; if (n < 2) return null; const m = mean(a), se = Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1) / n); return [m - 1.96 * se, m + 1.96 * se]; };

// The no-vig chance of side 0 from a set of reference books, at one number: the median of each book's own no-vig chance.
export function refFair(quotes, books, method, at, line) {   // quotes: { book: [[odds0, line0], [odds1, line1]] } taken at `at` (0 open, 1 close)
  const ps = [];
  for (const [bk, q] of Object.entries(quotes)) {
    if (books && !books.includes(bk)) continue; if (!books && SKIP.has(bk)) continue;
    const a = q[0]?.[at], b = q[1]?.[at]; if (!a || !b || a[0] == null || b[0] == null || implied(a[0]) == null || implied(b[0]) == null) continue;
    if (line != null && a[1] !== line) continue;
    const f = fair([a[0], b[0]], method); if (f?.p?.[0] > 0 && f.p[0] < 1) ps.push(f.p[0]);
  }
  return ps.length ? { p: median(ps), n: ps.length } : null;
}
// The reference's own number at open or close (the most common line among its books).
function refLine(quotes, books, at) { const c = new Map(); for (const [bk, q] of Object.entries(quotes)) { if (books && !books.includes(bk)) continue; if (!books && SKIP.has(bk)) continue; const l = q[0]?.[at]?.[1]; if (l == null) continue; c.set(l, (c.get(l) || 0) + 1); } let best = null; for (const [l, n] of c) if (!best || n > best[1]) best = [l, n]; return best ? best[0] : null; }

// Every pick one game offers under a recipe.
export function picks(g, { method, ref, min }) {
  const out = [], books = REFS[ref];
  for (const [mk, [id0, id1]] of Object.entries(MARKETS)) {
    const o0 = g.odds[id0], o1 = g.odds[id1]; if (!o0 || !o1) continue;
    const quotes = {}; for (const bk of Object.keys(o0[1])) { const a = o0[1][bk], b = o1[1][bk]; if (!a || !b) continue; quotes[bk] = [[[a[0], mk === 'ml' ? null : a[1]], [a[2], mk === 'ml' ? null : a[3]]], [[b[0], mk === 'ml' ? null : b[1]], [b[2], mk === 'ml' ? null : b[3]]]]; }
    const L0 = mk === 'ml' ? null : refLine(quotes, books, 0), L1 = mk === 'ml' ? null : refLine(quotes, YARD.books, 1); if (mk !== 'ml' && (L0 == null || L1 == null)) continue;
    // The close is always judged by the same yardstick (Pinnacle, Shin), whatever recipe made the pick, so recipes can be compared.
    const f0 = refFair(quotes, books, method, 0, L0), f1same = refFair(quotes, YARD.books, YARD.method, 1, L0); if (!f0) continue;
    const s0 = Number(o0[0]), s1 = Number(o1[0]);
    for (const [bk, q] of Object.entries(quotes)) {
      if (SKIP.has(bk) || bk === 'pinnacle' || (books && books.includes(bk)) || (ref === 'confirm' && SHARP.includes(bk))) continue;
      for (const side of [0, 1]) {
        const mine = q[side][0], odds = mine[0]; if (odds == null || implied(odds) == null || (mk !== 'ml' && mine[1] !== (side ? (mk === 'spread' ? -L0 : L0) : L0))) continue;
        const p = side ? 1 - f0.p : f0.p, edge = evPct(p, odds); if (!(edge >= min) || edge > 25) continue;
        if (ref === 'confirm' && SHARP.some((sb) => { if (sb === 'pinnacle' || sb === bk || !quotes[sb]) return false; const f = refFair({ [sb]: quotes[sb] }, [sb], method, 0, L0); return f && evPct(side ? 1 - f.p : f.p, odds) <= 0; })) continue;   // above 25% is a bad quote, not a price
        // Value against the close: same number -> the price against the closing no-vig chance; number moved -> which way.
        let clv = null, toward = null;
        if (mk === 'ml' || L1 === L0) { if (f1same) { clv = evPct(side ? 1 - f1same.p : f1same.p, odds); toward = clv > 0; } }
        else toward = mk === 'spread' ? (side === 0 ? L1 < L0 : L1 > L0) : (side === 0 ? L1 > L0 : L1 < L0);
        // What happened, at the price taken (1 unit staked).
        let won = null;
        if (Number.isFinite(s0) && Number.isFinite(s1)) {
          if (mk === 'ml') won = s0 === s1 ? null : (side === 0 ? s0 > s1 : s1 > s0);
          else if (mk === 'spread') { const d = (side === 0 ? s0 - s1 : s1 - s0) + mine[1]; won = d === 0 ? null : d > 0; }
          else { const d = s0 - L0; won = d === 0 ? null : side === 0 ? d > 0 : d < 0; }
        }
        out.push({ game: g.id, start: g.start, mk, book: bk, side, odds, edge, clv, toward, won, ret: won == null ? 0 : won ? (odds > 0 ? odds / 100 : 100 / -odds) : -1 });
      }
    }
  }
  return out;
}
// One line a game and market: the best pick only, the way a person would take it.
const best = (P) => { const m = new Map(); for (const x of P) { const k = `${x.game}|${x.mk}|${x.side}`; if (!m.has(k) || m.get(k).edge < x.edge) m.set(k, x); } return [...m.values()]; };
export function score(P) {
  const B = best(P), priced = B.filter((x) => x.clv != null).map((x) => x.clv), known = B.filter((x) => x.toward != null), settled = B.filter((x) => x.won != null);
  return { picks: B.length, clv: mean(priced), clvRange: ci(priced), priced: priced.length, toward: known.filter((x) => x.toward).length, known: known.length, won: settled.filter((x) => x.won).length, settled: settled.length, ret: settled.length ? mean(settled.map((x) => x.ret)) * 100 : null, retRange: settled.length > 1 ? ci(settled.map((x) => x.ret)).map((v) => v * 100) : null, edge: mean(B.map((x) => x.edge)) };
}

async function load(L) { const out = []; const f = path.join(DIR, `${L}.jsonl`); if (!fs.existsSync(f)) return out;
  for await (const line of readline.createInterface({ input: fs.createReadStream(f) })) { if (!line) continue; const g = JSON.parse(line); const odds = {}; for (const ids of Object.values(MARKETS)) for (const id of ids) if (g.odds[id]) odds[id] = g.odds[id]; out.push({ id: g.id, start: g.start, home: g.home, away: g.away, odds }); }
  return out.sort((a, b) => String(a.start).localeCompare(String(b.start))); }

const f1 = (x) => (x == null ? '-' : `${x >= 0 ? '+' : ''}${x.toFixed(2)}%`), line = (s) => `picks ${String(s.picks).padStart(5)}  value at the close ${f1(s.clv)} ${s.clvRange ? `[${f1(s.clvRange[0])}, ${f1(s.clvRange[1])}]` : ''} on ${s.priced}  moved toward ${s.toward}/${s.known} (${s.known ? (100 * s.toward / s.known).toFixed(1) : '-'}%)  result ${s.won}-${s.settled - s.won} ${f1(s.ret)}`;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = { builtAt: new Date().toISOString().slice(0, 10), today: { method: 'shin', ref: 'pinnacle', min: 1 }, leagues: {} };
  const all = {}; for (const L of LEAGUES) all[L] = await load(L);
  // Recipes are compared like for like: each one's strongest N picks in the first half of each season (N = what today's
  // recipe flags at 2% or more), judged by value at the close per pick. The winner is scored once on the second half.
  const halves = {}; for (const L of LEAGUES) { const G = all[L], cut = Math.floor(G.length / 2); halves[L] = [G.slice(0, cut), G.slice(cut)]; }
  const run = (R, h) => LEAGUES.flatMap((L) => halves[L][h].flatMap((g) => picks(g, R)));
  const top = (P, n) => best(P).sort((a, b) => b.edge - a.edge).slice(0, n);
  const N = [0, 1].map((h) => best(run({ ...report.today, min: 2 }, h)).length);
  let chosen = null, cs = null; const table = [];
  for (const method of (argv.includes('--quick') ? ['shin'] : METHOD_NAMES)) for (const ref of Object.keys(REFS)) { const R = { method, ref, min: 0.5 }, s = score(top(run(R, 0), N[0])); table.push({ ...R, ...s }); if (s.clv != null && (cs == null || s.clv > cs)) { cs = s.clv; chosen = { method, ref }; } }
  console.log(`First half of each season (used to choose): each recipe's strongest ${N[0]} picks`);
  for (const t of table.sort((a, b) => b.clv - a.clv)) console.log(`  ${t.method.padEnd(15)} ${t.ref.padEnd(9)} ${line(t)}`);
  console.log(`\nChosen: ${JSON.stringify(chosen)}   Today: ${JSON.stringify(report.today)}`);
  report.chosen = chosen; report.table = table.map(({ method, ref, clv, clvRange, toward, known, ret }) => ({ method, ref, clv, clvRange, toward, known, ret }));
  for (const [name, R0] of [['today', report.today], ['chosen', chosen]]) {
    const R = { ...R0, min: 0.5 }; console.log(`\nSecond half of each season (never used to choose), recipe ${name}: strongest ${N[1]} picks`);
    const P = top(run(R, 1), N[1]); console.log(`  ALL    ${line(score(P))}`); report[name] = { all: score(P), byMarket: {}, byLeague: {}, bands: [] };
    for (const mk of Object.keys(MARKETS)) { const s = score(P.filter((x) => x.mk === mk)); report[name].byMarket[mk] = s; console.log(`  ${mk.padEnd(6)} ${line(s)}`); }
    for (const L of LEAGUES) { const ids = new Set(halves[L][1].map((g) => g.id)), s = score(P.filter((x) => ids.has(x.game))); report[name].byLeague[L] = { ...s, games: halves[L][1].length, from: halves[L][1][0]?.start?.slice(0, 10), to: halves[L][1].at(-1)?.start?.slice(0, 10) }; console.log(`  ${L.padEnd(6)} ${line(s)}`); }
    const A = best(run({ ...R0, min: 0 }, 1)); for (const [lo, hi] of [[0, 1], [1, 2], [2, 3], [3, 5], [5, 25]]) { const s = score(A.filter((x) => x.edge >= lo && x.edge < hi)); report[name].bands.push({ lo, hi, ...s }); console.log(`  edge ${lo}-${hi}%`.padEnd(14), line(s)); }
    // Longshots and favourites apart: where the way the margin is removed matters most.
    for (const [lab, f] of [['price +200 or longer', (x) => x.odds >= 200], ['price shorter than +200', (x) => x.odds < 200]]) { const s = score(A.filter((x) => x.edge >= 2 && f(x))); (report[name].byPrice ||= []).push({ label: lab, ...s }); console.log(`  ${lab.padEnd(24)} ${line(s)}`); }
  }
  // The bar: a price picked with no edge at all (every opening price on the reference's number), same half.
  const base = score(run({ ...report.today, min: -100 }, 1)); report.everyPrice = base; console.log(`\n  every price, no filter: ${line(base)}`);
  if (OUT) { fs.writeFileSync(OUT, JSON.stringify(report, null, 1)); console.log('wrote', OUT); }
}
