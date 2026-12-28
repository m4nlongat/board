import test from 'node:test';
import assert from 'node:assert/strict';
import * as nhl from '../lib/sports/nhl-vas.js';
import * as nfl from '../lib/sports/nfl-vas.js';
import * as cfb from '../lib/sports/ncaaf-vas.js';
import { hockeyPreds } from '../lib/performance.js';

// Made-up team logs, used only here: four teams, a fixed pattern of results, no random numbers.
const TEAMS = ['AAA', 'BBB', 'CCC', 'DDD'];
function logs(seasons = [2024, 2025], rounds = 14) {
  const out = []; let n = 0;
  for (const season of seasons) for (let r = 0; r < rounds; r++) for (const [h, a] of [[0, 1], [2, 3], [r % 2 ? 0 : 1, r % 2 ? 2 : 3], [r % 2 ? 1 : 0, r % 2 ? 3 : 2]]) {
    n++; const date = `${season}${String(1 + Math.floor(r / 28)).padStart(2, '0')}${String(1 + (r * 2) % 28).padStart(2, '0')}`, gid = `${season}-${String(n).padStart(4, '0')}`;
    const hg = (n * 7 + h) % 5, ag = (n * 3 + a) % 4, row = (team, home, gf, ga) => ({ gid, season, date, team: TEAMS[team], home, gf, ga, toi: 3600, xgf: 2.5 + ((n + team) % 3) * 0.4, xga: 2.5 + ((n + team) % 2) * 0.5, sf: 28 + (n % 5), sa: 29 + (n % 4), xg5: 0.5 });
    out.push(row(h, true, hg, ag), row(a, false, ag, hg));
  }
  return out;
}
const key = (r) => `${String(r.date).slice(0, 4)}-${String(r.date).slice(4, 6)}-${String(r.date).slice(6, 8)}|${r.home}|${r.away}`;

test('every engine keeps its settings from before the study next to the ones in use', () => {
  for (const m of [nhl, nfl, cfb]) { assert.deepEqual(Object.keys(m.DEFAULTS).sort(), Object.keys(m.BEFORE).sort()); assert.match(m.MODEL_VERSION, /refit-v2$/); }
});

test('a shootout counts for its real winner, and is left out of the fit when the winner is unknown', () => {
  const L0 = logs(), eng = nhl.createEngine(); eng.build({ logs: L0 });
  const ties = eng.league.rows.filter((r) => r.dif === 0); assert.ok(ties.length > 3, 'the made-up season has shootouts');
  assert.ok(ties.every((r) => r.y === null), 'no winner on record: not a home loss');
  const so = new Map(ties.map((r, i) => [key(r), i % 2 === 0])); eng.build({ logs: L0, so });
  assert.deepEqual(eng.league.rows.filter((r) => r.dif === 0).map((r) => r.y), ties.map((_, i) => (i % 2 === 0 ? 1 : 0)));
});

test('what the market said about a team comes from its earlier games only, never the game being priced', () => {
  const L0 = logs(), base = nhl.createEngine({ params: { mktLr: 0.5 } }); base.build({ logs: L0 });
  const rows = base.league.rows, last = rows[rows.length - 1], first = rows.find((r) => r.home === last.home && r.away === last.away);
  assert.notEqual(first.gid, last.gid);
  const odds = (g, p) => ({ [`${g.date}|${g.home}|${g.away}`]: { closeHomeProb: p } }), f = (o) => { const e = nhl.createEngine({ params: { mktLr: 0.5 } }); e.build({ logs: L0, odds: o }); return e.league.rows.find((r) => r.gid === last.gid).f; };
  assert.deepEqual(f(odds(last, 0.8)), last.f, 'its own closing price changes nothing');
  assert.notDeepEqual(f(odds(first, 0.8)), last.f, 'an earlier closing price does');
  const off = nhl.createEngine({ params: { mktLr: 0 } }); off.build({ logs: L0 }); assert.equal(off.league.rows[0].f.length, last.f.length - 1);
});

test('the graded hockey chance for a season comes from a fit on earlier seasons', () => {
  const eng = nhl.createEngine(); eng.build({ logs: logs([2023, 2024, 2025], 30) });
  const rows = eng.league.rows, P = hockeyPreds(rows, new Map(), { lambda1: eng.league.lambda1, minTrain: 50 });
  assert.ok(P.filter((q) => q.season === 2023).every((q) => !q.fit), 'the first season has nothing before it: formula');
  assert.ok(P.filter((q) => q.season === 2025).every((q) => q.fit), 'later seasons are fitted');
  assert.ok(P.every((q) => q.p > 0 && q.p < 1 && !('row' in q)));
  assert.ok(hockeyPreds(rows, new Map(), { lambda1: 3, minTrain: 1e9 }).every((q) => !q.fit));
  // Changing how the last season ended must not move the chances posted for it.
  const flipped = logs([2023, 2024, 2025], 30).map((r) => (r.season === 2025 ? { ...r, gf: r.ga, ga: r.gf } : r)), e2 = nhl.createEngine(); e2.build({ logs: flipped });
  const first25 = (X) => X.find((q) => q.season === 2025).p;
  assert.equal(first25(hockeyPreds(e2.league.rows, new Map(), { lambda1: e2.league.lambda1, minTrain: 50 })), first25(P));
});

test('football: the market memory of a game is built from earlier closing lines only', () => {
  // Made-up schedule, used only here: four teams, ten weeks, fixed numbers.
  const T = ['KC', 'BUF', 'DAL', 'NYG'], games = [], aggs = [];
  for (let w = 1; w <= 10; w++) for (const [h, a] of w % 2 ? [[0, 1], [2, 3]] : [[1, 2], [3, 0]]) {
    const id = `g${w}${h}`, hs = 17 + ((w * 5 + h) % 14), as = 13 + ((w * 3 + a) % 17);
    games.push({ id, season: 2025, week: w, type: 'REG', date: `2025-09-${String(w * 2).padStart(2, '0')}`, time: '13:00', home: T[h], away: T[a], final: true, result: hs - as, total: hs + as, hs, as, spreadClose: ((w + h) % 7) - 3, totalClose: 41 + ((w + a) % 8) });
    for (const t of [h, a]) aggs.push({ gid: id, team: T[t], db: 35, pepa: ((w + t) % 5) - 2, ru: 25, repa: ((w * t) % 3) - 1, plays: 62, succ: 27 + (w % 4), stepa: 0, qbs: {} });
  }
  const build = (G) => { const e = nfl.createEngine({ params: { mktLr: 0.5, mktLrT: 0.5 } }); e.build({ games: G, aggs }); return e.league.rows; };
  const A = build(games), last = games.length - 1, edit = (i, close) => games.map((g, k) => (k === i ? { ...g, spreadClose: close, totalClose: 60 } : g));
  const m = (rows, i) => rows[i].f.margin.at(-1), t = (rows, i) => rows[i].f.total.at(-1);
  assert.equal(m(A, 0), 0, 'nothing is known before the first game'); assert.ok(A.some((r, i) => m(A, i) !== 0));
  const own = build(edit(last, 20)); assert.equal(m(own, last), m(A, last)); assert.equal(t(own, last), t(A, last), 'its own closing line changes nothing');
  const early = build(edit(last - 4, 20)); assert.notEqual(m(early, last), m(A, last)); assert.notEqual(t(early, last), t(A, last), 'an earlier closing line does');
  assert.equal(nfl.createEngine({ params: { mktLr: 0, mktLrT: 0 } }).build({ games, aggs }) && 0, 0);
});
