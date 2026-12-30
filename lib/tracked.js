// The Bets page (/bets): every bet this device tracks, all sports together, and grading for player bets.
// Games grade themselves inside each sport's engine (lib/bets.js autoSettle); a player bet is graded here from his ESPN game log.
// Serves GET /bets, its script and styles, and GET /api/mybets. Saving and editing stay on /{sport}/api/bets.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { json, html, send, MIME } from './http.js';
import { gradeTicket } from './bets.js';

const SPORTS = ['nfl', 'ncaaf', 'nhl', 'mlb'], DONE_AFTER = 4 * 3600e3, EVERY = 10 * 60e3;
// A finished number against the line.
export function gradeProp(leg, got) {
  if (!got) return null; if (got.out) return { state: 'void' };
  const d = got.v - Number(leg.line); if (!Number.isFinite(d)) return null;
  return { state: d === 0 ? 'push' : (d > 0) === (leg.side === 'over') ? 'won' : 'lost', got: got.v };
}
export function createTracked({ store, form, ui, root, ownerPath, now = () => Date.now(), log = console.error }) {
  const all = store.get('bets', {}), aliases = store.get('aliases', {});
  // Football and baseball let two devices share a log; hockey keeps one per device.
  const mine = (id) => SPORTS.flatMap((s) => { const dev = s === 'nhl' ? id : aliases[id] || id; return (all[s] || []).filter((b) => b.dev === dev).map(({ dev: _, ...b }) => ({ ...b, sport: s })); }).sort((a, b) => b.created - a.created);

  let running = null, last = 0;
  async function sweep() {
    last = now(); let touched = false;
    for (const sport of SPORTS) for (const b of all[sport] || []) {
      if (b.status !== 'open') continue;
      const due = b.legs.filter((l) => l.mkt === 'prop' && l.state === 'open' && Date.parse(l.start || '') + DONE_AFTER < now()); if (!due.length) continue;
      const got = new Map();
      for (const l of due) { const [away, home] = String(l.matchup).split(' @ '); if (!home) continue; try { got.set(l, await form.result(sport, { home, away, name: l.name, stat: l.stat, start: l.start })); } catch (e) { log(`tracked ${sport}: ${e.message}`); } }
      if (gradeTicket(b, (l) => (got.has(l) ? gradeProp(l, got.get(l)) : null))) touched = true;
    }
    if (touched) store.save('bets'); return touched;
  }
  const kick = () => (running ||= sweep().catch((e) => log(`tracked: ${e.message}`)).finally(() => { running = null; }));
  let timer = null; const start = () => { timer = setInterval(kick, EVERY); timer.unref?.(); };

  const files = { 'bets.js': 'web/bets/bets.js', 'bets.css': 'web/bets/bets.css', 'add.js': 'web/bets/add.js', 'grade.js': 'lib/grade.js' };
  async function handle(req, res, ctx) {
    const p = ctx.url.pathname; let m;
    if (p === '/api/mybets') { if (now() - last > 60e3) kick(); return json(req, res, 200, { now: now(), bets: mine(ctx.deviceId) }), true; }
    if (p === '/bets' || p === '/bets/') {
      const [page, ...ss] = await Promise.all([fsp.readFile(path.join(root, 'web/bets/index.html'), 'utf8'), ...Object.values(files).map((f) => fsp.stat(path.join(root, f)))]);
      const v = ss.map((x) => Math.round(x.mtimeMs).toString(36)).join('');
      return html(req, res, 200, ui.dress(page, 'bets', { admin: ctx.owner && ownerPath ? `/owner-${ownerPath}` : '' }).replace(/(\/bets\/bets\.(?:js|css))"/g, `$1?v=${v}"`)), true;
    }
    if ((m = p.match(/^\/bets\/(bets\.js|bets\.css|add\.js|grade\.js)$/))) { send(req, res, 200, await fsp.readFile(path.join(root, files[m[1]]), 'utf8'), m[1].endsWith('.js') ? MIME['.js'] : MIME['.css'], { 'Cache-Control': 'no-cache' }); return true; }
    return false;
  }
  return { handle, mine, sweep, start, close: () => clearInterval(timer) };
}
