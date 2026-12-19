import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeFeeds } from '../lib/merge.js';

const line = (src, at, seenAt, ml) => ({ ml, s: null, so: [null, null], t: null, to: [null, null], at, seenAt, src });
const now = 1_000_000_000;

test('the most current quote wins per book, not a fixed priority', () => {
  const sgo = { feed: { maxAgeMs: 60e3 }, res: { home: 'A', away: 'B', books: { dk: line('SportsGameOdds', now - 4e3, now - 4e3, [-110, -110]) } } };
  const rd = { feed: { maxAgeMs: 30 * 60e3 }, res: { home: 'A', away: 'B', books: { dk: line('TheRundown', now - 300e3, now - 1e3, [-150, 130]), mgm: line('TheRundown', now - 300e3, now - 1e3, [-120, 100]) } } };
  const m = mergeFeeds([rd, sgo], now);
  assert.equal(m.books.dk.src, 'SportsGameOdds');
  assert.equal(m.books.mgm.src, 'TheRundown');
});

test('a dead feed expires instead of standing in', () => {
  const sgo = { feed: { maxAgeMs: 60e3 }, res: { books: { dk: line('SportsGameOdds', now - 120e3, now - 120e3, [-110, -110]) } } };
  assert.equal(mergeFeeds([sgo], now), null);
});

test('near-ties go to the more trusted feed', () => {
  const ub = { feed: { maxAgeMs: 300e3 }, res: { books: { dk: line('Unabated', now - 1e3, now - 1e3, [-105, -115]) } } };
  const sgo = { feed: { maxAgeMs: 60e3 }, res: { books: { dk: line('SportsGameOdds', now - 4e3, now - 4e3, [-110, -110]) } } };
  assert.equal(mergeFeeds([ub, sgo], now).books.dk.src, 'SportsGameOdds');
});
