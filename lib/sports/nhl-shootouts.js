// Who won each NHL shootout. The game logs record a shootout as a tie, so the winner comes from the league's own
// schedule: one call per week of games, kept on disk. Shared by the win model (so a shootout is not counted as a home
// loss) and the performance page (so my model is graded on the real winner).
import fs from 'node:fs';
import path from 'node:path';
import { fetchJson } from '../fetch.js';

const day = (d) => { const s = String(d || '').replace(/-/g, ''); return s.length >= 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : ''; };
export const soKey = (r) => `${day(r.date)}|${r.home}|${r.away}`;
const made = new Map();

export function shootouts(dataDir, log = () => {}) {
  const file = path.resolve(dataDir, 'nhl-shootouts.json'); if (made.has(file)) return made.get(file);
  const map = new Map(); let busy = false, tried = 0;
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) map.set(k, v == null ? null : !!v); } catch { /* first run */ }
  // rows: finished games with { date, home, away, dif }. Resolves to how many new winners were found.
  async function load(rows) {
    const need = rows.filter((r) => r.final && r.dif === 0 && !map.has(soKey(r))); if (!need.length || busy || Date.now() - tried < 10 * 60e3) return 0;
    busy = true; tried = Date.now(); let got = 0; const al = (a) => (a === 'ARI' ? 'UTA' : a);   // the game logs file the Coyotes' games under Utah
    try {
      for (const r of need) {
        if (map.has(soKey(r))) continue;
        const res = await fetchJson(`https://api-web.nhle.com/v1/schedule/${day(r.date)}`, { timeoutMs: 15_000 }); if (!res.ok) throw res.error;
        for (const d of res.json?.gameWeek || []) for (const g of d.games || []) if (g.gameOutcome?.lastPeriodType === 'SO' && g.homeTeam?.score !== g.awayTeam?.score) { map.set(`${d.date}|${al(g.homeTeam.abbrev)}|${al(g.awayTeam.abbrev)}`, g.homeTeam.score > g.awayTeam.score); got++; }
        if (!map.has(soKey(r))) map.set(soKey(r), null);   // the schedule does not list it as a shootout: stop asking
        await new Promise((ok) => setTimeout(ok, 120));
      }
    } catch (e) { log(`shootout results: ${e?.message || e}`); }
    busy = false; if (got) tried = 0;
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(Object.fromEntries(map))); } catch (e) { log(`shootout results: ${e.message}`); }
    return got;
  }
  const api = { map, load }; made.set(file, api); return api;
}
