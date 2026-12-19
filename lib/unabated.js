// Unabated odds feed (data.unabated.com). Reads the key from env UNABATED_API_KEY and polls
// /market/{league}/straight/odds per league (full-game moneyline / spread / total, pregame and live),
// mapped to board book keys. Free tier: one odds request per 5s per key across all endpoints, so leagues are polled
// one at a time with 5.5s spacing (UNABATED_POLL_MS = pause between full cycles, default 30s).
// No-op without a key; transient API errors (it throws intermittently) are retried next cycle and never break the board.
const BASE = process.env.UNABATED_API_BASE_URL || 'https://data.unabated.com';
const LEAGUES = { nfl: 'nfl', ncaaf: 'cfb', mlb: 'mlb', nhl: 'nhl' };       // board sport -> Unabated league name
const SOURCES = { 1: 'dk', 2: 'fd', 4: 'mgm', 20: 'czr', 36: 'thescore', 89: 'novig' }; // Unabated marketSourceId -> board book key
const GAP_MS = 5500;
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createUnabated({ apiKey, pollMs = 30_000, log = () => {}, onUpdate = () => {} } = {}) {
  const enabled = !!apiKey;
  const bySport = new Map();   // sport -> Map(key -> { home, away, start, live, books, at })
  const teams = new Map();     // sport -> { at, byId }
  const status = { enabled, lastOk: {}, lastErr: null, events: {}, lastUpdated: {}, latencyMs: null };
  let timer = null, running = false, stopped = false;

  async function api(path) {
    const t0 = Date.now();
    const r = await fetch(`${BASE}${path}`, { headers: { 'X-Api-Key': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) { const e = new Error(`${path} -> ${r.status}`); e.status = r.status; throw e; }
    const j = await r.json(); if (/\/odds$/.test(path)) status.latencyMs = Date.now() - t0; if (j.success === false) throw new Error(`${path}: ${(j.messages || []).join('; ') || 'unsuccessful'}`);
    return j;
  }
  async function loadTeams(sport) {
    const cur = teams.get(sport); if (cur && Date.now() - cur.at < 6 * 3600e3) return cur.byId;
    let j; try { j = await api(`/market/${LEAGUES[sport]}/straight/teams`); } catch { await sleep(GAP_MS); j = await api(`/team/${LEAGUES[sport]}`); }   // fall back to the league roster
    const byId = {}; for (const t of Object.values(j.data || {})) byId[t.id] = t.name;
    teams.set(sport, { at: Date.now(), byId }); await sleep(GAP_MS); return byId;
  }
  function parse(sport, j, byId) {
    const at = Date.now(), out = new Map();
    const game = Object.values(j.data?.odds || {})[0]?.periodTypes?.game; if (!game) return out;
    for (const phase of ['pregame', 'live']) for (const e of Object.values(game[phase] || {})) {
      if (![1, 2, 3].includes(e.betTypeId) || !/:bst0:pt1:pid0:/.test(e.key || '') || e.statusId > 2) continue;
      const home = byId[e.eventTeams?.[1]?.teamId], away = byId[e.eventTeams?.[0]?.teamId]; if (!home || !away) continue;
      const k = `${norm(home)}@${norm(away)}`;
      let g = out.get(k); if (!g) out.set(k, g = { home, away, start: e.eventStart, live: false, books: {}, at });
      if (e.isLive) g.live = true;
      for (const side of Object.values(e.sides || {})) for (const [src, l] of Object.entries(side.marketSourceLines || {})) {
        const bk = SOURCES[src]; if (!bk || l.disabled || l.statusId !== 1 || !Number.isFinite(l.price)) continue;
        if (g.books[bk] && g.livePhase && !e.isLive) continue;            // never let a stale pregame line overwrite a live one
        const b = (g.books[bk] ||= { ml: [null, null], s: null, so: [null, null], t: null, to: [null, null], at });
        const i = side.sideIndex; if (i !== 0 && i !== 1) continue;
        if (e.betTypeId === 1) b.ml[1 - i] = l.price;                      // board order: [home, away]; Unabated side 1 = home
        else if (e.betTypeId === 2 && Number.isFinite(l.points)) { b.so[1 - i] = l.price; if (i === 1) b.s = l.points; else if (b.s == null) b.s = -l.points; }
        else if (e.betTypeId === 3 && Number.isFinite(l.points)) { b.to[i] = l.price; b.t = l.points; }   // side 0 = over, 1 = under
      }
    }
    return out;
  }
  async function pollSport(sport) {
    try {
      const byId = await loadTeams(sport);
      const j = await api(`/market/${LEAGUES[sport]}/straight/odds`);
      const m = parse(sport, j, byId);
      bySport.set(sport, m); try { onUpdate(sport); } catch {} status.lastOk[sport] = Date.now(); status.events[sport] = m.size; status.lastUpdated[sport] = j.data?.lastUpdated || null; status.lastErr = null;
    } catch (err) { status.lastErr = err.message; log(`unabated ${sport}: ${err.message}`); }
  }
  async function cycle() {
    if (running) return; running = true;
    try { for (const s of Object.keys(LEAGUES)) { if (stopped) return; await pollSport(s); await sleep(GAP_MS); } } finally { running = false; }
  }
  function linesFor(sport, homeName, awayName) {
    const m = bySport.get(sport); if (!m) return null;
    const H = norm(homeName), A = norm(awayName);
    let g = m.get(`${H}@${A}`);
    if (!g) for (const v of m.values()) { const vh = norm(v.home), va = norm(v.away); if (vh && va && (vh.endsWith(H.slice(-6)) || H.endsWith(vh.slice(-6))) && (va.endsWith(A.slice(-6)) || A.endsWith(va.slice(-6)))) { g = v; break; } }
    return g && Object.keys(g.books).length ? { home: { name: g.home }, away: { name: g.away }, books: g.books } : null;
  }
  function start() {
    if (!enabled || timer) return;
    const loop = async () => { await cycle().catch(() => {}); if (!stopped) timer = setTimeout(loop, pollMs); timer?.unref?.(); };
    loop(); log(`unabated feed started (${Object.values(LEAGUES).join(',')}, ~${Math.round((pollMs + 4 * 2 * GAP_MS) / 1000)}s cycle)`);
  }
  const newestAt = () => Math.max(0, ...Object.values(status.lastUpdated).map(Number).filter(Number.isFinite)) || null;
  const health = () => ({ enabled, latencyMs: status.latencyMs, newestAt: newestAt(), pollMs, delaySec: 15, mode: 'poll', lastErr: status.lastErr, events: status.events, lastOk: status.lastOk, lastUpdated: status.lastUpdated, ...(enabled ? {} : { note: 'UNABATED_API_KEY not set' }) });
  const close = () => { stopped = true; clearTimeout(timer); };
  return { start, linesFor, health, close, enabled };
}
