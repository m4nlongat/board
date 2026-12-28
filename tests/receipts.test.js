// Closing-line receipts (lib/receipts.js). Made-up prices and games only; nothing here reaches the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeOne, settle, summarize, refRead, medianRead, trialPicks, report, createReceipts, loadHistory } from '../lib/receipts.js';
import { evPct, fair } from '../lib/devig.js';

const q = (odds, line = null) => ({ american_odds: odds, line_value: line, freshness: 'FRESH' });
const ml = (h, a) => ({ integrity: { ml: { home: q(h), away: q(a) } } });
const tot = (line, o, u) => ({ integrity: { t: { over: q(o, line), under: q(u, line) } } });
const memStore = () => { const docs = {}; return { get: (k, init) => (docs[k] ||= init), save: () => {}, docs }; };

test('a receipt at the same number is graded on the price against the closing chance', () => {
  const r = { market: 'ml', side: 'home', line: null, odds: 120, ref0: { line: null, p: 0.45 }, close: { line: null, p: 0.48 }, frozenAt: 1 };
  const g = gradeOne(r);
  assert.equal(g.toward, true);
  assert.ok(Math.abs(g.kept - evPct(0.48, 120)) < 1e-9);
  assert.equal(gradeOne({ ...r, frozenAt: null }), null, 'not graded before the start');
});

test('a moved number is graded on direction only', () => {
  const over = { market: 't', side: 'over', line: 5.5, odds: -105, ref0: { line: 5.5, p: 0.5 }, close: { line: 6, p: 0.47 }, frozenAt: 1 };
  assert.deepEqual(gradeOne(over), { kept: null, toward: true });
  assert.equal(gradeOne({ ...over, side: 'under' }).toward, false);
  const spread = { market: 's', side: 'away', line: 3, odds: -110, ref0: { line: 3, p: 0.5 }, close: { line: 2.5, p: 0.5 }, frozenAt: 1 };
  assert.equal(gradeOne(spread).toward, true, 'the away side went from +3 to +2.5: the market moved toward it');
});

test('results are settled at the bet\'s own number', () => {
  assert.equal(settle({ market: 'ml', side: 'away' }, 2, 3), 'W');
  assert.equal(settle({ market: 's', side: 'home', line: -3 }, 24, 21), 'P');
  assert.equal(settle({ market: 's', side: 'away', line: 3.5 }, 24, 21), 'W');
  assert.equal(settle({ market: 't', side: 'under', line: 44.5 }, 24, 21), 'L');
  assert.equal(settle({ market: 't', side: 'over', line: 44.5 }, null, 21), null);
});

test('the summary counts what was kept, the direction and the results', () => {
  const base = { market: 'ml', side: 'home', line: null, evPct: 3, frozenAt: 1 };
  const recs = [
    { ...base, odds: 110, ref0: { line: null, p: 0.48 }, close: { line: null, p: 0.5 }, result: 'W' },
    { ...base, odds: 110, ref0: { line: null, p: 0.48 }, close: { line: null, p: 0.46 }, result: 'L' },
    { ...base, odds: 110, ref0: { line: null, p: 0.48 }, close: null, frozenAt: null },
  ];
  const s = summarize(recs);
  assert.equal(s.recorded, 3); assert.equal(s.graded, 2); assert.equal(s.waiting, 1); assert.equal(s.priced, 2);
  assert.equal(s.toward, 1); assert.equal(s.known, 2); assert.equal(s.won, 1); assert.equal(s.lost, 1);
  assert.equal(s.ret, 5);
  assert.equal(report([], 'nfl', null).verdict, 'waiting');
});

test('the yardstick is Pinnacle, else Circa; the trial is the sharp median at the same number', () => {
  const books = { circa: ml(-120, 100), pin: ml(-130, 110), novig: ml(-125, 105), dk: ml(-110, -110) };
  assert.equal(refRead(books, 'ml', 'home').book, 'pin');
  assert.equal(refRead({ circa: books.circa }, 'ml', 'home').book, 'circa');
  const m = medianRead(books, 'ml', 'home', null), ps = ['pin', 'circa', 'novig'].map((b) => fair(b === 'pin' ? [-130, 110] : b === 'circa' ? [-120, 100] : [-125, 105], 'shin').p[0]).sort();
  assert.equal(m.n, 3); assert.ok(Math.abs(m.p - ps[1]) < 1e-12);
  assert.equal(medianRead({ pin: tot(5.5, -110, -110) }, 't', 'over', 6), null, 'a different number is never used');
});

test('trial picks: a soft book beating the sharp median by at least 1%', () => {
  const g = { id: 'g1', books: { pin: ml(-150, 130), circa: ml(-150, 130), dk: ml(-120, 100), fd: ml(-152, 128) } };
  const P = trialPicks('nhl', g);
  assert.equal(P.length, 1); assert.equal(P[0].book, 'dk'); assert.equal(P[0].side, 'home'); assert.ok(P[0].evPct >= 1);
});

test('the ledger notes the first sighting, follows the sharp book and freezes at the start', () => {
  let now = Date.parse('2026-12-28T20:00:00Z'); const start = '2026-12-29T00:00:00Z';
  const g = { id: '7', start, state: 'pre', home: 'H', away: 'A', books: { pin: ml(-150, 130), circa: ml(-150, 130), dk: ml(-120, 100) } };
  const store = memStore(), opps = { rows: () => [{ sport: 'nhl', gameId: '7', market: 'ml', side: 'home', line: null, odds: -120, evPct: 7.5, book: 'dk', live: false }], setKept() {} };
  const R = createReceipts({ engines: { nhl: { scan: () => [g] } }, opps, store, now: () => now, timer: false, history: null });
  R.tick();
  const recs = Object.values(store.docs.edge_receipts.recs);
  assert.deepEqual(recs.map((r) => r.lane).sort(), ['site', 'trial']);
  g.books.pin = ml(-170, 150); now += 3600e3; R.tick();
  g.state = 'in'; now = Date.parse(start) + 60e3; R.tick();
  g.state = 'post'; g.final = { home: 3, away: 1 }; R.tick();
  const site = Object.values(store.docs.edge_receipts.recs).find((r) => r.lane === 'site');
  assert.ok(site.frozenAt); assert.equal(site.result, 'W'); assert.ok(site.close.p > site.ref0.p);
  const rep = R.report('nhl');
  assert.equal(rep.site.toward, 1); assert.ok(rep.site.kept > 0);
});

test('without a live record, an edge is described by this season\'s history', () => {
  const R = createReceipts({ engines: {}, opps: null, store: memStore(), timer: false, history: loadHistory() });
  const k = R.keptFor({ evPct: 2.4, live: false });
  assert.equal(k.from, 'history'); assert.deepEqual(k.band, [2, 3]); assert.ok(Number.isFinite(k.kept));
  assert.equal(R.keptFor({ evPct: 2.4, live: true }), null);
  assert.equal(R.keptFor({ evPct: 0.6, live: false }), null, 'nothing under the minimum edge');
});
