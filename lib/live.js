// Live games in every sport, on one fast stream. Each engine gives the same small row for a game (score, clock, situation);
// this module keeps the engines asking their scoreboards every few seconds while a game is on and somebody is watching,
// looks for changes once a second, and pushes only the rows that changed. A score change is named ("Touchdown", "Goal")
// here, where every change is seen, so a page that joins late still knows what just happened.
import { json } from './http.js';
import { SseHub } from './sse.js';

const TICK_MS = 1000, POKE_MS = 3000, SOON_MS = 60 * 60e3, KEEP_FINAL_MS = 20 * 60e3, EVENT_MS = 45_000, LATE_MS = 30 * 60e3;
export const SPORT_NAME = { nfl: 'NFL', ncaaf: 'NCAAF', nhl: 'NHL', mlb: 'MLB' };

// What a change in the score was. Football points say what happened; hockey and baseball only count.
export function scoreEvent(sport, side, delta) {
  if (!(delta > 0)) return null;
  const label = sport === 'nfl' || sport === 'ncaaf' ? ({ 1: 'Extra point', 2: 'Two points', 3: 'Field goal', 6: 'Touchdown', 7: 'Touchdown', 8: 'Touchdown' }[delta] || 'Score')
    : sport === 'nhl' ? 'Goal' : delta === 1 ? 'Run' : `${delta} runs`;
  return { side, delta, label };
}

export function createLive({ engines, now = () => Date.now(), timer = true }) {
  const hub = new SseHub();
  const seen = new Map();          // key -> { row, sig, wasIn, endedAt }
  const lastPoke = {}, inflight = {}, took = {};   // took: how long each sport's last refresh ran, in ms
  let rev = 0;

  // Every game worth a place on the strip right now: on, starting within the hour, or just ended.
  function collect() {
    const t = now(), out = new Map();
    for (const [sport, eng] of Object.entries(engines)) {
      if (typeof eng.live !== 'function') continue;
      let rows = []; try { rows = eng.live() || []; } catch { continue; }
      for (const r of rows) {
        const key = `${sport}-${r.id}`, prev = seen.get(key), start = Date.parse(r.start);
        const soon = r.state === 'pre' && Number.isFinite(start) && start - t < SOON_MS && t - start < LATE_MS;
        const ended = r.state === 'post' && prev?.wasIn ? (prev.endedAt || t) : null;
        if (r.state !== 'in' && !soon && !(ended && t - ended < KEEP_FINAL_MS)) continue;
        out.set(key, { ...r, key, sport, endedAt: ended });
      }
    }
    return out;
  }

  function tick() {
    const t = now(), cur = collect(), changed = [], gone = [];
    for (const [key, r] of cur) {
      const prev = seen.get(key), old = prev?.row;
      let ev = old?.ev && t - old.ev.at < EVENT_MS ? old.ev : null;
      if (old && old.state === 'in' && r.state !== 'pre') for (const sd of ['home', 'away']) {
        const e = scoreEvent(r.sport, sd, Number(r[sd].score) - Number(old[sd].score)); if (e) ev = { ...e, team: r[sd].abbr, at: t };
      }
      const row = { ...r, ev }, sig = JSON.stringify(row);
      if (sig !== prev?.sig) { row.at = t; changed.push(row); seen.set(key, { row, sig, wasIn: prev?.wasIn || r.state === 'in', endedAt: r.endedAt }); }
      else if (r.endedAt && !prev.endedAt) prev.endedAt = r.endedAt;
    }
    for (const key of [...seen.keys()]) if (!cur.has(key)) { if (seen.get(key).row) gone.push(key); seen.delete(key); }
    if (changed.length || gone.length) { rev++; if (hub.size) hub.broadcast('live', { rev, at: t, rows: changed, gone }); }
    keep(t, cur);
  }

  // While a game is on (or about to start) and somebody is watching, make that sport's engine ask its scoreboard again.
  function keep(t, cur) {
    if (!hub.size) return;
    const hot = new Set([...cur.values()].filter((r) => r.state === 'in' || (r.state === 'pre' && Date.parse(r.start) - t < 5 * 60e3)).map((r) => r.sport));
    for (const sport of hot) {
      const eng = engines[sport]; if (typeof eng?.poke !== 'function' || inflight[sport] || t - (lastPoke[sport] || 0) < POKE_MS) continue;
      lastPoke[sport] = t; const t0 = Date.now();
      inflight[sport] = Promise.resolve().then(() => eng.poke()).catch((err) => console.error(`live: ${sport} poke:`, err.message)).finally(() => { inflight[sport] = null; took[sport] = Date.now() - t0; });
    }
  }

  const rows = () => [...seen.values()].map((x) => x.row);
  const snapshot = () => ({ rev, at: now(), full: true, rows: rows(), gone: [], refreshMs: { ...took } });
  let iv = null; if (timer) { iv = setInterval(tick, TICK_MS); iv.unref?.(); }

  async function handle(req, res, ctx) {
    const p = ctx.url.pathname;
    if (p === '/api/live') return json(req, res, 200, snapshot()), true;
    if (p === '/api/live/stream') { hub.add(req, res, { onOpen: (c) => hub.sendTo(c, 'live', snapshot()) }); return true; }
    return false;
  }
  return { handle, tick, rows, snapshot, clientCount: () => hub.size, close: () => { clearInterval(iv); hub.close(); } };
}
