// TheRundown odds feed (therundown.io, API v2). Reads the key from env RUNDOWN_API_KEY and polls
// /sports/{id}/events/{date} for full-game moneyline / spread / total, mapped to board book keys (dk, mgm, fd).
// Free tier: 20k datapoints/day, 200k/month, 1 request/s, prices delayed (x-data-delay-seconds, 300 on free).
// Polls every RUNDOWN_POLL_MS (default 6 h). A 429 or a nearly spent quota holds every request until the provider's
// retry-after or the next UTC day, so restarts and redeploys stop burning the quota. Prices count as current as of
// seenAt - the declared delay, and the merge drops them once older than maxAgeMs. No-op without a key.
import { feedLines } from './match.js';

const BASE = 'https://therundown.io/api/v2';
const SPORT_ID = { nfl: 2, ncaaf: 1, mlb: 3, nhl: 6 };
const AFFILIATES = { 19: 'dk', 22: 'mgm', 23: 'fd' };
const MIN_QUOTA = 1500;
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const etDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const nextUtcDay = () => { const d = new Date(); d.setUTCHours(24, 5, 0, 0); return d.getTime(); };

export function createRundown({ apiKey, pollMs = 6 * 3600e3, log = () => {}, onUpdate = () => {} } = {}) {
  const enabled = !!apiKey;
  const bySport = new Map(); // sport -> [{ home, away, start, books }]
  const status = { enabled, lastOk: {}, lastErr: null, errors: {}, events: {}, quota: null, latencyMs: null, holdUntil: 0, delaySec: 300 };
  let timer = null;

  function parseEvent(ev, seenAt) {
    const h = ev.teams?.find((t) => t.is_home), a = ev.teams?.find((t) => t.is_away); if (!h || !a) return null;
    const hn = `${h.name} ${h.mascot || ''}`.trim(), an = `${a.name} ${a.mascot || ''}`.trim();
    const books = {}, at = seenAt - status.delaySec * 1000;
    const put = (bk) => (books[bk] ||= { ml: [null, null], s: null, so: [null, null], t: null, to: [null, null], seenAt, at, src: 'TheRundown' });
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
    return Object.keys(books).length ? { home: hn, away: an, homeShort: h.abbreviation, awayShort: a.abbreviation, start: ev.event_date, books } : null;
  }
  const held = () => Date.now() < status.holdUntil;
  async function pollSport(sport) {
    if (held()) return false;
    try {
      const t0 = Date.now();
      const r = await fetch(`${BASE}/sports/${SPORT_ID[sport]}/events/${etDate()}?market_ids=1,2,3&affiliate_ids=19,22,23`, { headers: { 'X-TheRundown-Key': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
      status.latencyMs = Date.now() - t0;
      status.quota = { daily: r.headers.get('x-datapoints-remaining'), monthly: r.headers.get('x-datapoints-monthly-remaining'), delaySec: r.headers.get('x-data-delay-seconds'), tier: r.headers.get('x-tier') };
      if (Number(status.quota.delaySec) >= 0 && status.quota.delaySec != null) status.delaySec = Number(status.quota.delaySec);
      if (r.status === 429) { const ra = Number(r.headers.get('retry-after')) || 0; status.holdUntil = ra ? Date.now() + ra * 1000 : nextUtcDay(); throw new Error(`${sport} -> 429 (holding until ${new Date(status.holdUntil).toISOString()})`); }
      if (!r.ok) throw new Error(`${sport} -> ${r.status}`);
      const j = await r.json(); const list = [], seenAt = Date.now();
      for (const ev of j.events || []) { const g = parseEvent(ev, seenAt); if (g) list.push(g); }
      bySport.set(sport, list); try { onUpdate(sport); } catch {} status.lastOk[sport] = seenAt; status.events[sport] = list.length; status.errors[sport] = null;
      const q = status.quota; if (Number(q.daily) < MIN_QUOTA || Number(q.monthly) < MIN_QUOTA) { status.holdUntil = nextUtcDay(); log('rundown quota nearly spent; holding until the next UTC day'); }
      return true;
    } catch (err) { status.lastErr = err.message; status.errors[sport] = err.message; log(`rundown ${sport}: ${err.message}`); return false; }
  }
  async function pollAll() {
    for (const s of Object.keys(SPORT_ID)) { if (held()) return; await pollSport(s); await new Promise((r) => setTimeout(r, 1200)); } // free tier: 1 req/s
  }
  const linesFor = (sport, home, away, homeShort, awayShort, start) => feedLines(bySport.get(sport) || [], { sport, home, away, homeShort, awayShort, start });
  function start() { if (!enabled || timer) return; pollAll().catch(() => {}); timer = setInterval(() => pollAll().catch(() => {}), pollMs); timer.unref?.(); log(`rundown feed started (every ${Math.round(pollMs / 60000)} min)`); }
  const health = () => ({ enabled, latencyMs: status.latencyMs, newestAt: Math.max(0, ...Object.values(status.lastOk)) || null, pollMs, delaySec: status.delaySec, mode: 'poll', lastErr: Object.values(status.errors).find(Boolean) || null, errors: status.errors, events: status.events, lastOk: status.lastOk, quota: status.quota, holdUntil: status.holdUntil || null, ...(enabled ? {} : { note: 'RUNDOWN_API_KEY not set' }) });
  const close = () => clearInterval(timer);
  // Delayed prices are only worth showing for a short while after they arrive.
  return { start, linesFor, health, close, enabled, maxAgeMs: 30 * 60_000, get delayMs() { return status.delaySec * 1000; } };
}
