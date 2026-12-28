// The wire's reading and diffing. The reports below are made up for the test; nothing here reaches a page.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { readInjuries, diffInjuries, readNews, readMoves, createWire } from '../lib/wire.js'; import { Store } from '../lib/store.js';

const T = Date.parse('2026-12-28T21:00:00Z'), iso = (ms) => new Date(ms).toISOString();
const inj = (id, name, status, date, note = 'He did not practice on Monday and is not expected to play this week.') => ({ id: `-${id}`, status, date: iso(date), longComment: note, shortComment: status.toLowerCase(),
  athlete: { displayName: name, position: { abbreviation: 'WR' }, links: [{ href: `https://www.espn.com/nfl/player/_/id/${id}/x` }] }, details: { type: 'Knee', returnDate: '2027-01-03' } });
const report = (...list) => ({ injuries: [{ id: '8', displayName: 'Detroit Lions', injuries: list }] });
const read = (...list) => readInjuries('nfl', report(...list));

test('the first reading brings in only recent lines and does not claim to have timed them', () => {
  const { items, next } = diffInjuries('nfl', null, read(inj(1, 'A One', 'Out', T - 2 * 3600e3), inj(2, 'B Two', 'Questionable', T - 5 * 864e5)), T);
  assert.deepEqual(items.map((x) => [x.player, x.change, x.seenAt]), [['A One', 'listed', null]]);
  assert.deepEqual(Object.keys(next).sort(), ['1', '2'], 'every player is remembered, shown or not');
});

test('a status change is its own line and says what it was before', () => {
  const a = diffInjuries('nfl', null, read(inj(1, 'A One', 'Questionable', T - 3600e3)), T);
  const b = diffInjuries('nfl', a.next, read(inj(1, 'A One', 'Out', T + 60e3)), T + 90e3);
  assert.equal(b.items.length, 1); const x = b.items[0];
  assert.deepEqual([x.change, x.from, x.status, x.team, x.pos, x.part], ['status', 'Questionable', 'Out', 'Detroit Lions', 'WR', 'Knee']);
  assert.equal(x.seenAt - x.at, 30e3, 'source time and the time it was seen here are both kept');
  assert.equal(diffInjuries('nfl', b.next, read(inj(1, 'A One', 'Out', T + 60e3)), T + 120e3).items.length, 0, 'the same report twice adds nothing');
});

test('cleared, newly listed, and a new note on the same status', () => {
  const a = diffInjuries('nfl', null, read(inj(1, 'A One', 'Questionable', T - 3600e3), inj(3, 'C Three', 'Out', T - 3600e3)), T);
  const b = diffInjuries('nfl', a.next, read(inj(1, 'A One', 'Active', T + 1000), inj(2, 'B Two', 'Doubtful', T + 1000), inj(3, 'C Three', 'Out', T + 1000, 'Coach said he is week to week after an MRI on Monday.')), T + 5000);
  assert.deepEqual(b.items.map((x) => [x.player, x.change]).sort(), [['A One', 'cleared'], ['B Two', 'listed'], ['C Three', 'note']]);
  assert.equal(b.items.find((x) => x.player === 'A One').from, 'Questionable');
});

test('a comment that only repeats the status is dropped', () => { assert.equal(read(inj(1, 'A One', 'Out', T, 'out'))[0].text, ''); });

test('headlines and stories are kept; clips and recaps are not', () => {
  const news = readNews('nfl', { articles: [
    { id: 1, type: 'HeadlineNews', headline: 'Sources: starter out for the finale', description: 'He hurt his knee.', published: iso(T), categories: [{ type: 'team', description: 'Detroit Lions' }, { type: 'athlete', description: 'A One' }], links: { web: { href: 'https://www.espn.com/x' } } },
    { id: 2, type: 'Media', headline: 'Watch this', published: iso(T) }, { id: 3, type: 'Recap', headline: 'Lions win', published: iso(T) }] });
  assert.equal(news.length, 1); assert.deepEqual([news[0].team, news[0].player, news[0].at, news[0].url], ['Detroit Lions', 'A One', T, 'https://www.espn.com/x']);
});

test('only big-league clubs make the moves list', () => {
  const moves = readMoves({ transactions: [{ id: 1, person: { fullName: 'P One' }, toTeam: { id: 147, name: 'New York Yankees' }, date: '2026-12-27', typeDesc: 'Trade', description: 'Yankees traded for P One.' }, { id: 2, person: { fullName: 'P Two' }, toTeam: { id: 674, name: 'Charros de Jalisco' }, date: '2026-12-27', typeDesc: 'Status Change', description: 'Placed on the reserve list.' }] });
  assert.deepEqual(moves.map((m) => [m.team, m.title, m.day]), [['New York Yankees', 'Trade', true]]);
});

test('end to end: a changed report becomes one new line tied to the team\'s next game', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wire-')); let t = T, lions = report(inj(1, 'A One', 'Questionable', T - 3600e3));
  const fetcher = async (url) => (url.includes('/nfl/injuries') ? { ok: true, json: lions } : { ok: true, json: {} });
  const engines = { nfl: { scan: () => [{ id: '9', start: iso(T + 4 * 3600e3), state: 'pre', home: 'Detroit Lions', away: 'New York Giants', homeAbbr: 'DET', awayAbbr: 'NYG' }] } };
  const wire = createWire({ store: new Store(dir), engines, now: () => t, timer: false, fetcher });
  for (let i = 0; i < 8; i++) { await wire.pass(); t += 1; }
  assert.equal(wire.snapshot().items.length, 1);
  t += 200e3; lions = report(inj(1, 'A One', 'Out', t - 20e3));
  for (let i = 0; i < 8; i++) { await wire.pass(); t += 1; }
  const top = wire.snapshot().items[0];
  assert.deepEqual([top.change, top.from, top.status, top.game.opp, top.game.id], ['status', 'Questionable', 'Out', 'vs NYG', '9']);
  assert.ok(top.seenAt - top.at >= 20e3 && top.seenAt - top.at < 21e3); assert.equal(wire.snapshot().items.length, 2);
  wire.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test('the page answers the stream, not a clock', () => { const js = fs.readFileSync(new URL('../web/news/news.js', import.meta.url), 'utf8'); assert.ok(!/setInterval|Math\.random/.test(js)); });
