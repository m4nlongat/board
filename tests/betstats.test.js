// The numbers behind the Bets page: what a set of tickets did, the profit line, the filters and the breakdowns,
// and what a tracked bet's row is drawn with.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as st from '../lib/betstats.js';
import { createTracked } from '../lib/tracked.js';

const DAY = 864e5, T0 = Date.UTC(2026, 11, 1, 18);
let n = 0;
// A settled single at -110 on a fair coin, won for 90.91, unless told otherwise. `day` moves its game.
function bet(o = {}) {
  const { leg, legs, day = 0, ...rest } = o, start = new Date(T0 + day * DAY).toISOString(); n++;
  return { id: `b${n}`, sport: 'nfl', created: T0 + day * DAY - 36e5, status: 'won', settled: T0 + day * DAY + 4 * 36e5, stake: 100, odds: -110, net: 90.91, book: 'dk', legs: legs || [{ gid: `g${n}`, mkt: 's', side: 'home', line: -3.5, odds: -110, matchup: `A${n} @ B${n}`, start, state: 'won', p: 0.5, ...leg }], ...rest };
}
const two = () => [{ gid: 'a', mkt: 'ml', side: 'home', odds: -110, matchup: 'A @ B', start: new Date(T0).toISOString(), p: 0.5 }, { gid: 'c', mkt: 't', side: 'over', line: 44.5, odds: -110, matchup: 'C @ D', start: new Date(T0).toISOString(), p: 0.5 }];
const lost = { status: 'lost', net: -100 }, push = { status: 'push', net: 0 }, open = { status: 'open', net: 0, settled: null };

test('profit, return and record count what settled: a push risks nothing and an open bet is only at risk', () => {
  const s = st.summary([bet(), bet(lost), bet(push), bet({ status: 'void', net: 0 }), bet({ ...open, stake: 50, odds: 150 })]);
  assert.deepEqual([s.n, s.won, s.lost, s.push, s.open], [5, 1, 1, 2, 1]);
  assert.deepEqual([s.net, s.risk, s.atRisk, s.toWin], [-9.09, 200, 50, 75]);
  assert.ok(Math.abs(s.roi + 4.545) < 1e-9); assert.equal(s.rate, 50); assert.equal(st.record(s), '1-1-2');
  const none = st.summary([bet(open)]); assert.equal(none.roi, null); assert.equal(none.rate, null); assert.equal(st.record(none), '0-0');
  assert.equal(st.toWin({ stake: 50, odds: -200 }), 25);
});

test('the profit line starts at zero and runs in the order the games were played', () => {
  const pts = st.series([bet({ day: 2, ...lost }), bet({ day: 0 }), bet({ day: 1, ...push }), bet({ day: 3, ...open })]);
  assert.deepEqual(pts.map((p) => p.v), [0, 90.91, 90.91, -9.09]);
  assert.equal(pts[0].b, null); assert.equal(pts[0].t, pts[1].t);
  assert.deepEqual([pts[3].won, pts[3].lost, pts[3].push, pts[3].risk], [1, 1, 1, 200]);
  assert.equal(pts[1].roi.toFixed(2), '90.91'); assert.equal(pts[0].roi, null);
  assert.deepEqual(st.series([bet(open)]), []);
});

test('a period keeps the bets whose game fell inside it', () => {
  const now = T0 + 10 * DAY, bets = [bet({ day: 9 }), bet({ day: 2 }), bet({ day: 8 })];
  assert.equal(st.since('7', now), now - 7 * DAY); assert.equal(st.since('30', now), now - 30 * DAY); assert.equal(st.since('all', now), 0);
  assert.equal(st.filter(bets, { from: st.since('7', now) }).length, 2); assert.equal(st.filter(bets, { from: 0 }).length, 3);
  const m = new Date(st.since('month', now)), y = new Date(st.since('year', now));
  assert.deepEqual([m.getDate(), m.getHours(), m.getMonth()], [1, 0, new Date(now).getMonth()]); assert.deepEqual([y.getMonth(), y.getDate(), y.getFullYear()], [0, 1, new Date(now).getFullYear()]);
  assert.equal(st.periodName('7', now), 'Last 7 days'); assert.equal(st.periodName('year', now), String(new Date(now).getFullYear())); assert.equal(st.periodName('all', now), 'All time');
  // a ticket with no game time counts from when it settled, then from when it was tracked
  assert.equal(st.at({ legs: [{}], settled: 5, created: 1 }), 5); assert.equal(st.at({ legs: [{}], settled: null, created: 1 }), 1);
});

test('the filters narrow by league, book, bet type and result, and an empty list lets everything through', () => {
  const bets = [bet(), bet({ sport: 'nhl', book: 'fd' }), bet({ ...lost, book: 'fd', legs: two() })];
  assert.deepEqual(st.filter(bets, { league: ['nhl'] }).map((b) => b.sport), ['nhl']);
  assert.equal(st.filter(bets, { book: ['fd'], result: ['lost'] }).length, 1);
  assert.equal(st.filter(bets, { type: ['parlay'] }).length, 1); assert.equal(st.filter(bets, { type: ['s'] }).length, 2);
  assert.equal(st.filter(bets, { league: [], book: [] }).length, 3); assert.equal(st.filter(bets).length, 3);
  assert.equal(st.active({ league: ['nhl'], book: [], beat: true }), 2); assert.equal(st.active(), 0);
});

test('a ticket is filed by what it is: a parlay, a price band, a result, a grade, a book or none', () => {
  assert.deepEqual(st.keyOf(bet({ legs: two() }), 'type'), ['parlay', 'Parlay']);
  assert.deepEqual(st.keyOf(bet({ leg: { mkt: 'ml' } }), 'type'), ['ml', 'Moneyline']);
  assert.deepEqual([-150, -149, 149, 150].map((odds) => st.keyOf(bet({ odds }), 'band')[0]), ['fav', 'near', 'near', 'dog']);
  assert.equal(st.keyOf(bet({ status: 'void' }), 'result')[0], 'push'); assert.deepEqual(st.keyOf(bet(open), 'result'), ['open', 'Open']);
  assert.deepEqual(st.keyOf(bet({ book: '' }), 'book'), ['', 'No book']); assert.deepEqual(st.keyOf(bet(), 'book', () => 'DraftKings'), ['dk', 'DraftKings']);
  assert.deepEqual(st.keyOf(bet({ leg: { p: 0.55 } }), 'grade'), ['A+', 'Grade A+']); assert.equal(st.keyOf(bet({ leg: { p: undefined } }), 'grade')[0], 'none');
  assert.deepEqual(st.keyOf(bet({ sport: 'ncaaf' }), 'league'), ['ncaaf', 'NCAAF']);
});

test('breakdowns rank leagues by profit with unsettled ones last, and keep grades and prices in their own order', () => {
  const bets = [bet({ sport: 'nhl', ...lost }), bet(), bet({ sport: 'mlb', ...open })];
  const rows = st.breakdown(bets, 'league'); assert.deepEqual(rows.map((r) => r.key), ['nfl', 'nhl', 'mlb']);
  assert.deepEqual([rows[0].label, rows[0].net, st.record(rows[0]), rows[0].roi.toFixed(2)], ['NFL', 90.91, '1-0', '90.91']); assert.equal(rows[2].roi, null);
  // the F made money and the A+ lost: the order is still A+ down to F, then the ungraded
  const graded = [bet({ leg: { p: 0.45 } }), bet({ leg: { p: 0.55 }, ...lost }), bet({ leg: { p: undefined } }), bet()];
  assert.deepEqual(st.breakdown(graded, 'grade').map((r) => r.key), ['A+', 'C', 'F', 'none']);
  assert.deepEqual(st.breakdown([bet({ odds: 200 }), bet({ odds: -200 }), bet({ odds: 100 })], 'band').map((r) => r.key), ['fav', 'near', 'dog']);
  assert.deepEqual(st.breakdown([bet(lost), bet(), bet(open)], 'result').map((r) => r.key), ['open', 'won', 'lost']);
  // a filter's choices run by how many bets each holds
  assert.deepEqual(st.options([...bets, bet({ sport: 'nhl' })], 'league').map((r) => [r.key, r.n])[0], ['nhl', 2]);
});

test('beating the fair price counts graded bets only', () => {
  const b = st.beat([bet({ leg: { p: 0.55 } }), bet(), bet({ leg: { p: undefined } })]); assert.deepEqual([b.n, b.k, b.pct], [2, 1, 50]);
  assert.equal(st.beat([bet({ leg: { p: undefined } })]), null);
  assert.equal(st.filter([bet({ leg: { p: 0.55 } }), bet(), bet({ leg: { p: undefined } })], { beat: true }).length, 1);
});

test('a run is the latest results that match: a push neither extends nor ends it', () => {
  assert.deepEqual(st.streak([bet({ day: 0, ...lost }), bet({ day: 1 }), bet({ day: 2, ...push }), bet({ day: 3 }), bet({ day: 4, ...open })]), { status: 'won', n: 2 });
  assert.deepEqual(st.streak([bet({ day: 0 }), bet({ day: 1, ...lost })]), { status: 'lost', n: 1 });
  assert.equal(st.streak([bet(open), bet(push)]), null);
});

test('a day holds its bets, its profit and how many are still open', () => {
  const key = (t) => new Date(t).toISOString().slice(0, 10), by = st.days([bet(), bet(lost), bet(open), bet({ day: 1 })], key);
  assert.deepEqual(by.get('2026-12-01'), { n: 3, net: -9.09, open: 1 }); assert.deepEqual(by.get('2026-12-02'), { n: 1, net: 90.91, open: 0 }); assert.equal(by.size, 2);
});

const store = (all, onSave = () => {}) => ({ get: (k, d) => (k === 'bets' ? all : d), save: onSave });
test('a tracked bet keeps both teams\' marks from the boards, and never a link from anywhere else', () => {
  const start = new Date(T0).toISOString(), leg = (o = {}) => ({ gid: 'g1', mkt: 'ml', side: 'home', odds: -110, matchup: 'Away @ Home', start, state: 'open', ...o });
  const all = { nfl: [{ id: 'x1', dev: 'd1', created: T0, status: 'open', stake: 10, odds: -110, legs: [leg(), leg({ gid: 'g2' }), leg({ gid: 'g3', start: new Date(T0 - 5 * DAY).toISOString() }), leg({ gid: 'g4', ha: 'OLD', aa: 'OLD' })] }] };
  const marks = (sport, l) => (l.gid === 'g1' ? { ha: 'CIN', aa: 'BAL', hl: 'https://a.espncdn.com/i/teamlogos/nfl/500/cin.png', al: 'https://elsewhere.example/x.png' } : l.gid === 'g2' ? null : { ha: 'NEW', aa: 'NEW' });
  let saves = 0; const t = createTracked({ store: store(all, () => { saves++; }), form: {}, ui: {}, root: '.', marks, now: () => T0 });
  const [b] = t.mine('d1'), [a, unknown, old, kept] = b.legs;
  assert.equal(b.sport, 'nfl'); assert.equal(b.dev, undefined);
  assert.deepEqual([a.ha, a.aa, a.hl, a.al], ['CIN', 'BAL', 'https://a.espncdn.com/i/teamlogos/nfl/500/cin.png', undefined]);
  assert.equal(unknown.ha, undefined);            // the boards do not have this game
  assert.equal(old.ha, undefined);                // long finished: its game has left the boards
  assert.equal(kept.ha, 'OLD');                   // already marked: left alone
  assert.equal(saves, 1); t.mine('d1'); assert.equal(saves, 1);
  assert.equal(t.mine('someone-else').length, 0);
});

test('a player bet gets his picture from the roster once, and only an ESPN one', async () => {
  const start = new Date(T0).toISOString(), prop = (name) => ({ gid: 'g1', mkt: 'prop', side: 'over', line: 1.5, odds: -110, matchup: 'Away @ Home', start, state: 'open', name, stat: 'x' });
  const all = { nfl: [{ id: 'x1', dev: 'd1', created: T0, status: 'open', stake: 10, odds: -110, legs: [prop('Good'), prop('Bad')] }] };
  let asks = 0; const form = { face: async (sport, q) => { asks++; return q.name === 'Good' ? { team: 'home', img: 'https://a.espncdn.com/combiner/i?img=/i/headshots/nfl/players/full/1.png&w=144&h=105' } : { team: 'sideways', img: 'https://elsewhere.example/a.png' }; } };
  const t = createTracked({ store: store(all), form, ui: {}, root: '.', now: () => T0 });
  assert.equal(await t.faces(), true); const [good, bad] = all.nfl[0].legs;
  assert.equal(good.team, 'home'); assert.match(good.img, /headshots\/nfl/); assert.equal(bad.img, undefined); assert.equal(bad.team, undefined);
  assert.equal(await t.faces(), false); assert.equal(asks, 2);
});
