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

test('my model is a book of its own: its number and a price with no margin, shown but never part of best, fair, hold or arbitrage', async () => {
  const { buildBoard, modelBook, modelQuote, modelWhy } = await import('../lib/oddsboard.js');
  const mdl = { margin: 4.2, total: 44.8, sdM: 13.5, sdT: 13.5, pHome: 0.62 };
  // Its own number is the projection to the nearest half point; at that number both sides are close to even and add up.
  const s = modelBook(mdl, 's', ['home', 'away']), t = modelBook(mdl, 't', ['over', 'under']), ml = modelBook(mdl, 'ml', ['home', 'away']);
  assert.equal(s.home.line, -4); assert.equal(s.away.line, 4); assert.equal(t.over.line, 45); assert.equal(ml.home.line, null);
  for (const b of [s, t, ml]) { const [a, c] = Object.values(b); assert.ok(Math.abs(a.p + c.p - 100) < 0.02, 'no margin: the two chances add to 100'); }
  assert.ok(Math.abs(s.home.p - 50) < 3 && Math.abs(t.over.p - 50) < 3);
  assert.equal(ml.home.odds, -163); assert.equal(ml.away.odds, 163);
  assert.equal(modelBook({ pHome: 0.55 }, 's', ['home', 'away']), null, 'a win chance alone posts no spread');
  // On the board it rides beside the books: every number the books produce is the same with or without it.
  const books = { pin: book(-110, -110, -3), dk: book(-105, -115, -3), fd: book(-112, 100, -3) };
  const game = (extra) => ({ id: 1, state: 'pre', start: '2030-01-01T00:00:00Z', home: 'H', away: 'A', books, ...extra });
  const withM = buildBoard('nfl', [game({ model: { status: 'OK', fairMargin: 4.2, fairTotal: 44.8, sd: 13.5 } })]).games[0];
  const without = buildBoard('nfl', [game({ model: { status: 'WAIT', note: 'Reads start once both teams have played their previous game, the way the model was tested.' } })]).games[0];
  for (const k of ['fair', 'best', 'bestHold', 'hold', 'arb', 'line']) assert.deepEqual(withM.markets.s[k], without.markets.s[k], k);
  assert.ok(!('mine' in withM.markets.s.quotes) && Object.values(withM.markets.s.best).every((b) => b.book !== 'mine'));
  assert.deepEqual(withM.model.post.s.home, s.home); assert.equal(withM.model.frozen, false);
  assert.deepEqual(withM.markets.s.model.post, s);
  assert.deepEqual(withM.markets.s.model.gap, { unit: 'pts', home: 1.2, away: -1.2 }, 'market -3, my model -4.2: home is 1.2 points better by my model');
  // No number: the reason is the engine's own.
  assert.equal(without.model, null); assert.match(without.modelWhy, /previous game/); assert.match(without.modelWhy, /my model/);
  assert.match(modelWhy('mlb', {}), /MLB/); assert.match(modelWhy('nfl', { model: { status: 'LOADING' } }), /loading/);
  // Live: the last pregame number stays on show, frozen, and no live price is measured against it.
  const live = buildBoard('nfl', [{ ...game({ model: { status: 'OK', fairMargin: 4.2, fairTotal: 44.8, sd: 13.5 } }), state: 'in', live: books }]).games[0];
  assert.equal(live.model.frozen, true); assert.deepEqual(live.model.post.s, s); assert.equal(live.markets.s.model, undefined);
  assert.ok(Object.values(live.markets.s.quotes).every((Q) => Object.values(Q).every((x) => x.mev === undefined)));
  // One real bet priced by my model: what it would need, what the offer returns, and whether it is too far off to count.
  const mq = modelQuote(mdl, 's', 'home', -3, -105, 0.5);
  assert.ok(mq.p > 0.5 && mq.ev > 0 && mq.fair < -100 && !mq.far); assert.deepEqual(mq.own, { line: -4, odds: s.home.odds });
  assert.equal(modelQuote(mdl, 's', 'home', -3, -105, 0.3).far, true);
  assert.equal(modelQuote(null, 's', 'home', -3, -105, 0.5), null);
});

// ---- NHL: my model's puck line and total ----
import { totalChance as nhlTotal, puckChance as nhlPuck } from '../lib/nhlgoals.js';
import { modelBook as nhlBook, sideChance as nhlSide, ownNumber as nhlOwn } from '../lib/oddsboard.js';
test('NHL total is a Poisson count: sides sum to one and a whole number can push', () => {
  const o = nhlTotal(6.2, 'over', 6), u = nhlTotal(6.2, 'under', 6);
  assert.ok(Math.abs(o.win + o.push + o.lose - 1) < 1e-9); assert.ok(o.push > 0.1); assert.ok(Math.abs(o.win - u.lose) < 1e-12);
  const h = nhlTotal(6.2, 'over', 6.5); assert.equal(h.push, 0); assert.ok(h.win < o.win + o.push && h.win < 0.5);
  assert.ok(Math.abs(nhlTotal(6.2, 'over', 5.5).win - (o.win + o.push)) < 1e-12);
});
test('NHL puck line prices the 1.5 only, and the two sides of a line are one bet', () => {
  const g = { total: 6.2, home2: 0.34, away2: 0.25 };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12);
  near(nhlPuck(g, 'home', -1.5).win, 0.34); near(nhlPuck(g, 'away', 1.5).win, 0.66);
  near(nhlPuck(g, 'away', -1.5).win, 0.25); near(nhlPuck(g, 'home', 1.5).win, 0.75);
  assert.equal(nhlPuck(g, 'home', -2.5), null); assert.equal(nhlPuck({ total: 6 }, 'home', -1.5), null);
});
test('my model posts an NHL puck line and total as a book, and nothing when the goals read is missing', () => {
  const mdl = { pHome: 0.58, goals: { total: 6.2, home2: 0.34, away2: 0.25 } };
  assert.equal(nhlOwn(mdl, 's'), -1.5); assert.equal(nhlOwn({ ...mdl, pHome: 0.4 }, 's'), 1.5); assert.equal(nhlOwn(mdl, 't'), 6);
  const s = nhlBook(mdl, 's', ['home', 'away']); assert.equal(s.home.line, -1.5); assert.equal(s.away.line, 1.5); assert.ok(s.home.odds > 100 && s.away.odds < -100);
  assert.ok(Math.abs(s.home.p + s.away.p - 100) < 0.05);
  const t = nhlBook(mdl, 't', ['over', 'under']); assert.equal(t.over.line, 6); assert.ok(Math.abs(t.over.p + t.under.p - 100) < 0.05);
  assert.equal(nhlBook({ pHome: 0.58, goals: null }, 's', ['home', 'away']), null); assert.equal(nhlBook({ pHome: 0.58, goals: null }, 't', ['over', 'under']), null);
  assert.ok(nhlBook({ pHome: 0.58, goals: null }, 'ml', ['home', 'away']));
  assert.equal(nhlSide(mdl, 's', 'home', -2.5), null);
});
