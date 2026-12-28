// The live strip's server side. The games below are made up for the test; nothing here reaches a page.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { createLive, scoreEvent } from '../lib/live.js';

const T0 = Date.parse('2026-12-28T21:00:00Z');
const game = (o = {}) => ({ id: '1', start: new Date(T0 - 60 * 60e3).toISOString(), state: 'in', clock: 'Q3 8:10', home: { abbr: 'VT', name: 'Virginia Tech', score: 12 }, away: { abbr: 'ARMY', name: 'Army', score: 27 }, poss: 'away', sit: '1st & 10', last: '', ...o });
function rig(first) { let t = T0, rows = first, pokes = 0; const live = createLive({ engines: { ncaaf: { live: () => rows, poke: async () => { pokes++; } } }, now: () => t, timer: false }); return { live, set: (r) => { rows = r; }, step: (ms) => { t += ms; live.tick(); }, pokes: () => pokes }; }

test('a score change is named the way a fan would say it', () => {
  assert.equal(scoreEvent('nfl', 'home', 6).label, 'Touchdown'); assert.equal(scoreEvent('ncaaf', 'away', 3).label, 'Field goal');
  assert.equal(scoreEvent('nfl', 'home', 1).label, 'Extra point'); assert.equal(scoreEvent('nfl', 'home', 2).label, 'Two points');
  assert.equal(scoreEvent('nhl', 'away', 1).label, 'Goal'); assert.equal(scoreEvent('mlb', 'home', 1).label, 'Run'); assert.equal(scoreEvent('mlb', 'home', 3).label, '3 runs');
  assert.equal(scoreEvent('nfl', 'home', 0), null); assert.equal(scoreEvent('nfl', 'home', -6), null, 'a score taken off the board is not an event');
});

test('a touchdown is attached to the row and dropped after 45 seconds', () => {
  const r = rig([game()]); r.step(0);
  assert.equal(r.live.rows()[0].ev, null, 'the first sighting of a game is not an event');
  r.set([game({ away: { abbr: 'ARMY', name: 'Army', score: 33 } })]); r.step(1000);
  const ev = r.live.rows()[0].ev; assert.deepEqual([ev.label, ev.team, ev.delta, ev.side], ['Touchdown', 'ARMY', 6, 'away']);
  r.step(44000); assert.ok(r.live.rows()[0].ev, 'still shown inside the window');
  r.step(2000); assert.equal(r.live.rows()[0].ev, null);
});

test('only what changed moves the revision', () => {
  const r = rig([game()]); r.step(0); const rev = r.live.snapshot().rev;
  r.step(1000); r.step(1000); assert.equal(r.live.snapshot().rev, rev, 'nothing changed, nothing sent');
  r.set([game({ clock: 'Q3 8:02' })]); r.step(1000); assert.equal(r.live.snapshot().rev, rev + 1);
});

test('what earns a place: on now, starting within the hour, or just ended after being seen live', () => {
  const soon = game({ id: '2', state: 'pre', start: new Date(T0 + 30 * 60e3).toISOString() }), far = game({ id: '3', state: 'pre', start: new Date(T0 + 3 * 3600e3).toISOString() }), old = game({ id: '4', state: 'post' });
  const r = rig([game(), soon, far, old]); r.step(0);
  assert.deepEqual(r.live.rows().map((x) => x.key).sort(), ['ncaaf-1', 'ncaaf-2'], 'a final never seen live and a game hours away stay off');
  r.set([game({ state: 'post' }), soon]); r.step(1000); assert.ok(r.live.rows().some((x) => x.key === 'ncaaf-1' && x.state === 'post'), 'the final stays for a while');
  r.step(21 * 60e3); assert.ok(!r.live.rows().some((x) => x.key === 'ncaaf-1'), 'and leaves after twenty minutes');
});

test('nobody watching, nobody asked: the scoreboard is only polled faster for a viewer', () => {
  const r = rig([game()]); r.step(0); r.step(4000); r.step(4000); assert.equal(r.pokes(), 0);
});

test('the strip in the browser answers the stream, not a clock', () => {
  const js = fs.readFileSync(new URL('../web/ui/live.js', import.meta.url), 'utf8');
  assert.ok(!/setInterval|Math\.random/.test(js)); assert.ok(js.includes("/api/live/stream"));
});

test('each game is one slim pill on one line: the clock, both teams, where the ball is', () => {
  const js = fs.readFileSync(new URL('../web/ui/live.js', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../web/ui/live.css', import.meta.url), 'utf8');
  assert.match(js, /<span class="lv-c">\$\{top\(r\)\}<\/span>\$\{team\(r, 'away'\)\}\$\{team\(r, 'home'\)\}<span class="lv-x">/);
  assert.ok(js.includes("el.title = r.last || ''"));
  assert.match(css, /#lvr\{[^}]*height:40px/); assert.match(css, /#lvr \.lv\{[^}]*height:28px/);
  assert.match(css, /#lvr::before\{content:"Next"/); assert.match(css, /html\.has-live #lvr::before\{content:"Live"/);
});
