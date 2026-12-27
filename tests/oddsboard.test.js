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

test('model: prices each side at any number, takes out the push on whole numbers, and finds the best book against it', async () => {
  const { sideChance, applyModel, modelOf } = await import('../lib/oddsboard.js');
  const mdl = modelOf('nfl', { model: { status: 'OK', fairMargin: 3, fairTotal: 44, sd: 13.658, winHome: 0.587 } });
  const h = sideChance(mdl, 's', 'home', -3), a = sideChance(mdl, 's', 'away', 3);
  assert.ok(h.push > 0.02 && Math.abs(h.win - a.lose) < 1e-9);   // home -3 when the model says home by 3: a coin flip plus a push
  assert.ok(Math.abs(h.win - h.lose) < 1e-9);
  const o = sideChance(mdl, 't', 'over', 41.5); assert.ok(o.win > 0.5 && o.push === 0);
  const markets = { s: { sides: ['home', 'away'], line: -2.5, quotes: { dk: { home: { odds: -110, line: -2.5 }, away: { odds: -110, line: 2.5 } }, fd: { home: { odds: -120, line: -1.5 }, away: { odds: 100, line: 1.5 } } } } };
  applyModel(markets, mdl);
  const m = markets.s.model;
  assert.equal(m.line, -3);
  assert.equal(m.best.home.book, 'fd');   // -1.5 at -120 beats -2.5 at -110 when the model has home by 3
  assert.ok(markets.s.quotes.fd.home.mev > markets.s.quotes.dk.home.mev);
  assert.ok(m.p.home > 50 && m.fair.home < 0);
  assert.equal(modelOf('nhl', { vas: { status: 'OK', pHome: 0.6 } }).pHome, 0.6);
});

test('tickets and money: the feed gives home and over, the other side is the rest; run line is the spread', async () => {
  const { splitsOf } = await import('../lib/oddsboard.js');
  const sp = splitsOf({ s: { tix: 62, money: 80 }, t: { tix: 55, money: null }, ml: null });
  assert.deepEqual(sp.s, { home: { tix: 62, money: 80 }, away: { tix: 38, money: 20 } });
  assert.deepEqual(sp.t, { over: { tix: 55, money: null }, under: { tix: 45, money: null } });
  assert.equal(sp.ml, undefined);
  assert.deepEqual(splitsOf({ rl: { tix: 40, money: 30 } }).s.away, { tix: 60, money: 70 });
  assert.equal(splitsOf(null), null);
});

test('model record: only markets with a research row that cleared its bar count as tested', async () => {
  const { recordOf, applyModel, modelOf } = await import('../lib/oddsboard.js');
  assert.equal(recordOf('nhl', 'ml').tested, true);
  assert.equal(recordOf('nfl', 't').tested, true);
  assert.equal(recordOf('nfl', 's').tested, false);
  assert.match(recordOf('nfl', 's').text, /Unproven/);
  assert.equal(recordOf('mlb', 't').tested, false);
  const markets = { ml: { sides: ['home', 'away'], quotes: { dk: { home: { odds: -110 }, away: { odds: -110 } } } } };
  applyModel(markets, modelOf('nhl', { vas: { status: 'OK', pHome: 0.6 } }), 'nhl');
  assert.equal(markets.ml.model.record.tested, true);
});

test('strong needs the tested rule itself: a predicted move that fired, with the number still no worse than the opener', async () => {
  const { ruleOf, recordOf } = await import('../lib/oddsboard.js');
  const nfl = (t, at = '2026-12-21T04:00:00Z') => ({ start: '2026-12-27T18:00Z', model: { status: 'OK', total: { ...t, anchoredAt: at } } });
  const fired = { tier: 'PROVEN', move: 1.2, openTotal: 44.5, expected: 45.7, currentTotal: 44.5 };
  assert.equal(ruleOf('nfl', 't', nfl(fired)).realOpen, true);
  assert.equal(ruleOf('nfl', 't', nfl(fired, '2026-12-27T05:00:00Z')).realOpen, false);   // first seen on game day: not an opener
  assert.equal(ruleOf('nfl', 't', nfl(fired, null)).realOpen, false);
  const over = ruleOf('nfl', 't', nfl({ tier: 'PROVEN', move: 1.2, openTotal: 44.5, expected: 45.7, currentTotal: 44.5 }));
  assert.deepEqual([over.met, over.side, over.atOpen], [true, 'over', true]);
  assert.equal(ruleOf('nfl', 't', nfl({ tier: 'PROVEN', move: 1.2, openTotal: 44.5, expected: 45.7, currentTotal: 45.5 })).atOpen, false);
  assert.equal(ruleOf('nfl', 't', nfl({ tier: 'PROVEN', move: -1.2, openTotal: 44.5, expected: 43.3, currentTotal: 45 })).atOpen, true);
  assert.equal(ruleOf('nfl', 't', nfl({ tier: 'PROVEN', move: -1.2, openTotal: 44.5, expected: 43.3, currentTotal: null })).atOpen, false);
  assert.equal(ruleOf('nfl', 't', nfl({ tier: 'LEAN', move: 0.8, openTotal: 44.5, expected: 45.3, currentTotal: 44.5 })).met, false);
  const nhl = (side, tier, now) => ruleOf('nhl', 'ml', { vas: { read: { status: 'OK', tier, side, move: { openHomeProb: 0.5, expectedHomeProb: side === 'home' ? 0.53 : 0.47, currentHomeProb: now } } } });
  assert.deepEqual([nhl('home', 'DIAMOND', 0.5).met, nhl('home', 'DIAMOND', 0.5).atOpen], [true, true]);
  assert.equal(nhl('home', 'DIAMOND', 0.52).atOpen, false);
  assert.equal(nhl('away', 'DIAMOND', 0.52).atOpen, true);
  assert.equal(nhl('home', 'GOLD', 0.5).met, false);
  // markets with no tested rule running can never be strong, and do not claim a tested record
  for (const [s, m] of [['nfl', 's'], ['ncaaf', 's'], ['ncaaf', 't'], ['mlb', 'ml'], ['nhl', 't']]) { assert.equal(ruleOf(s, m, {}), null); assert.equal(recordOf(s, m).tested, false); }
});
