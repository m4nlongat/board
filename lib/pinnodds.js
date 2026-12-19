// PinnOdds server-side feed (Pinnacle sharp lines). Reads the key from env PINNY_API. Polls /kit/v1/markets per sport,
// maps periods.num_0 (money_line / spreads / totals, decimal odds) to a Pinnacle line, matched to board games by team name.
// Degrades to a no-op when the key is absent or the API errors, so it can never break the board.
const BASE = 'https://pinnodds.com/kit/v1';
const SPORT_ID = { nfl: 5, ncaaf: 5, mlb: 6, nhl: 4 };           // Football 5, Baseball 6, Hockey 4
const POLL_MS = 20_000;                                          // trial tier is 20 req/min; 3 sports x (live+prematch) every 20s is safe
import { feedLines } from './match.js';
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const dec2am = (d) => { const x = Number(d); if (!Number.isFinite(x) || x <= 1) return null; const a = x >= 2 ? (x - 1) * 100 : -100 / (x - 1); return Math.round(a); };

export function createPinnodds({ apiKey, log = () => {} } = {}) {
  const enabled = !!apiKey;
  // sportId -> Map(eventKey -> { home, away, start, line:{ml,s,so,t,to}, at })
  const bySport = new Map();
  const status = { enabled, lastOk: {}, lastErr: null, events: {}, loggedShape: false, latencyMs: null };
  let timer = null;

  async function fetchJson(url) {
    const t0 = Date.now();
    const r = await fetch(url, { headers: { 'x-portal-apikey': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) { const e = new Error(`${url.replace(apiKey, 'KEY')} -> ${r.status}`); e.status = r.status; throw e; }
    const body = await r.json(); status.latencyMs = Date.now() - t0; return body;
  }
  // Pull the list of events out of whatever envelope the API uses.
  const eventsOf = (j) => Array.isArray(j) ? j : (j.events || j.data || j.markets || j.results || []);
  const nameOf = (ev, side) => ev?.[side] || ev?.[`${side}_team`] || ev?.teams?.[side] || ev?.participants?.[side] || ev?.[`${side}_name`] || (ev?.teams && ev.teams[side === 'home' ? 0 : 1]) || null;
  const pickMain = (obj) => { // spreads/totals keyed by handicap/line -> the entry with the largest max (Pinnacle's main line)
    let best = null; for (const [k, v] of Object.entries(obj || {})) { const max = Number(v?.max) || 0; if (!best || max > best.max) best = { k, v, max }; } return best;
  };
  function parseEvent(ev) {
    const home = nameOf(ev, 'home'), away = nameOf(ev, 'away'); if (!home || !away) return null;
    const periods = ev.periods || ev.data?.periods || {};
    const p = periods.num_0 || periods['0'] || periods.full || null; if (!p) return { home, away, start: ev.starts || ev.start_ts || null, line: null };
    const line = { ml: [null, null], s: null, so: [null, null], t: null, to: [null, null] };
    if (p.money_line) { line.ml = [dec2am(p.money_line.home), dec2am(p.money_line.away)]; }
    const sp = pickMain(p.spreads); if (sp) { const hdp = Number(sp.v.hdp ?? sp.k); line.s = Number.isFinite(hdp) ? -hdp : null; line.so = [dec2am(sp.v.home), dec2am(sp.v.away)]; } // Pinnacle hdp is away-perspective? store home spread = -hdp
    const tt = pickMain(p.totals); if (tt) { const pts = Number(tt.v.points ?? tt.k); line.t = Number.isFinite(pts) ? pts : null; line.to = [dec2am(tt.v.over), dec2am(tt.v.under)]; }
    return { home, away, start: ev.starts || ev.start_ts || null, line };
  }
  async function pollSport(sportId) {
    const m = bySport.get(sportId) || new Map();
    for (const type of ['live', 'prematch']) {
      try {
        const j = await fetchJson(`${BASE}/markets?sport_id=${sportId}&event_type=${type}`);
        const evs = eventsOf(j);
        if (!status.loggedShape && evs.length) { status.loggedShape = true; const e0 = evs[0]; log(`pinnodds shape: event keys = ${Object.keys(e0).join(',')}; periods = ${Object.keys((e0.periods || e0.data?.periods || {})).join(',')}`); }
        const seenAt = Date.now();
        for (const ev of evs) { const g = parseEvent(ev); if (!g || !g.line) continue; m.set(`${norm(g.home)}@${norm(g.away)}@${g.start || ''}`, { ...g, books: { pin: { ...g.line, at: seenAt, seenAt, src: 'PinnOdds' } } }); }
        for (const [k, v] of m) if (seenAt - v.books.pin.seenAt > 10 * 60_000) m.delete(k);   // events no longer listed
        status.lastOk[sportId] = Date.now(); status.events[sportId] = m.size; status.lastErr = null;
      } catch (err) { status.lastErr = err.message; if (err.status === 429) { log('pinnodds rate-limited; backing off'); return; } log(`pinnodds ${sportId}/${type}: ${err.message}`); }
    }
    bySport.set(sportId, m);
  }
  async function pollAll() { for (const id of [...new Set(Object.values(SPORT_ID))]) await pollSport(id); }

  // NFL and NCAAF share sport id 5, so a match must be unique and strict (lib/match.js), never a name-suffix guess.
  function linesFor(sport, homeName, awayName, homeShort, awayShort, start) {
    const id = SPORT_ID[sport]; const m = id && bySport.get(id); if (!m) return null;
    return feedLines([...m.values()], { sport, home: homeName, away: awayName, homeShort, awayShort, start });
  }
  function start() { if (!enabled || timer) return; pollAll().catch(() => {}); timer = setInterval(() => pollAll().catch(() => {}), POLL_MS); timer.unref?.(); log('pinnodds feed started (sport ids ' + [...new Set(Object.values(SPORT_ID))].join(',') + ')'); }
  const health = () => ({ enabled, latencyMs: status.latencyMs, newestAt: Math.max(0, ...Object.values(status.lastOk)) || null, pollMs: POLL_MS, mode: 'poll', lastErr: status.lastErr, events: status.events, lastOk: status.lastOk, ...(enabled ? {} : { note: 'PINNY_API not set' }) });
  const close = () => clearInterval(timer);
  return { start, linesFor, health, close, enabled, maxAgeMs: POLL_MS * 4 + 10_000, delayMs: 0 };
}
