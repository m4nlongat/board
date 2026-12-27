// SportsGameOdds feed (api.sportsgameodds.com v2) — the primary odds source. Reads env SPORTSGAMEODDS_API_KEY.
// Pulls full-game moneyline / spread / total per bookmaker for NFL, NCAAF, MLB, NHL, mapped to board book keys.
// Each book line carries two times: seenAt (this server last received the price, i.e. it is current as of then) and
// changedAt (the book's own lastUpdatedAt, when the price last moved). Freshness is judged on seenAt; a price that has
// not moved for an hour but was confirmed 4 s ago is current, not stale.
// Polling: a league with games polls every SGO_POLL_MS (default 4 s); a league with none (MLB in December) every 2 min.
// 429/5xx back off per league (doubling, capped at 2 min). The websocket stream (/v2/stream/events, AllStar plans) is
// probed once at start and reported in health().stream. No-op without a key; errors never break the board.
import { feedLines } from './match.js';

const BASE = 'https://api.sportsgameodds.com/v2';
const LEAGUES = { nfl: 'NFL', ncaaf: 'NCAAF', mlb: 'MLB', nhl: 'NHL' };
const BOOKS = { draftkings: 'dk', fanduel: 'fd', betmgm: 'mgm', caesars: 'czr', pinnacle: 'pin', circa: 'circa', bet365: 'bet365', betonline: 'betonline', bovada: 'bovada', novig: 'novig', thescorebet: 'thescore', hardrockbet: 'hardrock', betrivers: 'betrivers', fanatics: 'fanatics', lowvig: 'lowvig', mybookie: 'mybookie', betus: 'betus', kalshi: 'kalshi', polymarket: 'polymarket', unibet: 'unibet', bookmakereu: 'bookmaker', ballybet: 'ballybet', betrsportsbook: 'betr', betparx: 'betparx', fliff: 'fliff', prophetexchange: 'prophetx', espnbet: 'espnbet' };
const ODD_IDS = ['points-home-game-ml-home', 'points-away-game-ml-away', 'points-home-game-sp-home', 'points-away-game-sp-away', 'points-all-game-ou-over', 'points-all-game-ou-under'];
const EMPTY_MS = 120_000, MAX_BACKOFF_MS = 120_000;
// A bookmaker SGO returns that has no short code above is kept under its own id (lowercased, [a-z0-9_-]) instead of dropped, and counted in health().unmapped.
const slug = (id) => String(id).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 47);
const num = (v) => { const x = Number(v); return v !== '' && v != null && Number.isFinite(x) ? x : null; };

export function createSgo({ apiKey, pollMs = 4000, log = () => {}, onUpdate = () => {} } = {}) {
  const enabled = !!apiKey;
  const bySport = new Map();   // sport -> [{ home, away, homeShort, awayShort, start, live, books }]
  const status = { enabled, lastOk: {}, lastErr: null, errors: {}, events: {}, stream: null, latencyMs: null, nextAt: {}, backoff: {} };
  const unmapped = {};   // bookmaker id -> quotes seen, for books with no short code in BOOKS
  const timers = {}; let stopped = false;

  async function api(path, params) {
    const u = new URL(BASE + path); for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
    const t0 = Date.now();
    const r = await fetch(u, { headers: { 'x-api-key': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) { const e = new Error(`${path} -> ${r.status}`); e.status = r.status; e.retryAfter = Number(r.headers.get('retry-after')) || 0; throw e; }
    const body = await r.json(); if (path === '/events') status.latencyMs = Date.now() - t0;
    return body;
  }
  function parse(ev, seenAt) {
    if (ev.status?.completed || ev.status?.cancelled || ev.status?.ended) return null;
    const H = ev.teams?.home?.names || {}, A = ev.teams?.away?.names || {};
    if (!H.long || !A.long) return null;
    const o = ev.odds || {}, books = {};
    const b = (bk) => (books[bk] ||= { ml: [null, null], s: null, so: [null, null], t: null, to: [null, null], changedAt: 0, seenAt, src: 'SportsGameOdds' });
    const each = (id, fn) => { for (const [bm, d] of Object.entries(o[id]?.byBookmaker || {})) { if (d.available === false) continue; const bk = BOOKS[bm] || slug(bm); if (!BOOKS[bm]) unmapped[bm] = (unmapped[bm] || 0) + 1; const odds = num(d.odds); if (odds == null) continue; const x = b(bk); fn(x, d, odds); const at = Date.parse(d.lastUpdatedAt); if (at > x.changedAt) x.changedAt = at; } };
    each(ODD_IDS[0], (x, d, p) => { x.ml[0] = p; });
    each(ODD_IDS[1], (x, d, p) => { x.ml[1] = p; });
    each(ODD_IDS[2], (x, d, p) => { x.so[0] = p; if (num(d.spread) != null) x.s = num(d.spread); });
    each(ODD_IDS[3], (x, d, p) => { x.so[1] = p; if (x.s == null && num(d.spread) != null) x.s = -num(d.spread); });
    each(ODD_IDS[4], (x, d, p) => { x.to[0] = p; if (num(d.overUnder) != null) x.t = num(d.overUnder); });
    each(ODD_IDS[5], (x, d, p) => { x.to[1] = p; if (x.t == null) x.t = num(d.overUnder); });
    for (const [k, L] of Object.entries(books)) {
      if (L.so[0] == null || L.so[1] == null) { L.s = null; L.so = [null, null]; }   // half a market is not a market
      if (L.to[0] == null || L.to[1] == null) { L.t = null; L.to = [null, null]; }
      if (L.ml[0] == null || L.ml[1] == null) L.ml = [null, null];
      if (L.ml[0] == null && L.s == null && L.t == null) delete books[k];
      else L.at = seenAt;
    }
    return Object.keys(books).length ? { home: H.long, away: A.long, homeShort: H.short, awayShort: A.short, start: ev.status?.startsAt, live: !!ev.status?.live, books } : null;
  }
  async function pollSport(sport) {
    let next = pollMs;
    try {
      const list = []; let cursor;
      for (let page = 0; page < 5; page++) {
        const j = await api('/events', { leagueID: LEAGUES[sport], oddsAvailable: 'true', finalized: 'false', limit: 100, oddIDs: ODD_IDS.join(','), ...(cursor ? { cursor } : {}) });
        const seenAt = Date.now();
        for (const ev of j.data || []) { const g = parse(ev, seenAt); if (g) list.push(g); }
        cursor = j.nextCursor; if (!cursor) break;
      }
      bySport.set(sport, list); try { onUpdate(sport); } catch {}
      status.lastOk[sport] = Date.now(); status.events[sport] = list.length; status.errors[sport] = null; status.backoff[sport] = 0;
      if (!list.length) next = EMPTY_MS;
    } catch (err) {
      status.lastErr = `${sport}: ${err.message}`; status.errors[sport] = err.message; log(`sgo ${sport}: ${err.message}`);
      const b = status.backoff[sport] = Math.min(MAX_BACKOFF_MS, Math.max(pollMs, (status.backoff[sport] || pollMs) * 2));
      next = Math.max(b, (err.retryAfter || 0) * 1000);
    }
    return next;
  }
  async function probeStream() {
    try { await api('/stream/events', { feed: 'events:live' }); status.stream = 'available (not wired; polling)'; }
    catch (e) { status.stream = e.status === 403 ? 'not enabled for this key (needs AllStar plan); polling REST' : `probe failed: ${e.message}`; }
    log(`sgo stream: ${status.stream}`);
  }
  const linesFor = (sport, home, away, homeShort, awayShort, start) => feedLines(bySport.get(sport) || [], { sport, home, away, homeShort, awayShort, start });
  function start() {
    if (!enabled || stopped || Object.keys(timers).length) return;
    probeStream();
    for (const sport of Object.keys(LEAGUES)) {
      const loop = async () => { const wait = await pollSport(sport); if (stopped) return; status.nextAt[sport] = Date.now() + wait; timers[sport] = setTimeout(loop, wait); timers[sport].unref?.(); };
      timers[sport] = setTimeout(loop, 0);
    }
    log(`sgo feed started (REST every ${pollMs / 1000}s per league with games, ${EMPTY_MS / 1000}s without)`);
  }
  // Newest confirmation across leagues: how current the cached prices are, apart from how fast one request is.
  const newestAt = () => Math.max(0, ...Object.values(status.lastOk)) || null;
  const health = () => ({ enabled, unmapped, latencyMs: status.latencyMs, newestAt: newestAt(), pollMs, emptyPollMs: EMPTY_MS, mode: 'poll', lastErr: Object.values(status.errors).find(Boolean) || null, errors: status.errors, events: status.events, lastOk: status.lastOk, nextAt: status.nextAt, stream: status.stream, ...(enabled ? {} : { note: 'SPORTSGAMEODDS_API_KEY not set' }) });
  const close = () => { stopped = true; for (const t of Object.values(timers)) clearTimeout(t); };
  return { start, linesFor, health, close, enabled, maxAgeMs: 60_000, delayMs: 0 };
}
