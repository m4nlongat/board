import test from 'node:test';
import assert from 'node:assert/strict';
import { gameMarkets } from '../lib/oddsboard.js';

const q = (odds, line, src = 'SportsGameOdds') => ({ american_odds: odds, line_value: line, freshness: 'FRESH', source: src, source_observed_at: new Date().toISOString() });
const book = (sh, sa, ln) => ({ integrity: { s: { home: q(sh, ln), away: q(sa, -ln) } } });

test('fair comes from Pinnacle no-vig; best is the highest payout at the number; edge vs fair', () => {
  const m = gameMarkets({ pin: book(-110, -110, -3), dk: book(105, -125, -3), fd: book(-120, 100, -3.5) }).s;
  assert.equal(m.line, -3);
  assert.equal(m.fairFrom, 'pin');
  assert.deepEqual(m.fair, { home: 100, away: 100 });
  assert.equal(m.best.home.book, 'dk');
  assert.ok(m.best.home.ev > 2 && m.best.home.ev < 3);
  assert.equal(m.quotes.fd.home.ev, null);           // a different number gets no edge
});

test('without a sharp book the fair line is the median no-vig; wild prices are flagged and never ranked best', () => {
  const m = gameMarkets({ a: book(-110, -110, 7), b: book(-112, -108, 7), c: book(+300, -500, 7) }).s;
  assert.match(m.fairFrom, /^median of 3/);
  assert.equal(m.quotes.c.home.suspect, true);
  assert.notEqual(m.best.home.book, 'c');
});

test('arbitrage: best prices on both sides that pay more than they cost', async () => {
  const { arbOf } = await import('../lib/oddsboard.js');
  const a = arbOf(['home', 'away'], { home: { book: 'x', odds: 110 }, away: { book: 'y', odds: 105 } });
  assert.ok(a.pct > 3 && a.pct < 4);
  assert.ok(Math.abs(a.stakes.home + a.stakes.away - 100) < 0.05);
  assert.equal(arbOf(['home', 'away'], { home: { book: 'x', odds: -110 }, away: { book: 'y', odds: -110 } }), null);
});

test('line movement is measured from the first market seen, and live prices never become the opener', async () => {
  const { applyOpens } = await import('../lib/oddsboard.js');
  const opens = {};
  const row = (line, fh, fa, state = 'pre') => ({ id: '1', start: new Date().toISOString(), state, markets: { s: { sides: ['home', 'away'], line, fair: { home: fh, away: fa } } } });
  applyOpens('nfl', [row(-3, 100, 100)], opens);
  const now = row(-4.5, -120, 120); applyOpens('nfl', [now], opens);
  assert.equal(now.markets.s.move.line, -1.5);
  assert.ok(now.markets.s.move.prob > 4);
  const fresh = {}; applyOpens('nfl', [row(-7, -150, 150, 'in')], fresh);
  assert.equal(fresh['nfl:1'].s, undefined);
});
