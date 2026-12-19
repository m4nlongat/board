// SportsGameOdds feed (api.sportsgameodds.com v2) — the primary odds source. Reads env SPORTSGAMEODDS_API_KEY.
// Pulls full-game moneyline / spread / total per bookmaker for NFL, NCAAF, MLB, NHL, mapped to board book keys, with each
// book's own lastUpdatedAt. Polls REST every SGO_POLL_MS (default 4s per league, well inside the 300 req/min limit).
// The websocket stream (/v2/stream/events, AllStar plans) is probed once at start: when the key is allowed it is reported
// in health().stream; a key without it keeps polling. No-op without a key; errors never break the board.
const BASE = 'https://api.sportsgameodds.com/v2';
const LEAGUES = { nfl: 'NFL', ncaaf: 'NCAAF', mlb: 'MLB', nhl: 'NHL' };
const BOOKS = { draftkings: 'dk', fanduel: 'fd', betmgm: 'mgm', caesars: 'czr', pinnacle: 'pin', circa: 'circa', bet365: 'bet365', betonline: 'betonline', bovada: 'bovada', novig: 'novig', thescorebet: 'thescore', hardrockbet: 'hardrock', betrivers: 'betrivers', fanatics: 'fanatics', lowvig: 'lowvig', mybookie: 'mybookie', betus: 'betus', kalshi: 'kalshi', polymarket: 'polymarket', unibet: 'unibet', bookmakereu: 'bookmaker' };
const ODD_IDS = ['points-home-game-ml-home', 'points-away-game-ml-away', 'points-home-game-sp-home', 'points-away-game-sp-away', 'points-all-game-ou-over', 'points-all-game-ou-under'];
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const num = (v) => { const x = Number(v); return v !== '' && v != null && Number.isFinite(x) ? x : null; };

export function createSgo({ apiKey, pollMs = 4000, log = () => {}, onUpdate = () => {} } = {}) {
  const enabled = !!apiKey;
  const bySport = new Map();
  const status = { enabled, lastOk: {}, lastErr: null, events: {}, stream: null, latencyMs: null };
  let timer = null, stopped = false;

  async function api(path, params) {
    const u = new URL(BASE + path); for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
    const t0 = Date.now();
    const r = await fetch(u, { headers: { 'x-api-key': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) { const e = new Error(`${path} -> ${r.status}`); e.status = r.status; throw e; }
    const body = await r.json(); if (path === '/events') status.latencyMs = Date.now() - t0;
    return body;
  }
  function parse(ev) {
    if (ev.status?.completed || ev.status?.cancelled) return null;
    const home = ev.teams?.home?.names?.long, away = ev.teams?.away?.names?.long; if (!home || !away) return null;
    const o = ev.odds || {}, books = {};
    const b = (bk) => (books[bk] ||= { ml: [null, null], s: null, so: [null, null], t: null, to: [null, null], at: 0 });
    const each = (id, fn) => { for (const [bm, d] of Object.entries(o[id]?.byBookmaker || {})) { const bk = BOOKS[bm]; if (!bk || d.available === false) continue; const odds = num(d.odds); if (odds == null) continue; const x = b(bk); fn(x, d, odds); const at = Date.parse(d.lastUpdatedAt); if (at > x.at) x.at = at; } };
    each(ODD_IDS[0], (x, d, p) => { x.ml[0] = p; });
    each(ODD_IDS[1], (x, d, p) => { x.ml[1] = p; });
    each(ODD_IDS[2], (x, d, p) => { x.so[0] = p; x.s = num(d.spread); });
    each(ODD_IDS[3], (x, d, p) => { x.so[1] = p; if (x.s == null && num(d.spread) != null) x.s = -num(d.spread); });
    each(ODD_IDS[4], (x, d, p) => { x.to[0] = p; x.t = num(d.overUnder); });
    each(ODD_IDS[5], (x, d, p) => { x.to[1] = p; if (x.t == null) x.t = num(d.overUnder); });
    for (const k of Object.keys(books)) if (!books[k].at) delete books[k];
    return Object.keys(books).length ? { home, away, start: ev.status?.startsAt, live: !!ev.status?.live, books } : null;
  }
  async function pollSport(sport) {
    try {
      const m = new Map(); let cursor;
      for (let page = 0; page < 5; page++) {
        const j = await api('/events', { leagueID: LEAGUES[sport], oddsAvailable: 'true', finalized: 'false', limit: 100, oddIDs: ODD_IDS.join(','), ...(cursor ? { cursor } : {}) });
        for (const ev of j.data || []) { const g = parse(ev); if (g) m.set(`${norm(g.home)}@${norm(g.away)}`, g); }
        cursor = j.nextCursor; if (!cursor) break;
      }
      bySport.set(sport, m); try { onUpdate(sport); } catch {} status.lastOk[sport] = Date.now(); status.events[sport] = m.size; status.lastErr = null;
    } catch (err) { status.lastErr = err.message; log(`sgo ${sport}: ${err.message}`); }
  }
  async function probeStream() {
    try { await api('/stream/events', { feed: 'events:live' }); status.stream = 'available (not wired; polling)'; }
    catch (e) { status.stream = e.status === 403 ? 'not enabled for this key (needs AllStar plan); polling REST' : `probe failed: ${e.message}`; }
    log(`sgo stream: ${status.stream}`);
  }
  function linesFor(sport, homeName, awayName) {
    const m = bySport.get(sport); if (!m) return null;
    const H = norm(homeName), A = norm(awayName);
    let g = m.get(`${H}@${A}`);
    if (!g) for (const v of m.values()) { const vh = norm(v.home), va = norm(v.away); if ((vh.endsWith(H.slice(-6)) || H.endsWith(vh.slice(-6))) && (va.endsWith(A.slice(-6)) || A.endsWith(va.slice(-6)))) { g = v; break; } }
    return g ? { home: { name: g.home }, away: { name: g.away }, books: g.books } : null;
  }
  function start() {
    if (!enabled || timer) return;
    probeStream();
    const loop = async () => { await Promise.all(Object.keys(LEAGUES).map(pollSport)); if (!stopped) { timer = setTimeout(loop, pollMs); timer.unref?.(); } };
    loop(); log(`sgo feed started (REST every ${pollMs / 1000}s per league)`);
  }
  // Newest per-book quote time across every cached event: how fresh the data itself is, apart from how fast we fetch it.
  const newestAt = () => { let n = 0; for (const m of bySport.values()) for (const g of m.values()) for (const b of Object.values(g.books)) if (b.at > n) n = b.at; return n || null; };
  const health = () => ({ enabled, latencyMs: status.latencyMs, newestAt: newestAt(), pollMs, mode: 'poll', lastErr: status.lastErr, events: status.events, lastOk: status.lastOk, stream: status.stream, ...(enabled ? {} : { note: 'SPORTSGAMEODDS_API_KEY not set' }) });
  const close = () => { stopped = true; clearTimeout(timer); };
  return { start, linesFor, health, close, enabled };
}
