// The live record: notes the last pregame number, freezes it at the start, grades it at the end.
// The games here are made up; they never reach the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPosted, grade, reading } from '../lib/posted.js';

const fakeStore = () => { const docs = {}; let saves = 0; return { get: (k, init) => (docs[k] ||= init), save: () => { saves++; }, saves: () => saves }; };
const START = Date.parse('2026-12-01T00:00:00Z');

test('football: the last pregame number is frozen at kickoff and graded against the market number', () => {
  const g = { id: 'g1', start: new Date(START).toISOString(), state: 'pre', home: 'Home', away: 'Away', model: { status: 'OK', model: 'v', fairMargin: 6, fairTotal: 47, total: { tier: 'PASS' } }, mkt: { s: -3, t: 44.5 }, final: null };
  let t = START - 3600e3; const store = fakeStore();
  const P = createPosted({ engines: { nfl: { scan: () => [g] } }, store, now: () => t, timer: false });
  P.tick(); g.model.fairMargin = 5; t += 60e3; P.tick();
  g.model.fairMargin = 20; t = START + 1000; P.tick();                    // past kickoff, feed still says pre: ignored
  g.state = 'in'; g.model.fairMargin = 30; t += 60e3; P.tick();           // live: ignored
  assert.equal(P.report('nfl').settled, 0); assert.equal(P.report('nfl').waiting, 1);
  g.state = 'post'; g.final = { home: 27, away: 20 }; t += 3 * 3600e3; P.tick();
  const R = P.report('nfl'), sp = R.lines.find((l) => l.key === 'spread'), tt = R.lines.find((l) => l.key === 'total');
  assert.equal(R.settled, 1); assert.equal(R.since, START - 3600e3);
  assert.equal(sp.value, '1-0'); assert.match(sp.note, /Average miss 2\.00 points for my model, 4\.00 for the market/);   // 5 vs 3, result 7
  assert.equal(tt.value, '1-0'); assert.match(tt.note, /0\.00 points for my model, 2\.50 for the market/);
});

test('football: pushes and equal numbers are not counted as wins or losses', () => {
  const rec = (m, ms, hs, as) => ({ sport: 'nfl', settledAt: 1, at: 1, m, ms, hs, as });
  const sp = grade('nfl', [rec(5, 3, 23, 20), rec(3, 3, 30, 20), rec(1, 3, 24, 20)]).lines.find((l) => l.key === 'spread');
  assert.equal(sp.value, '0-1-1');   // a push, a game where I had no side, and a loss (home won by 4, I had the away side of 3)
});

test('hockey: winner, market price and total goals come from the frozen note', () => {
  const g = { id: 9, start: new Date(START).toISOString(), state: 'pre', home: 'A', away: 'B', vas: { model: 'm', pHome: 0.6, market: { prob: 0.55 }, goals: { total: 6.1 } }, final: null };
  let t = START - 60e3; const P = createPosted({ engines: { nhl: { scan: () => [g] } }, store: fakeStore(), now: () => t, timer: false });
  P.tick(); g.state = 'post'; g.final = { home: 3, away: 2 }; t = START + 3 * 3600e3; P.tick();
  const R = P.report('nhl');
  assert.equal(R.lines.find((l) => l.key === 'winner').value, '1 of 1');
  assert.match(R.lines.find((l) => l.key === 'total').value, /off by 1\.10/);
});

test('hockey: a game that left the board is settled from the history rows', () => {
  const g = { id: 77, start: new Date(START).toISOString(), state: 'pre', home: 'A', away: 'B', vas: { pHome: 0.4, market: null, goals: null }, final: null };
  let t = START - 60e3, games = [g]; const rows = [{ gid: 77, final: true, tot: 5, y: 0 }];
  const P = createPosted({ engines: { nhl: { scan: () => games, history: () => ({ rows }) } }, store: fakeStore(), now: () => t, timer: false });
  P.tick(); games = []; t = START + 6 * 3600e3; P.tick();
  assert.equal(P.report('nhl').lines.find((l) => l.key === 'winner').value, '1 of 1');
});

test('no model number, no note; an empty ledger reports zero', () => {
  assert.equal(reading('nfl', { model: { status: 'LOADING' } }), null);
  assert.equal(reading('nhl', { vas: { pHome: null } }), null);
  assert.equal(reading('mlb', { model: { status: 'OK', margin: 1 } }), null);
  assert.deepEqual(grade('nhl', []), { since: null, recorded: 0, settled: 0, waiting: 0, lines: [] });
});
