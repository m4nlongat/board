import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../lib/propmath.js';
import { consensus, ev } from '../lib/propfair.js';
import { parseEvent, priceGame } from '../lib/props.js';

const K = JSON.parse(readFileSync(new URL('../lib/propcurves.json', import.meta.url)));
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const corr = (n, r) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : r)));

test('two linked results match the exact orthant value', () => {
  near(P.together([0.5, 0.5], corr(2, 0.5)), 1 / 3, 1e-6);
  near(P.together([0.5, 0.5], corr(2, 0)), 0.25, 1e-9);
  near(P.together([0.5, 0.5], corr(2, -0.5)), 1 / 6, 1e-6);
});
test('three and four linked results match known values', () => {
  near(P.together([0.5, 0.5, 0.5], corr(3, 0.5)), 0.25, 1e-3);
  near(P.together([0.5, 0.5, 0.5, 0.5], corr(4, 0.5)), 0.2, 1.5e-3);
  near(P.together([0.3, 0.6, 0.2], corr(3, 0)), 0.036, 1e-3);
});
test('every saved curve is a distribution and turns a price into an amount and back', () => {
  for (const [league, L] of Object.entries(K)) for (const [stat, S] of Object.entries(L.stats)) for (const [p, line] of [[0.5, 4.5], [0.35, 0.5], [0.62, 2]]) {
    const mu = P.meanFrom(S.curve, p, line), s = P.split(S.curve, mu, line);
    near(s.over / (s.over + s.under), p, 2e-3); near(s.over + s.push + s.under, 1, 1e-9);
    let last = 0; for (let k = 0; k < 40; k++) { const c = P.cdf(S.curve, mu, k); assert.ok(c >= last - 1e-9 && c <= 1 + 1e-9, `${league} ${stat} at ${k}`); last = c; }
  }
});
test('a count curve with no extra spread is the Poisson distribution', () => {
  const c = { kind: 'count', alpha: 0 }; near(P.cdf(c, 2, 0), Math.exp(-2), 1e-9); near(P.cdf(c, 2, 2), 5 * Math.exp(-2), 1e-9);
});
test('books on different lines are read as one amount, and each is judged only against the others', () => {
  const c = K.NFL.stats.receiving_yards.curve, q = [{ book: 'a', line: 60.5, over: -110, under: -110 }, { book: 'b', line: 60.5, over: -110, under: -110 }, { book: 'c', line: 55.5, over: -110, under: -110 }];
  const f = consensus(c, q), by = Object.fromEntries(f.books.map((b) => [b.book, b]));
  near(by.a.mu, by.b.mu, 1e-9); assert.ok(by.c.mu < by.a.mu && f.mu > by.c.mu && f.mu < by.a.mu); near(by.c.vs.mu, by.a.mu, 1e-6);
  assert.ok(by.c.vs.over > 0 && by.c.vs.under < 0); assert.ok(by.a.vs.over < 0);
});
test('a push returns the stake', () => near(ev({ over: 0.4, push: 0.2, under: 0.4 }, 100, 'over'), 0));

const quote = (line, odds) => ({ overUnder: String(line), odds: String(odds), available: true });
function event() {
  const odds = {}, put = (id, line, a, b) => { odds[`${id}-over`] = { byBookmaker: { x: quote(line, a), y: quote(line, a), z: quote(line, a), w: quote(line, a) } }; odds[`${id}-under`] = { byBookmaker: { x: quote(line, b), y: quote(line, b), z: quote(line, b), w: quote(line, b) } }; };
  put('points-home-game-ou', 23.5, -110, -110); put('points-away-game-ou', 20.5, -110, -110); put('points-all-game-ou', 44.5, -110, -110); const players = {};
  for (const t of ['H', 'A']) for (let i = 0; i < 10; i++) { const id = `P${i}_1_${t}`; players[id] = { name: id, teamID: t }; put(`touchdowns-${id}-game-ou`, 0.5, 100 + i * 60, -(130 + i * 80)); }
  return { eventID: 'e', status: { startsAt: '2027-01-01T00:00:00Z' }, teams: { home: { teamID: 'H', names: { long: 'Home', short: 'H' } }, away: { teamID: 'A', names: { long: 'Away', short: 'A' } } }, players, odds };
}
test('an event becomes markets, and the team expectations add up to the game total', () => {
  const g = parseEvent(event(), { stats: ['touchdowns'] }), v = priceGame('nfl', g, K.NFL, { total: 45, margin: 3, pHome: 0.6 }), A = v.addsUp;
  assert.equal(v.rows.filter((r) => r.stat === 'touchdowns').length, 20); near(A.teams[0].market + A.teams[1].market, A.total.market, 0.02);
  near(A.teams[0].model, 21); near(A.teams[1].model, 24); assert.equal(A.teams[0].players, P.TOP.NFL); assert.ok(A.total.implied > 0);
});
test('bench players do not move the sum, a listed-out player does not count, and too few scorers gives no number', () => {
  const g = parseEvent(event(), { stats: ['touchdowns'] }), base = priceGame('nfl', g, K.NFL, null).addsUp;
  delete g.markets.touchdowns.P9_1_H; assert.equal(priceGame('nfl', g, K.NFL, null).addsUp.teams[1].sum, base.teams[1].sum);
  g.players.P0_1_H.status = 'out'; assert.ok(priceGame('nfl', g, K.NFL, null).addsUp.teams[1].sum < base.teams[1].sum);
  delete g.markets.touchdowns.P1_1_H; assert.equal(priceGame('nfl', g, K.NFL, null).addsUp.teams[1].implied, null);
});
test('a game that has started is not priced', () => { const e = event(); e.status.started = true; assert.equal(parseEvent(e, { stats: ['touchdowns'] }), null); });
