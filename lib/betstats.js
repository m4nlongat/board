// The numbers behind the Bets page, shared by the page and the tests: which tickets are in view, what they won, the
// profit line, and how it all breaks down. Nothing here invents a figure: a ticket counts for what was staked and
// how it settled, and an open ticket only for what is at risk.
import { ticketGrade, decimal, GRADES } from './grade.js';

export const LEAGUE = { nfl: 'NFL', ncaaf: 'NCAAF', nhl: 'NHL', mlb: 'MLB' };
export const MARKET = { ml: 'Moneyline', s: 'Spread', t: 'Total', rl: 'Run line', f5: 'First five', tt: 'Team total', h1s: '1st half spread', h1t: '1st half total', prop: 'Player' };
export const BANDS = [['fav', 'Favorites, \u2212150 or shorter'], ['near', 'Near even, \u2212149 to +149'], ['dog', 'Underdogs, +150 or longer']];
export const RESULTS = [['open', 'Open'], ['won', 'Won'], ['lost', 'Lost'], ['push', 'Push or void']];
export const DIMS = { league: 'League', book: 'Book', type: 'Bet type', result: 'Result', grade: 'Price grade', band: 'Price' };
const cents = (n) => Math.round(n * 100) / 100;

export const done = (b) => b.status !== 'open';
// When a ticket counts: its last game's start, else when it settled, else when it was tracked.
export const at = (b) => { const t = Math.max(0, ...b.legs.map((l) => Date.parse(l.start || '') || 0)); return t || b.settled || b.created; };
export const toWin = (b) => cents(b.stake * (decimal(Number(b.odds) || -110) - 1));
const result = (b) => (b.status === 'void' ? 'push' : b.status);

// Which group a ticket falls in, for one way of slicing: [key, label].
export function keyOf(b, dim, bookName = (k) => k) {
  if (dim === 'league') return [b.sport, LEAGUE[b.sport] || String(b.sport || '').toUpperCase()];
  if (dim === 'book') return b.book ? [b.book, bookName(b.book)] : ['', 'No book'];
  if (dim === 'type') { const k = b.legs.length > 1 ? 'parlay' : b.legs[0].mkt; return [k, k === 'parlay' ? 'Parlay' : MARKET[k] || k]; }
  if (dim === 'result') { const k = result(b); return [k, RESULTS.find((r) => r[0] === k)?.[1] || k]; }
  if (dim === 'grade') { const g = ticketGrade(b); return g ? [g.letter, `Grade ${g.letter}`] : ['none', 'No grade']; }
  if (dim === 'band') { const o = Number(b.odds), k = o <= -150 ? 'fav' : o >= 150 ? 'dog' : 'near'; return [k, BANDS.find((x) => x[0] === k)[1]]; }
  return ['', ''];
}

// The start of a period in local time, as a timestamp: '7' and '30' are days back from now, 'month' and 'year' the
// calendar ones, anything else is all time.
export function since(period, now = Date.now()) {
  const d = new Date(now);
  if (period === '7' || period === '30') return now - Number(period) * 864e5;
  if (period === 'month') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  if (period === 'year') return new Date(d.getFullYear(), 0, 1).getTime();
  return 0;
}
export function periodName(period, now = Date.now()) {
  const d = new Date(now);
  return period === '7' ? 'Last 7 days' : period === '30' ? 'Last 30 days' : period === 'month' ? d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : period === 'year' ? String(d.getFullYear()) : 'All time';
}

// f: { from, league: [], book: [], type: [], result: [], grade: [], band: [], beat: bool }. An empty list lets everything through.
export function filter(bets, f = {}) {
  const dims = Object.keys(DIMS).filter((k) => f[k]?.length);
  return bets.filter((b) => {
    if (f.from && at(b) < f.from) return false;
    for (const k of dims) if (!f[k].includes(keyOf(b, k)[0])) return false;
    if (f.beat) { const g = ticketGrade(b); if (!g || !(g.ev > 0)) return false; }
    return true;
  });
}
export const active = (f = {}) => Object.keys(DIMS).filter((k) => f[k]?.length).length + (f.beat ? 1 : 0);

// What a set of tickets did. Return is profit over what was risked on bets that won or lost; a push risked nothing.
export function summary(bets) {
  const o = { n: bets.length, won: 0, lost: 0, push: 0, open: 0, net: 0, risk: 0, atRisk: 0, toWin: 0 };
  for (const b of bets) {
    if (!done(b)) { o.open++; o.atRisk += Number(b.stake) || 0; o.toWin += toWin(b); continue; }
    const r = result(b); o[r]++; o.net += Number(b.net) || 0; if (r !== 'push') o.risk += Number(b.stake) || 0;
  }
  for (const k of ['net', 'risk', 'atRisk', 'toWin']) o[k] = cents(o[k]);
  o.roi = o.risk ? o.net / o.risk * 100 : null; o.rate = o.won + o.lost ? o.won / (o.won + o.lost) * 100 : null;
  return o;
}
export const record = (s) => `${s.won}-${s.lost}${s.push ? `-${s.push}` : ''}`;

// The profit line: one point per settled ticket in the order they counted, each with the running totals up to it.
export function series(bets) {
  const set = bets.filter(done).sort((a, b) => at(a) - at(b) || a.created - b.created), run = { won: 0, lost: 0, push: 0, net: 0, risk: 0 };
  const pts = set.length ? [{ t: at(set[0]), v: 0, won: 0, lost: 0, push: 0, risk: 0, roi: null, b: null }] : [];
  for (const b of set) { const r = result(b); run[r]++; run.net += Number(b.net) || 0; if (r !== 'push') run.risk += Number(b.stake) || 0; pts.push({ t: at(b), v: cents(run.net), won: run.won, lost: run.lost, push: run.push, risk: cents(run.risk), roi: run.risk ? run.net / run.risk * 100 : null, b }); }
  return pts;
}

// One row per group. League, book and bet type run best profit first, groups with nothing settled last; a price grade,
// a price band and a result have an order of their own (A+ down to F), which is the one a reader looks for.
const ORDER = { grade: [...GRADES.map((g) => g[0]), 'none'], band: BANDS.map((b) => b[0]), result: RESULTS.map((r) => r[0]) };
export function breakdown(bets, dim, bookName) {
  const by = new Map(), fixed = ORDER[dim];
  for (const b of bets) { const [k, label] = keyOf(b, dim, bookName); if (!by.has(k)) by.set(k, { key: k, label, bets: [] }); by.get(k).bets.push(b); }
  const rows = [...by.values()].map((g) => ({ key: g.key, label: g.label, ...summary(g.bets) }));
  return fixed ? rows.sort((a, b) => fixed.indexOf(a.key) - fixed.indexOf(b.key)) : rows.sort((a, b) => (b.n - b.open > 0) - (a.n - a.open > 0) || b.net - a.net || b.n - a.n || String(a.label).localeCompare(String(b.label)));
}
// The choices a filter can offer: every group present, with how many tickets it holds.
export const options = (bets, dim, bookName) => [...breakdown(bets, dim, bookName)].sort((a, b) => b.n - a.n || String(a.label).localeCompare(String(b.label)));

// How many graded tickets were taken at a price above the fair one.
export function beat(bets) {
  let n = 0, k = 0; for (const b of bets) { const g = ticketGrade(b); if (!g) continue; n++; if (g.ev > 0) k++; }
  return n ? { n, k, pct: k / n * 100 } : null;
}
// The run the log is on: the latest settled tickets that all won, or all lost. A push neither extends nor ends it.
export function streak(bets) {
  const set = bets.filter((b) => b.status === 'won' || b.status === 'lost').sort((a, b) => at(b) - at(a) || b.created - a.created); if (!set.length) return null;
  let n = 0; for (const b of set) { if (b.status !== set[0].status) break; n++; }
  return { status: set[0].status, n };
}
// Each local day's tickets: how many, how many still open, and the day's profit.
export function days(bets, dayKey) {
  const by = new Map(); for (const b of bets) { const k = dayKey(at(b)), o = by.get(k) || { n: 0, net: 0, open: 0 }; o.n++; if (done(b)) o.net = cents(o.net + (Number(b.net) || 0)); else o.open++; by.set(k, o); }
  return by;
}
