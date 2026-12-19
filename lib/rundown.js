// TheRundown odds feed (therundown.io, API v2). Reads the key from env RUNDOWN_API_KEY and polls
// /sports/{id}/events/{date} for full-game moneyline / spread / total, mapped to board book keys (dk, mgm, fd).
// Free tier: 20k datapoints/day, 200k/month, so polling is slow by default (RUNDOWN_POLL_MS, default 6h per sport)
// and stops when the quota headers say it is nearly spent. No-op without a key; errors never break the board.
const BASE = 'https://therundown.io/api/v2';
const SPORT_ID = { nfl: 2, ncaaf: 1, mlb: 3, nhl: 6 };
const AFFILIATES = { 19: 'dk', 22: 'mgm', 23: 'fd' };
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const etDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

export function createRundown({ apiKey, pollMs = 6 * 3600e3, log = () => {}, onUpdate = () => {} } = {}) {
  const enabled = !!apiKey;
  const bySport = new Map(); // sport -> Map(key -> { home, away, start, books, at })
  const status = { enabled, lastOk: {}, lastErr: null, events: {}, quota: null, latencyMs: null };
  let timer = null;

  function parseEvent(ev, at) {
    const h = ev.teams?.find((t) => t.is_home), a = ev.teams?.find((t) => t.is_away); if (!h || !a) return null;
    const hn = `${h.name} ${h.mascot || ''}`.trim(), an = `${a.name} ${a.mascot || ''}`.trim();
    const books = {};
    const put = (bk) => (books[bk] ||= { ml: [null, null], s: null, so: [null, null], t: null, to: [null, null], at });
    for (const m of ev.markets || []) {
      if (m.period_id !== 0) continue;
      for (const p of m.participants || []) {
        const idx = norm(p.name) === norm(hn) || p.id === h.team_id ? 0 : norm(p.name) === norm(an) || p.id === a.team_id ? 1 : -1;
        for (const l of p.lines || []) for (const [aff, pr] of Object.entries(l.prices || {})) {
          const bk = AFFILIATES[aff]; if (!bk || !pr.is_main_line || pr.closed_at || !Number.isFinite(pr.price)) continue;
          if (m.market_id === 1 && idx >= 0) put(bk).ml[idx] = pr.price;
          else if (m.market_id === 2 && idx === 0) { const v = parseFloat(l.value); if (Number.isFinite(v)) { const b = put(bk); b.s = v; b.so[0] = pr.price; } }
          else if (m.market_id === 2 && idx === 1) { put(bk).so[1] = pr.price; }
          else if (m.market_id === 3) { const v = parseFloat(l.value); if (!Number.isFinite(v)) continue; const b = put(bk); b.t = v; b.to[/^o/i.test(p.name) ? 0 : 1] = pr.price; }
        }
      }
    }
    return Object.keys(books).length ? { home: hn, away: an, start: ev.event_date, books, at } : null;
  }
  async function pollSport(sport) {
    try {
      const t0 = Date.now();
      const r = await fetch(`${BASE}/sports/${SPORT_ID[sport]}/events/${etDate()}?market_ids=1,2,3&affiliate_ids=19,22,23`, { headers: { 'X-TheRundown-Key': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
      status.latencyMs = Date.now() - t0;
      status.quota = { daily: r.headers.get('x-datapoints-remaining'), monthly: r.headers.get('x-datapoints-monthly-remaining'), delaySec: r.headers.get('x-data-delay-seconds'), tier: r.headers.get('x-tier') };
      if (!r.ok) throw new Error(`${sport} -> ${r.status}`);
      const j = await r.json(); const m = new Map(), at = Date.now();
      for (const ev of j.events || []) { const g = parseEvent(ev, at); if (g) m.set(`${norm(g.home)}@${norm(g.away)}`, g); }
      bySport.set(sport, m); try { onUpdate(sport); } catch {} status.lastOk[sport] = at; status.events[sport] = m.size; status.lastErr = null;
    } catch (err) { status.lastErr = err.message; log(`rundown ${sport}: ${err.message}`); }
  }
  async function pollAll() {
    for (const s of Object.keys(SPORT_ID)) {
      const q = status.quota; if (q && (Number(q.daily) < 1500 || Number(q.monthly) < 1500)) { log('rundown quota nearly spent; skipping poll'); return; }
      await pollSport(s); await new Promise((r) => setTimeout(r, 1200)); // free tier: 1 req/s
    }
  }
  function linesFor(sport, homeName, awayName) {
    const m = bySport.get(sport); if (!m) return null;
    const H = norm(homeName), A = norm(awayName);
    let g = m.get(`${H}@${A}`);
    if (!g) for (const v of m.values()) { const vh = norm(v.home), va = norm(v.away); if ((vh.endsWith(H.slice(-6)) || H.endsWith(vh.slice(-6))) && (va.endsWith(A.slice(-6)) || A.endsWith(va.slice(-6)))) { g = v; break; } }
    return g ? { home: { name: g.home }, away: { name: g.away }, books: g.books } : null;
  }
  function start() { if (!enabled || timer) return; pollAll().catch(() => {}); timer = setInterval(() => pollAll().catch(() => {}), pollMs); timer.unref?.(); log(`rundown feed started (every ${Math.round(pollMs / 60000)} min)`); }
  const health = () => ({ enabled, latencyMs: status.latencyMs, newestAt: Math.max(0, ...Object.values(status.lastOk)) || null, pollMs, delaySec: Number(status.quota?.delaySec) || null, mode: 'poll', lastErr: status.lastErr, events: status.events, lastOk: status.lastOk, quota: status.quota, ...(enabled ? {} : { note: 'RUNDOWN_API_KEY not set' }) });
  const close = () => clearInterval(timer);
  return { start, linesFor, health, close, enabled };
}
