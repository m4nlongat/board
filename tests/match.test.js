import test from 'node:test';
import assert from 'node:assert/strict';
import { findGame, teamScore, flipLine } from '../lib/match.js';

const cfb = [
  { home: 'Florida State Seminoles', away: 'Miami Hurricanes', start: '2026-12-27T20:00Z' },
  { home: 'Iowa State Cyclones', away: 'Kansas State Wildcats', start: '2026-12-27T17:00Z' },
  { home: 'Arizona Wildcats', away: 'Kentucky Wildcats', start: '2026-12-28T17:00Z' },
];

test('State schools never borrow each other\'s lines', () => {
  assert.equal(teamScore('Iowa State', 'Florida State Seminoles'), 0);
  const m = findGame(cfb, { home: 'Iowa State', away: 'Kansas State', sport: 'ncaaf' });
  assert.equal(m.game, cfb[1]);
  assert.equal(findGame(cfb, { home: 'Ohio State Buckeyes', away: 'Miami Hurricanes', sport: 'ncaaf' }), null);
});

test('college nicknames alone are not enough', () => {
  assert.equal(findGame(cfb, { home: 'Wildcats', away: 'Wildcats', sport: 'ncaaf' }), null);
  assert.equal(findGame(cfb, { home: 'Arizona', away: 'Kentucky', sport: 'ncaaf' }).game, cfb[2]);
});

test('abbreviated city and St. forms match', () => {
  const nfl = [{ home: 'Los Angeles Chargers', away: 'Kansas City Chiefs' }];
  assert.equal(findGame(nfl, { home: 'LA Chargers', away: 'KC Chiefs', sport: 'nfl' }).game, nfl[0]);
  assert.equal(teamScore('Iowa St.', 'Iowa State Cyclones'), 2);
  assert.equal(teamScore('St. Louis Blues', 'Saint Louis Blues'), 3);
});

test('home and away listed the other way round are matched and flipped', () => {
  const m = findGame(cfb, { home: 'Miami Hurricanes', away: 'Florida State Seminoles', sport: 'ncaaf' });
  assert.equal(m.swapped, true);
  assert.deepEqual(flipLine({ ml: [-150, 130], s: -3.5, so: [-110, -105], t: 50 }), { ml: [130, -150], s: 3.5, so: [-105, -110], t: 50 });
});

test('a later meeting of the same teams is not matched', () => {
  const nhl = [{ home: 'Boston Bruins', away: 'Toronto Maple Leafs', start: '2026-12-22T00:00Z' }];
  assert.equal(findGame(nhl, { home: 'Boston Bruins', away: 'Toronto Maple Leafs', start: '2026-12-19T00:00Z', sport: 'nhl' }), null);
});

test('MLB doubleheader picks the closer start', () => {
  const mlb = [{ home: 'New York Mets', away: 'Atlanta Braves', start: '2026-07-04T17:00Z' }, { home: 'New York Mets', away: 'Atlanta Braves', start: '2026-07-04T23:00Z' }];
  assert.equal(findGame(mlb, { home: 'New York Mets', away: 'Atlanta Braves', start: '2026-07-04T23:10Z', sport: 'mlb' }).game, mlb[1]);
});

test('feedLines flips a swapped feed into board orientation', async () => {
  const { feedLines } = await import('../lib/match.js');
  const games = [{ home: 'Philadelphia Eagles', away: 'Dallas Cowboys', start: '2026-12-20T18:00:00Z', books: { dk: { ml: [-150, 130], s: -3, so: [-110, -110], t: 44, to: [-105, -115] } } }];
  const r = feedLines(games, { sport: 'nfl', home: 'Dallas Cowboys', away: 'Philadelphia Eagles', start: '2026-12-20T18:00:00Z' });
  assert.equal(r.swapped, true);
  assert.deepEqual(r.books.dk.ml, [130, -150]);
  assert.equal(r.books.dk.s, 3);
  assert.deepEqual(r.books.dk.to, [-105, -115]);
});
