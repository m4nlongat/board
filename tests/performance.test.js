import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { wilson, lineMarket, hockeyPreds, soKey, propsRecord, SPORTS } from '../lib/performance.js';

const BANDS = { key: 'spread', label: 'Against the closing spread', unit: 'points', what: 'spread', bands: [[0, 3], [3, Infinity]] };

test('one page per sport', () => assert.deepEqual(Object.keys(SPORTS), ['nfl', 'ncaaf', 'nhl', 'mlb']));

test('wilson range holds the observed rate and narrows with more games', () => {
  const a = wilson(55, 100), b = wilson(550, 1000);
  assert.ok(a[0] < 0.55 && a[1] > 0.55); assert.ok(b[1] - b[0] < a[1] - a[0]); assert.equal(wilson(0, 0), null);
});

test('a side is graded against the closing line: right, wrong, push, and no opinion', () => {
  const m = lineMarket([
    { m: 6, c: 3, y: 7 },     // my side is the home side of 3; home won by 7: right
    { m: 1, c: 3, y: 10 },    // my side is the away side; home covered: wrong
    { m: 6, c: 3, y: 3 },     // landed on the number: push
    { m: 3, c: 3, y: 20 },    // same number as the close: no side, not graded
    { m: 9, c: null, y: 1 },  // no closing line on record: left out
  ], BANDS);
  assert.match(m.bigNote, /^1-1-1 /); assert.equal(m.big, '50.0%'); assert.equal(m.tone, 'thin');
  assert.deepEqual(m.zone.map((z) => z.text), ['0-1', '1-0']);   // by size of the disagreement; the push is in no band
});

test('the trust dial is 1 when my model is always right and 0 when the closing line is', () => {
  const games = Array.from({ length: 60 }, (_, i) => ({ c: (i % 7) - 3, g: ((i * 5) % 11) - 5 || 2 }));
  const right = lineMarket(games.map(({ c, g }, i) => ({ m: c + g, c, y: c + g + (i % 2 ? 0.5 : -0.5) })), BANDS);
  const market = lineMarket(games.map(({ c, g }, i) => ({ m: c + g, c, y: c + (i % 2 ? 0.5 : -0.5) })), BANDS);
  assert.ok(Math.abs(right.dial.b - 1) < 0.05, `b ${right.dial.b}`); assert.ok(Math.abs(market.dial.b) < 0.05, `b ${market.dial.b}`);
  assert.ok(right.dial.lo < right.dial.b && right.dial.hi > right.dial.b); assert.equal(right.dial.n, 60);
});

test('hockey chances use only earlier games, and a shootout needs its real winner', () => {
  const row = (date, home, away, dif, tot) => ({ final: true, ready: true, gid: date + home, season: 2026, date, home, away, dif, tot, close: 0.55, mu: 6 });
  const rows = [row('20261001', 'AAA', 'BBB', 3, 5), row('20261003', 'AAA', 'BBB', 0, 5), row('20261005', 'AAA', 'BBB', -1, 5)];
  const P = hockeyPreds(rows);
  assert.ok(Math.abs(P[0].p - 1 / (1 + Math.exp(-0.17))) < 1e-9, 'first game: no record yet, home ice only');
  assert.ok(P[1].p > P[0].p, 'the 4-1 win counts only from the next game on');
  assert.equal(P[1].won, null, 'a shootout with no winner on record stays ungraded');
  const Q = hockeyPreds(rows, new Map([[soKey(rows[1]), false]]));
  assert.equal(Q[1].won, false); assert.ok(Q[2].p < P[2].p, 'the shootout loss counts against the home side afterwards');
  assert.deepEqual(hockeyPreds([{ ...rows[0], final: false }]), []);
});

test('the props record is the committed held-out study, for every league that has one', () => {
  const K = JSON.parse(fs.readFileSync(new URL('../lib/propcurves.json', import.meta.url)));
  const leagues = K.leagues || K; let seen = 0;
  for (const k of Object.keys(leagues)) {
    const r = propsRecord(leagues[k]); if (!r) continue; seen++;
    assert.equal(r.settled, r.stats.reduce((s, x) => s + x.n, 0)); assert.ok(r.headline.includes('settled props'));
    for (const g of r.gaps) assert.ok(g.n > 0 && Number.isFinite(g.promised) && Number.isFinite(g.paid));
    for (const s of r.stats) assert.ok(!/_/.test(s.stat), `${s.stat} is a plain name`);
  }
  assert.ok(seen >= 3); assert.equal(propsRecord(null), null); assert.equal(propsRecord({}), null);
});

test('the page draws only what the server graded: no timers that invent motion, no random numbers', () => {
  const js = fs.readFileSync(new URL('../web/performance/performance.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random|setInterval/.test(js)); assert.ok(js.includes('/api/performance/'));
  const lib = fs.readFileSync(new URL('../lib/performance.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random/.test(lib)); assert.ok(!/our model/i.test(js + lib));
});
