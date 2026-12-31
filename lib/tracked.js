// The Bets page (/bets): every bet this device tracks, all sports together, and grading for player bets.
// Games grade themselves inside each sport's engine (lib/bets.js autoSettle); a player bet is graded here from his ESPN game log.
// Serves GET /bets, its script and styles, and GET /api/mybets. Saving and editing stay on /{sport}/api/bets.
// Each leg also keeps what its row is drawn with: the two teams' short names and marks, and a player's picture.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { json, html, send, MIME } from './http.js';
import { gradeTicket } from './bets.js';
import { noteQuote } from './betprice.js';

const SPORTS = ['nfl', 'ncaaf', 'nhl', 'mlb'], DONE_AFTER = 4 * 3600e3, EVERY = 10 * 60e3;
// A finished number against the line.
export function gradeProp(leg, got) {
  if (!got) return null; if (got.out) return { state: 'void' };
  const d = got.v - Number(leg.line); if (!Number.isFinite(d)) return null;
  return { state: d === 0 ? 'push' : (d > 0) === (leg.side === 'over') ? 'won' : 'lost', got: got.v };
}
const OK_LOGO = /^https:\/\/(?:a\.espncdn\.com\/i\/|assets\.nhle\.com\/)[\w./-]+$/, OK_FACE = /^https:\/\/a\.espncdn\.com\/combiner\/i\?img=\/i\/headshots\/[\w./-]+&w=\d+&h=\d+$/, RECENT = 3 * 864e5;
export function createTracked({ store, form, ui, root, ownerPath, marks = null, quote = null, now = () => Date.now(), log = console.error }) {
  const all = store.get('bets', {}), aliases = store.get('aliases', {});
  // What a row is drawn with: both teams' short names and marks, kept on the leg so a settled bet still shows them once
  // its game has left the boards. marks(sport, leg) reads them off the boards; they are never taken from the device.
  function dress(sport, b) {
    let touched = false;
    for (const l of b.legs) {
      if (l.ha || !marks) continue; const t = Date.parse(l.start || ''); if (Number.isFinite(t) && t < now() - RECENT) continue;
      let m = null; try { m = marks(sport, l); } catch { /* the boards are not up yet */ }
      if (!m || typeof m.ha !== 'string' || typeof m.aa !== 'string' || !m.ha || !m.aa) continue;
      l.ha = m.ha.slice(0, 6); l.aa = m.aa.slice(0, 6); if (OK_LOGO.test(m.hl || '')) l.hl = m.hl; if (OK_LOGO.test(m.al || '')) l.al = m.al; touched = true;
    }
    return touched;
  }
  // Football and baseball let two devices share a log; hockey keeps one per device.
  const mine = (id) => {
    let touched = false;
    const out = SPORTS.flatMap((s) => { const dev = s === 'nhl' ? id : aliases[id] || id; return (all[s] || []).filter((b) => b.dev === dev).map((b) => { if (dress(s, b)) touched = true; const { dev: _, ...rest } = b; return { ...rest, sport: s, legs: b.status === 'open' && quote ? b.legs.map((l) => ({ ...l, q: quoteNow(s, b, l) })) : b.legs }; }); }).sort((a, b) => b.created - a.created);
    if (touched) store.save('bets'); return out;
  };
  // A player bet's picture and side, from the two rosters: asked once for each leg while the server runs.
  const asked = new Set();
  async function faces() {
    let touched = false; if (!form.face) return false;
    for (const sport of SPORTS) for (const b of all[sport] || []) for (const [i, l] of b.legs.entries()) {
      const k = `${b.id}:${i}`, t = Date.parse(l.start || ''); if (l.mkt !== 'prop' || l.img || asked.has(k) || !Number.isFinite(t) || t < now() - RECENT) continue; asked.add(k);
      const [away, home] = String(l.matchup).split(' @ '); if (!home) continue;
      try { const f = await form.face(sport, { home, away, name: l.name }); if (!f) continue; if (f.team === 'home' || f.team === 'away') { l.team = f.team; touched = true; } if (OK_FACE.test(f.img || '')) { l.img = f.img; touched = true; } } catch (e) { log(`tracked ${sport}: ${e.message}`); }
    }
    return touched;
  }

  // Where an open leg's price is now (its book's price and the fair chance at its number), never stored as such.
  const quoteNow = (sport, b, l) => { try { return quote(sport, l, l.book || b.book) || null; } catch { return null; } };
  // Each open leg keeps a short record of its price since it was tracked: what the chart in the bet's detail draws.
  function prices() {
    let touched = false; if (!quote) return false;
    for (const sport of SPORTS) for (const b of all[sport] || []) {
      if (b.status !== 'open') continue;
      for (const l of b.legs) {
        if (l.state && l.state !== 'open') continue;
        const start = { t: Date.parse(b.placed || '') || b.created, odds: b.legs.length > 1 ? l.odds : b.odds, line: l.line, p: l.p ?? null };
        if (noteQuote(l, quoteNow(sport, b, l), now(), start)) touched = true;
      }
    }
    return touched;
  }

  let running = null, last = 0;
  async function sweep() {
    last = now(); let touched = prices();
    for (const sport of SPORTS) for (const b of all[sport] || []) {
      if (b.status !== 'open') continue;
      const due = b.legs.filter((l) => l.mkt === 'prop' && l.state === 'open' && Date.parse(l.start || '') + DONE_AFTER < now()); if (!due.length) continue;
      const got = new Map();
      for (const l of due) { const [away, home] = String(l.matchup).split(' @ '); if (!home) continue; try { got.set(l, await form.result(sport, { home, away, name: l.name, stat: l.stat, start: l.start })); } catch (e) { log(`tracked ${sport}: ${e.message}`); } }
      if (gradeTicket(b, (l) => (got.has(l) ? gradeProp(l, got.get(l)) : null))) touched = true;
    }
    if (await faces()) touched = true;
    if (touched) store.save('bets'); return touched;
  }
  const kick = () => (running ||= sweep().catch((e) => log(`tracked: ${e.message}`)).finally(() => { running = null; }));
  let timer = null; const start = () => { timer = setInterval(kick, EVERY); timer.unref?.(); };

  const files = { 'bets.js': 'web/bets/bets.js', 'bets.css': 'web/bets/bets.css', 'add.js': 'web/bets/add.js', 'grade.js': 'lib/grade.js', 'stats.js': 'lib/betstats.js' };
  async function handle(req, res, ctx) {
    const p = ctx.url.pathname; let m;
    if (p === '/api/mybets') { if (now() - last > 60e3) kick(); return json(req, res, 200, { now: now(), bets: mine(ctx.deviceId) }), true; }
    if (p === '/bets' || p === '/bets/') {
      const [page, ...ss] = await Promise.all([fsp.readFile(path.join(root, 'web/bets/index.html'), 'utf8'), ...Object.values(files).map((f) => fsp.stat(path.join(root, f)))]);
      const v = ss.map((x) => Math.round(x.mtimeMs).toString(36)).join('');
      return html(req, res, 200, ui.dress(page, 'bets', { admin: ctx.owner && ownerPath ? `/owner-${ownerPath}` : '' }).replace(/(\/bets\/bets\.(?:js|css))"/g, `$1?v=${v}"`)), true;
    }
    if ((m = p.match(/^\/bets\/(bets\.js|bets\.css|add\.js|grade\.js|stats\.js)$/))) { send(req, res, 200, await fsp.readFile(path.join(root, files[m[1]]), 'utf8'), m[1].endsWith('.js') ? MIME['.js'] : MIME['.css'], { 'Cache-Control': 'no-cache' }); return true; }
    return false;
  }
  return { handle, mine, sweep, faces, prices, start, close: () => clearInterval(timer) };
}
