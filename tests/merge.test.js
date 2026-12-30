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

const full = (src, at, ml = [-110, -110]) => ({ ml, s: -3.5, so: [-108, -112], t: 44.5, to: [-110, -110], at, seenAt: at, src });
const feedOf = (maxAgeMs, books) => ({ feed: { maxAgeMs }, res: { home: 'A', away: 'B', books } });

test('4codds stands behind SportsGameOdds for every book, however fresh the bridge is', () => {
  const sgo = feedOf(60e3, { dk: full('SportsGameOdds', now - 20e3), mgm: line('SportsGameOdds', now - 20e3, now - 20e3, [-120, 100]) });
  const fc = feedOf(15 * 60e3, { dk: full('4codds', now - 100, [-125, 105]), mgm: full('4codds', now - 100), stn: full('4codds', now - 100) });
  for (const order of [[fc, sgo], [sgo, fc]]) {
    const m = mergeFeeds(order, now);
    assert.equal(m.books.dk.src, 'SportsGameOdds', 'both price every market: the primary keeps the book');
    assert.deepEqual(m.books.dk.ml, [-110, -110]);
    assert.equal(m.books.stn.src, '4codds', 'a book only the bridge has');
    assert.equal(m.books.mgm.src, '4codds', 'the bridge prices a spread and a total the primary lacks for this book');
  }
});

test('the bridge takes a book over when the primary no longer has it, and a delayed feed does not shadow it', () => {
  const dead = feedOf(60e3, { dk: full('SportsGameOdds', now - 90e3) });
  const fc = feedOf(15 * 60e3, { dk: full('4codds', now - 200, [-140, 120]) });
  const rd = { feed: { maxAgeMs: 30 * 60e3 }, res: { books: { dk: { ...full('TheRundown', now - 300e3), seenAt: now - 1e3 } } } };
  for (const order of [[fc, dead, rd], [rd, dead, fc]]) assert.deepEqual(mergeFeeds(order, now).books.dk.ml, [-140, 120]);
});

test('when each feed has a market the other lacks, the primary stays', () => {
  const sgo = feedOf(60e3, { dk: line('SportsGameOdds', now - 5e3, now - 5e3, [-110, -110]) });
  const fc = feedOf(15 * 60e3, { dk: { ...full('4codds', now - 100), ml: [null, null] } });
  for (const order of [[fc, sgo], [sgo, fc]]) assert.equal(mergeFeeds(order, now).books.dk.src, 'SportsGameOdds');
});
