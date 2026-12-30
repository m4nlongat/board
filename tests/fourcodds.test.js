// The 4codds bridge store: every book it sends is kept under the board's own key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFourcodds, bookKey } from '../lib/fourcodds.js';

test('a 4codds code maps by hand, through the SportsGameOdds ids, or keeps its own code', () => {
  assert.equal(bookKey('STN'), 'stn'); assert.equal(bookKey('SHARPBOOKC'), 'circa'); assert.equal(bookKey('dk'), 'dk');
  assert.equal(bookKey('ESPNBET'), 'espnbet'); assert.equal(bookKey('PROPHETEXCHANGE'), 'prophetx'); assert.equal(bookKey('BALLY_BET'), 'ballybet');
  assert.equal(bookKey('NEWBOOK'), 'newbook'); assert.equal(bookKey('bad key!'), null); assert.equal(bookKey(7), null);
});

test('every book in a bridge post is stored, and codes with no entry are reported', () => {
  const fc = createFourcodds(), L = { ml: [-110, -110], s: null, so: [null, null], t: null, to: [null, null] };
  const r = fc.apply('nfl', { games: [{ id: 1, home: { name: 'Cincinnati Bengals', short: 'CIN' }, away: { name: 'Baltimore Ravens', short: 'BAL' }, books: { dk: L, ESPNBET: L, STN: L, NEWBOOK: L, 'bad key!': L } }] });
  assert.equal(r.ok, true);
  const g = fc.linesFor('nfl', 'Cincinnati Bengals', 'Baltimore Ravens', 'CIN', 'BAL');
  assert.deepEqual(Object.keys(g.books).sort(), ['dk', 'espnbet', 'newbook', 'stn']);
  assert.equal(g.books.espnbet.src, '4codds');
  assert.deepEqual(fc.health().unmapped, ['NEWBOOK']);
});
