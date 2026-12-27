import test from 'node:test';
import assert from 'node:assert/strict';
import { scanBooks } from '../lib/opportunities.js';
import { comparable } from '../lib/bookrules.js';

// Made-up prices, used only here to exercise the rules.
const q = (odds, line = null) => ({ american_odds: odds, line_value: line, freshness: 'FRESH', source_observed_at: '2026-12-27T00:00:00Z' });
const ml = (h, a) => ({ ml: { home: q(h), away: q(a) } });
const spread = (h, a, n) => ({ s: { home: q(h, n), away: q(a, -n) } });
const total = (o, u, n) => ({ t: { over: q(o, n), under: q(u, n) } });
const book = (...m) => ({ integrity: Object.assign({}, ...m) });
const G = { id: '1', home: 'Home', away: 'Away' };
const run = (sport, books) => { const out = [], ctx = { held: 0 }; scanBooks(sport, G, books, false, out, ctx); return { out, held: ctx.held }; };

test('a price that beats both Pinnacle and Circa is listed with both', () => {
  const { out, held } = run('nfl', { pin: book(ml(-110, -110)), circa: book(ml(-112, -108)), x: book(ml(108, -130)) });
  assert.equal(out.length, 1); assert.equal(held, 0);
  assert.deepEqual(out[0].references.map((r) => r.book), ['pin', 'circa']);
  assert.ok(out[0].references.every((r) => r.evLow > 0));
  assert.ok(Math.abs(out[0].evPct - 4) < 0.01);
});

test('a price that beats Pinnacle but not Circa is held back and counted', () => {
  const { out, held } = run('nfl', { pin: book(ml(-110, -110)), circa: book(ml(120, -140)), x: book(ml(108, -130)) });
  assert.equal(out.filter((r) => r.book === 'x').length, 0); assert.equal(held, 1);
});

test('Circa at another number is not a second opinion on this one', () => {
  const { out } = run('nfl', { pin: book(spread(-110, -110, -3)), circa: book(spread(110, -130, -3.5)), x: book(spread(105, -125, -3)) });
  assert.deepEqual(out.map((r) => [r.book, r.references.length]), [['x', 1]]);
});

test('a market Pinnacle does not price is judged against Circa', () => {
  const { out } = run('nfl', { pin: book(ml(-110, -110)), circa: book(total(-110, -110, 44.5)), x: book(total(106, -128, 44.5)) });
  assert.deepEqual(out.map((r) => [r.market, r.references[0].book]), [['t', 'circa']]);
});

test('sixty-minute NHL totals are left out; the same book keeps its other markets and sports', () => {
  const books = { pin: book(total(-130, 110, 6.5), ml(-110, -110)), unibet: book(total(-104, -116, 6.5), ml(106, -126)) };
  assert.deepEqual(run('nhl', books).out.map((r) => r.market), ['ml']);
  assert.ok(run('nfl', books).out.some((r) => r.market === 't'));
  assert.equal(comparable('nhl', 'dk', 't'), true);
});

test('commission exchanges are marked, fee-inclusive ones are not', () => {
  const { out } = run('nfl', { pin: book(ml(-110, -110)), betfair: book(ml(106, -108)), kalshi: book(ml(104, -112)) });
  assert.deepEqual(Object.fromEntries(out.map((r) => [r.book, r.beforeCommission])), { betfair: true, kalshi: false });
});

test('a price the feed has not confirmed at the book for ten minutes is not offered', async () => {
  const { withConfirmed } = await import('../lib/bookrules.js');
  const now = Date.now(), at = (min, b) => withConfirmed(b, { confirmed: { ml: now - min * 60e3 } });
  const scan = (pinMin, xMin) => { const out = []; scanBooks('nfl', G, { pin: at(pinMin, book(ml(-110, -110))), x: at(xMin, book(ml(108, -130))) }, false, out, { now }); return out; };
  assert.equal(scan(1, 1).length, 1);
  assert.equal(scan(1, 1)[0].observedAt, now - 60e3);
  assert.equal(scan(1, 12).length, 0);
  assert.equal(scan(12, 1).length, 0);
  assert.equal(JSON.stringify(at(1, book(ml(108, -130)))).includes('confirmed'), false);   // never sent to browsers
});

test('a book that has not followed Pinnacle is marked late, and only while that is true', () => {
  const moves = new Map(), scan = (pin, x, now) => { const out = []; scanBooks('nfl', G, { pin: book(pin), x: book(x) }, false, out, { moves, now }); return out.find((r) => r.book === 'x' && r.label === 'Home ML'); };
  const t = Date.now();
  assert.equal(scan(ml(-110, -110), ml(104, -124), t).refMovedAt, null);            // first sight: no claim
  assert.equal(scan(ml(-116, -104), ml(104, -124), t + 5e3).refMovedAt, t + 5e3);   // Pinnacle moved to home, x did not
  assert.equal(scan(ml(-116, -104), ml(104, -124), t + 65e3).refMovedAt, t + 5e3);
  assert.equal(scan(ml(-116, -104), ml(103, -123), t + 70e3).refMovedAt, null);     // x has now moved
  assert.equal(scan(ml(-114, -106), ml(103, -123), t + 75e3).refMovedAt, null);     // Pinnacle moved the other way
});
