// Quick pick: the text of a slip (typed, pasted, or read off a picture) against the games on the boards, and the grade
// each price gets. The boards here are a hand-built fixture; no bet is invented on the site itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readSlip, clean } from '../lib/slipread.js';
import { grade, gradeOf, evOf, ticketChance, ticketGrade, average } from '../lib/grade.js';
import { overShare } from '../lib/propmath.js';

const K = JSON.parse(fs.readFileSync(new URL('../lib/propcurves.json', import.meta.url), 'utf8'));
const NOW = Date.parse('2027-01-01T00:00:00Z');
const two = (mkt, a, b, la, lb = mkt === 's' ? -la : la) => (mkt === 't' ? { over: { odds: a, line: la }, under: { odds: b, line: lb } } : mkt === 's' ? { home: { odds: a, line: la }, away: { odds: b, line: lb } } : { home: { odds: a }, away: { odds: b } });
const game = (o) => ({ state: 'pre', live: false, start: '2027-01-01T01:15Z', ...o });
const BOARDS = {
  nfl: [
    game({ id: '101', home: 'Cincinnati Bengals', away: 'Baltimore Ravens', homeAbbr: 'CIN', awayAbbr: 'BAL', homeLoc: 'Cincinnati', awayLoc: 'Baltimore', markets: {
      s: { line: -10.5, fairFrom: 'circa', fair: { home: 100, away: 100 }, quotes: { circa: two('s', -110, -110, -10.5), dk: two('s', -112, -108, -10.5), fd: two('s', 100, -122, -11.5), mgm: two('s', 104, -124, -11.5) } },
      t: { line: 51.5, fairFrom: 'median of 3', fair: { over: -102, under: 102 }, quotes: { circa: two('t', -110, -110, 51.5), dk: two('t', -112, -108, 51.5), fd: two('t', 100, -120, 52.5), mgm: two('t', -102, -118, 52.5) } },
      ml: { fairFrom: 'pin', fair: { home: -520, away: 420 }, quotes: { pin: two('ml', -560, 440), dk: two('ml', -600, 425) } } } }),
    game({ id: '102', start: '2027-01-03T21:25Z', home: 'Los Angeles Chargers', away: 'Kansas City Chiefs', homeAbbr: 'LAC', awayAbbr: 'KC', homeLoc: 'Los Angeles', awayLoc: 'Kansas City', markets: {
      s: { line: 7, fairFrom: 'pin', fair: { home: 116, away: -116 }, quotes: { pin: two('s', 109, -121, 7), dk: two('s', -105, -115, 7) } },
      t: { line: 44.5, fairFrom: 'pin', fair: { over: 100, under: 100 }, quotes: { pin: two('t', -108, -108, 44.5) } },
      ml: { fairFrom: 'pin', fair: { home: 346, away: -346 }, quotes: { pin: two('ml', 310, -345), mgm: two('ml', 280, -375) } } } }),
    game({ id: '103', home: 'TBD', away: 'TBD', markets: {} }),
  ],
  nhl: [game({ id: '201', state: 'in', live: true, start: '2026-12-31T23:00Z', home: 'Colorado Avalanche', away: 'St. Louis Blues', homeAbbr: 'COL', awayAbbr: 'STL', homeLoc: 'Colorado', awayLoc: 'St. Louis', markets: { ml: { fairFrom: 'pin', fair: { home: -150, away: 150 }, quotes: { pin: two('ml', -160, 145) } } } })],
};
const ROWS = [
  { stat: 'passing_yards', who: 'JOE_BURROW', mu: 282, n: 9, sides: 2, line: 280.5, books: [['dk', 280.5, -113, -113, 282, -0.03, -0.05, false, 0, 0.05], ['fd', 280.5, -110, -114, 282, -0.02, -0.06, false, 0, 0.05]] },
  { stat: 'touchdowns', who: 'CHASE_BROWN', mu: 0.62, n: 8, sides: 2, line: 0.5, books: [['dk', 0.5, -105, -125, 0.62, -0.04, -0.05, false, 0, 0.05]] },
];
const ctx = (o = {}) => ({
  now: NOW, boards: BOARDS, names: { dk: 'DraftKings', fd: 'FanDuel', mgm: 'BetMGM', pin: 'Pinnacle', circa: 'Circa' }, books: ['pin', 'circa', 'dk', 'fd', 'mgm'], warming: false,
  props: { nfl: [{ id: 'P1', start: '2027-01-01T01:15Z', home: { name: 'Cincinnati Bengals', abbr: 'CIN' }, away: { name: 'Baltimore Ravens', abbr: 'BAL' }, players: { JOE_BURROW: { name: 'Joe Burrow' }, CHASE_BROWN: { name: 'Chase Brown' }, JORDAN_JAMES: { name: 'Jordan James' } } }] },
  rows: (sport, gid) => (sport === 'nfl' && gid === 'P1' ? ROWS : []), curve: (sport, stat) => K[sport === 'nhl' ? 'NHL' : 'NFL']?.stats?.[stat]?.curve || null, ladder: () => null, ...o,
});
const read = (text, o) => readSlip(text, ctx(o)), near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const pick = (r, mkt, side) => r.bets.find((b) => b.mkt === mkt && (!side || b.side === side));

test('a slip read off a picture: three singles, the stake and the book', () => {
  const r = read('Bet Slip                 DRAFTKINGS\nSINGLES (3)\nBaltimore Ravens +10.5              -110\nSpread\nBAL Ravens @ CIN Bengals - Thu 8:15PM ET\nWager                 To Win\n$25.00            $22.73\nJoe Burrow Over 280.5               -115\nPassing Yards\nBAL Ravens @ CIN Bengals - Thu 8:15PM ET\nKansas City Chiefs                  -340\nMoneyline\nKC Chiefs @ LA Chargers - Sun 4:25PM ET\nPlace Bets $75.00');
  assert.equal(r.bets.length, 3); assert.equal(r.unread.length, 0); assert.equal(r.stake, 25); assert.equal(r.book, 'dk'); assert.equal(r.parlay, null);
  const s = pick(r, 's'); assert.deepEqual([s.sport, s.gid, s.side, s.line, s.odds, s.oddsRead], ['nfl', '101', 'away', 10.5, -110, true]); assert.equal(s.p, 0.5); assert.equal(s.grade.letter, 'C'); near(s.grade.ev, -4.55, 0.01);
  assert.equal(s.matchup, 'Baltimore Ravens @ Cincinnati Bengals'); assert.deepEqual(s.best, { book: 'dk', odds: -108, bookName: 'DraftKings' });
  const p = pick(r, 'prop'); assert.deepEqual([p.gid, p.who, p.stat, p.side, p.line, p.odds], ['P1', 'JOE_BURROW', 'passing_yards', 'over', 280.5, -115]);
  near(p.p, overShare(K.NFL.stats.passing_yards.curve, 282, 280.5), 1e-4); assert.equal(p.grade.letter, gradeOf(evOf(p.p, -115)).letter);
  const m = pick(r, 'ml'); assert.deepEqual([m.gid, m.side, m.line, m.odds], ['102', 'away', null, -340]); near(m.p, 1 / (1 + 100 / 346)); assert.equal(m.grade.letter, 'B');
});
test('typed on one line, split at commas and semicolons', () => {
  const r = read('Ravens +10.5 -110, Burrow over 280.5 passing yards -115; Chiefs ML -340');
  assert.deepEqual(r.bets.map((b) => [b.mkt, b.side, b.line, b.odds]), [['s', 'away', 10.5, -110], ['prop', 'over', 280.5, -115], ['ml', 'away', null, -340]]);
});
test('a parlay keeps the one price printed on the ticket, and is graded on its legs', () => {
  const r = read('FANDUEL SPORTSBOOK\n3 Leg Parlay          +612\nCincinnati Bengals -10.5\nSPREAD\nBaltimore Ravens @ Cincinnati Bengals\nLos Angeles Chargers +7\nSPREAD\nKansas City Chiefs @ Los Angeles Chargers\nTOTAL WAGER $20.00        TO WIN $122.40');
  assert.equal(r.bets.length, 2); assert.ok(r.bets.every((b) => b.oddsRead === false)); assert.equal(r.stake, 20); assert.equal(r.book, 'fd');
  assert.equal(r.parlay.odds, 612); near(r.parlay.p, 0.5 * (1 / 2.16)); assert.equal(r.parlay.grade.letter, grade(r.parlay.p, 612).letter); assert.equal(r.parlay.sameSport, true);
});
test('what a picture reader gets wrong is repaired before the numbers are read', () => {
  assert.match(clean('Ravens +1O.5 -1l0'), /\+10\.5 -110/); assert.match(clean('0ver 51\u00bd'), /over 51\.5/i);
  const r = read('BAL @ CIN\n0ver 51.5 -115'); const t = pick(r, 't'); assert.deepEqual([t.gid, t.side, t.line, t.odds], ['101', 'over', 51.5, -115]); near(t.p, 1 / (1 + 100 / 102));
});
test('a total at a number the market is not on is graded from the books that price that number', () => {
  const t = pick(read('Ravens @ Bengals\nUnder 52.5 -120'), 't'); assert.equal(t.line, 52.5); assert.ok(t.p > 0.5 && t.p < 0.56, String(t.p)); assert.match(t.from, /2 books at this number/);
  const lone = pick(read('Chiefs @ Chargers\nOver 45.5 -110'), 't'); assert.equal(lone.p, null); assert.equal(lone.grade, null);
});
test('a football spread at another number uses the margin history when it has one', () => {
  const lad = (sport, gid) => (gid === '101' ? { grid: [{ team: 'away', line: 13.5, market: { w: 60, p: 2, l: 38 } }] } : null);
  const s = pick(read('Ravens +13.5 -130', { ladder: lad }), 's'); near(s.p, 60 / 98); assert.equal(s.grade.letter, grade(60 / 98, -130).letter);
  const none = pick(read('Ravens +13.5 -130'), 's'); assert.equal(none.p, null); assert.equal(none.grade, null);
});
test('what is not on the boards is said, not guessed', () => {
  const tt = read('Bengals Over 27.5 -110'); assert.equal(tt.bets.length, 0); assert.match(tt.unread[0].why, /team/i);
  const far = read('LeBron James Over 25.5 Points -110'); assert.equal(far.bets.length, 0);
  assert.equal(read('Thanks for betting with us. Good luck!').bets.length, 0);
  assert.equal(read('TBD -3.5 -110').bets.length, 0);
});
test('a surname alone names a player only at the start of a line', () => {
  assert.equal(pick(read('Burrow over 280.5 passing yards -115'), 'prop').who, 'JOE_BURROW');
  assert.equal(read('Lamar James over 280.5 passing yards -115').bets.length, 0);
});
test('a scorer bet is over one half', () => {
  const p = pick(read('Chase Brown\nANY TIME TOUCHDOWN SCORER\n-105'), 'prop'); assert.deepEqual([p.who, p.stat, p.side, p.line, p.odds], ['CHASE_BROWN', 'touchdowns', 'over', 0.5, -105]);
});
test('a game in play gets no grade', () => {
  const m = pick(read('Colorado Avalanche ML -150'), 'ml'); assert.equal(m.sport, 'nhl'); assert.equal(m.live, true); assert.equal(m.p, null); assert.equal(m.grade, null); assert.match(m.note, /In play/);
});
test('the letters: the price taken against the fair chance', () => {
  assert.deepEqual([110, 104, -104, -110, -115, -125].map((o) => grade(0.5, o).letter), ['A+', 'A', 'B', 'C', 'D', 'F']);
  assert.equal(grade(null, -110), null); assert.equal(grade(0.5, 50), null); assert.equal(grade(1.2, -110), null); assert.equal(gradeOf(NaN), null);
});
test('a ticket is graded on its legs multiplied, unless two share a game', () => {
  const a = { p: 0.5, matchup: 'A @ B', gid: '1' }, b = { p: 0.4, matchup: 'C @ D', gid: '2' };
  near(ticketChance([a, b]), 0.2); assert.equal(ticketChance([a, { ...b, matchup: 'A @ B' }]), null); assert.equal(ticketChance([a, { matchup: 'C @ D' }]), null);
  assert.equal(ticketGrade({ odds: 450, legs: [a, b] }).letter, 'A+'); assert.equal(ticketGrade({ odds: -110, legs: [a] }).letter, 'C'); assert.equal(ticketGrade({ odds: -110, legs: [{ gid: '1' }] }), null);
  const avg = average([{ stake: 100, odds: 110, legs: [a] }, { stake: 300, odds: -110, legs: [a] }, { stake: 50, odds: -110, legs: [{ gid: '9' }] }]);
  assert.equal(avg.n, 2); near(avg.ev, (100 * 5 + 300 * (0.5 * (1 + 100 / 110) - 1) * 100) / 400, 0.01); assert.equal(avg.letter, 'B');
});
