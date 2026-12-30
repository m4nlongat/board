// Tickets ("My bets"): per identity (device log), per sport. GET list, POST new, PATCH status, DELETE, CSV export,
// automatic grading from final scores, and a change hook so the sport engine can push `bets` over SSE.
import crypto from 'node:crypto';
import { json, text, readBody } from './http.js';

const STATUSES = new Set(['open', 'won', 'lost', 'push', 'void']);
const MARKETS = new Set(['ml', 's', 't', 'rl', 'f5', 'tt', 'h1s', 'h1t', 'prop']);
const SIDES = new Set(['away', 'home', 'over', 'under']);
const round2 = (n) => Math.round(n * 100) / 100;
const dec = (o) => (o > 0 ? 1 + o / 100 : 1 + 100 / -o);
const err = (m, status = 400) => Object.assign(new Error(m), { status });

export function settle(b, status) {
  b.status = status; b.settled = status === 'open' ? null : Date.now();
  if (status === 'won') { const legs = b.legs.filter((l) => l.state !== 'push' && l.state !== 'void'); const mult = legs.length && !(b.fixed && legs.length === b.legs.length) ? legs.reduce((m, l) => m * dec(Number(l.odds) || -110), 1) : dec(Number(b.odds) || -110); b.net = round2(b.stake * (mult - 1)); }
  else if (status === 'lost') b.net = -Number(b.stake);
  else b.net = 0;
  if (status === 'open') for (const l of b.legs) l.state = 'open';
}
// Grades each open leg with settler(leg) -> { state, final? }, the bare word 'won' | 'lost' | 'push' | 'void', or null (not
// known yet), and closes the ticket: one lost leg loses it at once, otherwise it waits for every leg. True when it changed.
export function gradeTicket(b, settler) {
  if (b.status !== 'open') return false; let changed = false;
  for (const l of b.legs) { if (l.state && l.state !== 'open') continue; const got = settler(l), r = typeof got === 'string' ? { state: got } : got; if (!r?.state) continue; l.state = r.state; if (r.final) l.final = r.final; if (r.got != null) l.got = r.got; changed = true; }
  const lost = b.legs.some((l) => l.state === 'lost');
  if (lost || b.legs.every((l) => l.state && l.state !== 'open')) { settle(b, lost ? 'lost' : b.legs.every((l) => l.state === 'push' || l.state === 'void') ? 'push' : 'won'); changed = true; }
  return changed;
}

export function createBets({ store, sport, onChange }) {
  const all = store.get('bets', {});           // { [sport]: Ticket[] }
  const list = () => (all[sport] ||= []);
  const mine = (log) => list().filter((b) => b.dev === log);
  const pub = ({ dev, ...b }) => b;

  function validate(body) {
    const stake = Number(body.stake);
    if (!(stake >= 0.01)) throw err('Enter a stake of at least 0.01.');
    if (!Array.isArray(body.legs) || !body.legs.length) throw err('A ticket needs at least one selection.');
    const legs = body.legs.map((l) => {
      if (!l || typeof l !== 'object') throw err('Bad selection.');
      const gid = String(l.gid ?? l.pk ?? l.id ?? '').trim(); if (!gid) throw err('Selection is missing its game.');
      const mkt = String(l.mkt || 'ml'); if (!MARKETS.has(mkt)) throw err('Unknown market.');
      const side = String(l.side || ''); if (!SIDES.has(side)) throw err('Unknown side.');
      const lo = Number(l.odds); const line = l.line == null || l.line === '' ? null : Number(l.line);
      const leg = { gid, mkt, side, line: Number.isFinite(line) ? line : null, odds: Number.isFinite(lo) && Math.abs(lo) >= 100 ? Math.round(lo) : -110, book: typeof l.book === 'string' ? l.book.slice(0, 24) : '', live: !!l.live, entry_snapshot_id: typeof l.entry_snapshot_id === 'string' ? l.entry_snapshot_id.slice(0, 80) : null, label: String(l.label || '').slice(0, 80), matchup: String(l.matchup || '').slice(0, 90), start: typeof l.start === 'string' ? l.start : null, state: 'open' };
      if (mkt === 'prop') {
        leg.stat = String(l.stat || '').slice(0, 60); leg.name = String(l.name || '').slice(0, 60); leg.who = String(l.who || '').slice(0, 80);
        if (!leg.stat || !leg.name || leg.line == null || !['over', 'under'].includes(side)) throw err('A player bet needs the player, the stat, the number and over or under.');
      }
      if (l.team === 'home' || l.team === 'away') leg.team = l.team;
      const p = Number(l.p); if (l.p != null && p > 0 && p < 1) leg.p = Math.round(p * 1e4) / 1e4;   // the fair chance when it was taken: what the price is graded against
      if (typeof l.placed === 'string') leg.placed = l.placed;
      return leg;
    });
    let odds = Number(body.odds);
    if (!Number.isFinite(odds) || Math.abs(odds) < 100) { const mult = legs.reduce((m, l) => m * dec(l.odds), 1); odds = Math.round(mult >= 2 ? (mult - 1) * 100 : -100 / (mult - 1)); }
    const placed = body.placed && !isNaN(Date.parse(body.placed)) ? new Date(body.placed).toISOString() : null;
    const t = { book: String(body.book || '').slice(0, 40), stake: round2(stake), odds: Math.round(odds), legs, placed, note: String(body.note || '').slice(0, 200) };
    if (body.fixed === true && legs.length > 1 && Number.isFinite(Number(body.odds)) && Math.abs(Number(body.odds)) >= 100) t.fixed = true;   // one price for the whole ticket, as the slip printed it
    return t;
  }

  async function handle(req, res, ctx) {
    const { rest } = ctx; const log = ctx.logId || ctx.deviceId;
    if (rest === '/bets.csv') return text(req, res, 200, csv(mine(log)), { 'Content-Disposition': `attachment; filename="the-board-${sport}-bets.csv"` }), true;
    if (rest === '/bets') {
      if (req.method === 'GET') return json(req, res, 200, mine(log).map(pub)), true;
      if (req.method === 'POST') {
        let body; try { body = await readBody(req); } catch { return json(req, res, 400, { error: 'Invalid ticket.' }), true; }
        let t; try { t = validate(body); } catch (e) { return json(req, res, e.status || 400, { error: e.message }), true; }
        const b = { id: crypto.randomBytes(8).toString('hex'), dev: log, sport, created: Date.now(), status: 'open', settled: null, net: null, ...t };
        list().push(b); store.save('bets'); onChange?.(log);
        return json(req, res, 201, pub(b)), true;
      }
      return json(req, res, 405, { error: 'Method not allowed' }), true;
    }
    const m = rest.match(/^\/bets\/([A-Za-z0-9_-]+)$/);
    if (m) {
      const b = mine(log).find((x) => x.id === m[1]);
      if (!b) return json(req, res, 404, { error: 'Ticket not found.' }), true;
      if (req.method === 'PATCH' || req.method === 'POST') {
        let body; try { body = await readBody(req); } catch { return json(req, res, 400, { error: 'Invalid request.' }), true; }
        if (body.status != null) { const s = String(body.status); if (!STATUSES.has(s)) return json(req, res, 400, { error: 'Unknown result.' }), true; settle(b, s); }
        if (body.note != null) b.note = String(body.note).slice(0, 200);
        if (body.stake != null && Number(body.stake) >= 0.01) { b.stake = round2(Number(body.stake)); if (b.status !== 'open') settle(b, b.status); }
        store.save('bets'); onChange?.(log); return json(req, res, 200, pub(b)), true;
      }
      if (req.method === 'DELETE') { list().splice(list().indexOf(b), 1); store.save('bets'); onChange?.(log); return json(req, res, 200, { ok: true }), true; }
      if (req.method === 'GET') return json(req, res, 200, pub(b)), true;
      return json(req, res, 405, { error: 'Method not allowed' }), true;
    }
    return false;
  }
  function csv(rows) {
    const cols = ['id', 'placed', 'status', 'book', 'stake', 'odds', 'net', 'matchup', 'selection', 'market', 'side', 'line', 'legs', 'settled', 'note'];
    const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [cols.join(','), ...rows.map((b) => [b.id, b.placed || new Date(b.created).toISOString(), b.status, b.book, b.stake, b.odds, b.net ?? '', b.legs.map((l) => l.matchup).join(' / '), b.legs.map((l) => l.label).join(' / '), b.legs.map((l) => l.mkt).join('/'), b.legs.map((l) => l.side).join('/'), b.legs.map((l) => l.line ?? '').join('/'), b.legs.length, b.settled ? new Date(b.settled).toISOString() : '', b.note || ''].map(esc).join(','))].join('\n') + '\n';
  }
  // Grade open tickets from final games. settler(leg, game) -> { state: 'won'|'lost'|'push', final: {a,h} } | null (not final yet).
  function autoSettle(games, settler) {
    const touched = new Set();
    for (const b of list()) {
      const changed = gradeTicket(b, (l) => { const g = l.mkt === 'prop' ? null : games.get(String(l.gid)); return g ? settler(l, g) : null; });
      if (changed) touched.add(b.dev);
    }
    if (touched.size) { store.save('bets'); for (const d of touched) onChange?.(d); }
    return touched.size > 0;
  }
  return { handle, mine: (log) => mine(log).map(pub), all: () => list().map(pub), withOwner: () => list().map((b) => ({ ...pub(b), uid: b.dev })), autoSettle };
}
