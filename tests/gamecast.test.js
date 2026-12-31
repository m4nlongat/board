// The Live page's feed. The games below are made up for the test; nothing here reaches a page.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { football, baseball, readBoard, readGame } from '../lib/gamecast.js';

const side = (id) => (String(id) === '1' ? 'h' : String(id) === '2' ? 'a' : null);
const comp = { date: '2026-12-31T00:00Z', status: { type: { state: 'in', shortDetail: '4:40 - 3rd' } }, competitors: [{ homeAway: 'home', team: { id: '1', abbreviation: 'HOM' } }, { homeAway: 'away', team: { id: '2', abbreviation: 'AWY' } }] };

test('hockey: the home team attacks the same end in every period', () => {
  const shot = (id, period, team, x) => ({ id, period: { number: period }, clock: { displayValue: '10:00' }, team: { id: team }, type: { text: 'Shot' }, text: 'Shot', coordinate: { x, y: 5 }, awayScore: 0, homeScore: 0 });
  const plays = []; for (const [p, s] of [[1, 1], [2, -1], [3, 1]]) for (let i = 0; i < 6; i++) plays.push(shot(`${p}${i}`, p, i % 2 ? '1' : '2', (i % 2 ? 70 : -70) * s));
  const g = readGame('nhl', { header: { id: '9', competitions: [comp] }, plays });
  assert.equal(g.clock, 'P3 4:40'); assert.equal(g.plays.length, 18);
  for (const p of g.plays) assert.equal(Math.sign(p.x), p.t === 'h' ? 1 : -1, `${p.id} is at the right end`);
});

const down = (o) => ({ id: '1', type: { text: 'Rush' }, period: { number: 1 }, text: 'run', start: { team: { id: '1' }, yardLine: 40, distance: 10 }, end: { team: { id: '1' }, yardLine: 46 }, statYardage: 6, homeScore: 0, awayScore: 0, ...o });
test('football: plays go the way the offense is going, and a repeated play is drawn once', () => {
  const away = { start: { team: { id: '2' }, yardLine: 40, distance: 10 }, end: { team: { id: '2' }, yardLine: 34 } };
  const p = football({ drives: { previous: [{ plays: [down({}), down({ id: '2', ...away }), down({ id: '3', ...away, type: { text: 'Rushing Touchdown' }, scoringPlay: true }), down({ id: '4', type: { text: 'Pass Incompletion' } })] }], current: { plays: [down({ id: '4', type: { text: 'Pass Incompletion' } })] } } }, side);
  assert.deepEqual(p.map((x) => [x.k, x.x0, x.x1]), [['rush', 40, 46], ['rush', 40, 34], ['rush', 40, -3], ['inc', 40, 40]]);
});

test('baseball: the landing spot comes from the pitch that was hit, and the batter is named first', () => {
  const [p] = baseball({ plays: [{ id: 'b', type: { type: 'ball' }, hitCoordinate: { x: 80, y: 60 }, trajectory: 'F', pitchVelocity: 95, pitchType: { text: 'Sinker' } }, { id: 'r', type: { type: 'play-result' }, text: 'Doe homered to left.', alternativePlay: 'b', team: { id: '1' }, period: { type: 'Bottom', number: 3 }, participants: [{ type: 'pitcher', athlete: { id: 7 } }, { type: 'batter', athlete: { id: 8 } }] }] }, side);
  assert.deepEqual([p.k, p.x, p.y, p.mph, p.clk, p.who], ['hr', 80, 60, 95, 'Bot 3', ['8', '7']]);
});

test('scores: recent, on now and soon, nothing older or further off', () => {
  const now = Date.parse('2026-12-31T00:00Z'), ev = (id, h, state) => ({ id, date: new Date(now + h * 3600e3).toISOString(), status: { type: { state, shortDetail: '' } }, competitions: [comp] });
  assert.deepEqual(readBoard('nfl', { events: [ev(1, -90, 'post'), ev(2, -20, 'post'), ev(3, -1, 'in'), ev(4, 20, 'pre'), ev(5, 90, 'pre')] }, now).map((g) => g.id), ['2', '3', '4']);
});

test('the page asks for no outside file and moves nothing for someone who asked for less', () => {
  const css = fs.readFileSync(new URL('../web/live/cast.css', import.meta.url), 'utf8'), js = fs.readFileSync(new URL('../web/live/cast.js', import.meta.url), 'utf8'), page = fs.readFileSync(new URL('../web/live/index.html', import.meta.url), 'utf8');
  assert.match(css, /prefers-reduced-motion:reduce/); assert.match(js, /if \(g\.plays\.length && !still\(\)\)/); assert.doesNotMatch(page + css, /https?:/);
});
