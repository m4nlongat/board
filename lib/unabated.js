// Unabated odds feed (data.unabated.com). Reads the key from env UNABATED_API_KEY and polls
// /market/{league}/straight/odds per league (full-game moneyline / spread / total, pregame and live),
// mapped to board book keys. Free tier: one odds request per 5 s per key across all endpoints, so every request goes
// through one queue spaced GAP_MS apart. Unabated declares a 15 s delay, so prices count as current as of seenAt - 15 s.
// A league that errors (MLB in the off-season answers "Unexpected error") or returns nothing is retried on a growing
// interval (up to 10 min) instead of every cycle; a 429 pushes the whole queue back. No-op without a key.
import { feedLines } from './match.js';

const BASE = process.env.UNABATED_API_BASE_URL || 'https://data.unabated.com';
const LEAGUES = { nfl: 'nfl', ncaaf: 'cfb', mlb: 'mlb', nhl: 'nhl' };       // board sport -> Unabated league name
const SOURCES = { 1: 'dk', 2: 'fd', 4: 'mgm', 20: 'czr', 36: 'thescore', 89: 'novig' }; // Unabated marketSourceId -> board book key
const GAP_MS = 5500, DELAY_MS = 15_000, MAX_IDLE_MS = 10 * 60_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createUnabated({ apiKey, pollMs = 30_000, log = () => {}, onUpdate = () => {} } = {}) {
  const enabled = !!apiKey;
  const bySport = new Map();   // sport -> [{ home, away, start, live, books }]
  const teams = new Map();     // sport -> { at, byId }
  const status = { enabled, lastOk: {}, lastErr: null, errors: {}, events: {}, lastUpdated: {}, latencyMs: null, skipUntil: {}, idle: {} };
  let timer = null, running = false, stopped = false, lastReq = 0, holdUntil = 0;

  async function api(path) {
    const wait = Math.max(lastReq + GAP_MS, holdUntil) - Date.now(); if (wait > 0) await sleep(wait);
    lastReq = Date.now();
    const r = await fetch(`${BASE}${path}`, { headers: { 'X-Api-Key': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(60_000) });   // the NFL odds body can take ~20 s
    if (r.status === 429) { holdUntil = Date.now() + Math.max(GAP_MS * 3, (Number(r.headers.get('retry-after')) || 0) * 1000); }
    if (!r.ok) { const e = new Error(`${path} -> ${r.status}`); e.status = r.status; throw e; }
    const j = await r.json(); if (/\/odds$/.test(path)) status.latencyMs = Date.now() - lastReq; if (j.success === false) throw new Error(`${path}: ${(j.messages || []).join('; ') || 'unsuccessful'}`);
    return j;
  }
  async function loadTeams(sport) {
    const cur = teams.get(sport); if (cur && Date.now() - cur.at < 6 * 3600e3) return cur.byId;
    let j; try { j = await api(`/market/${LEAGUES[sport]}/straight/teams`); } catch (e) { if (e.status === 429) throw e; j = await api(`/team/${LEAGUES[sport]}`); }   // fall back to the league roster
    const byId = {}; for (const t of Object.values(j.data || {})) byId[t.id] = t.name;
    teams.set(sport, { at: Date.now(), byId }); return byId;
  }
  function parse(j, byId, seenAt) {
    const out = new Map();
    const game = Object.values(j.data?.odds || {})[0]?.periodTypes?.game; if (!game) return [];
    // Pregame first, then live: a live price for the same book replaces its pregame price, never the other way round.
    for (const phase of ['pregame', 'live']) for (const e of Object.values(game[phase] || {})) {
      if (![1, 2, 3].includes(e.betTypeId) || !/:bst0:pt1:pid0:/.test(e.key || '') || e.statusId > 2) continue;
      const home = byId[e.eventTeams?.[1]?.teamId], away = byId[e.eventTeams?.[0]?.teamId]; if (!home || !away) continue;
      const k = `${home}@${away}`;
      let g = out.get(k); if (!g) out.set(k, g = { home, away, start: e.eventStart, live: false, books: {}, liveBooks: new Set() });
      if (e.isLive) g.live = true;
      for (const side of Object.values(e.sides || {})) for (const [srcId, l] of Object.entries(side.marketSourceLines || {})) {
        const bk = SOURCES[srcId]; if (!bk || l.disabled || l.statusId !== 1 || !Number.isFinite(l.price)) continue;
        if (!e.isLive && g.liveBooks.has(bk)) continue;
        if (e.isLive && !g.liveBooks.has(bk)) { g.liveBooks.add(bk); delete g.books[bk]; }
        const b = (g.books[bk] ||= { ml: [null, null], s: null, so: [null, null], t: null, to: [null, null], seenAt, at: seenAt - DELAY_MS, src: 'Unabated' });
        const i = side.sideIndex; if (i !== 0 && i !== 1) continue;
        if (e.betTypeId === 1) b.ml[1 - i] = l.price;                      // board order: [home, away]; Unabated side 1 = home
        else if (e.betTypeId === 2 && Number.isFinite(l.points)) { b.so[1 - i] = l.price; if (i === 1) b.s = l.points; else if (b.s == null) b.s = -l.points; }
        else if (e.betTypeId === 3 && Number.isFinite(l.points)) { b.to[i] = l.price; b.t = l.points; }   // side 0 = over, 1 = under
      }
    }
    return [...out.values()].map(({ liveBooks, ...g }) => g).filter((g) => Object.keys(g.books).length);
  }
  async function pollSport(sport) {
    if (Date.now() < (status.skipUntil[sport] || 0)) return;
    try {
      const byId = await loadTeams(sport);
      const j = await api(`/market/${LEAGUES[sport]}/straight/odds`);
      const list = parse(j, byId, Date.now());
      bySport.set(sport, list); try { onUpdate(sport); } catch {}
      status.lastOk[sport] = Date.now(); status.events[sport] = list.length; status.lastUpdated[sport] = Date.parse(j.data?.lastUpdated) || null; status.errors[sport] = null;
      status.idle[sport] = list.length ? 0 : Math.min(MAX_IDLE_MS, Math.max(pollMs, (status.idle[sport] || 0) * 2 || pollMs * 2));
    } catch (err) {
      status.lastErr = `${sport}: ${err.message}`; status.errors[sport] = err.message; log(`unabated ${sport}: ${err.message}`);
      if (err.status !== 429) status.idle[sport] = Math.min(MAX_IDLE_MS, Math.max(pollMs, (status.idle[sport] || 0) * 2 || pollMs * 2));
    }
    if (status.idle[sport]) status.skipUntil[sport] = Date.now() + status.idle[sport];
  }
  async function cycle() {
    if (running) return; running = true;
    try { for (const s of Object.keys(LEAGUES)) { if (stopped) return; await pollSport(s); } } finally { running = false; }
  }
  const linesFor = (sport, home, away, homeShort, awayShort, start) => feedLines(bySport.get(sport) || [], { sport, home, away, homeShort, awayShort, start });
  function start() {
    if (!enabled || timer) return;
    const loop = async () => { await cycle().catch(() => {}); if (!stopped) { timer = setTimeout(loop, pollMs); timer.unref?.(); } };
    loop(); log(`unabated feed started (${Object.values(LEAGUES).join(',')}, one request per ${GAP_MS / 1000}s)`);
  }
  const newestAt = () => Math.max(0, ...Object.values(status.lastOk)) - DELAY_MS || null;
  const health = () => ({ enabled, holdUntil, latencyMs: status.latencyMs, newestAt: Object.keys(status.lastOk).length ? newestAt() : null, pollMs, delaySec: DELAY_MS / 1000, mode: 'poll', lastErr: Object.values(status.errors).find(Boolean) || null, errors: status.errors, events: status.events, lastOk: status.lastOk, lastUpdated: status.lastUpdated, skipUntil: status.skipUntil, ...(enabled ? {} : { note: 'UNABATED_API_KEY not set' }) });
  const close = () => { stopped = true; clearTimeout(timer); };
  // A cycle is up to 4 leagues x 2 requests x 5.5 s plus the pause, so prices older than ~2.5 min mean the feed stalled.
  return { start, linesFor, health, close, enabled, maxAgeMs: pollMs + 8 * GAP_MS + 90_000, delayMs: DELAY_MS };
}
