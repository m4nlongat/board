// NHL VAS loader (docs/research-nhl.md): MoneyPuck per-team game logs (xG, shots, goals by situation; the schedule and
// results come with them), MoneyPuck goalie seasons (GSAx), and ESPN core odds per game (open + close moneylines of real
// books). Cached under <dir>; the team logs refresh daily, past-season odds are fetched once.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { parseCsvLine, num } from './nfl-vas-data.js';

export const MP_TEAMS = ['ANA', 'BOS', 'BUF', 'CGY', 'CAR', 'CHI', 'COL', 'CBJ', 'DAL', 'DET', 'EDM', 'FLA', 'LAK', 'MIN', 'MTL', 'NSH', 'NJD', 'NYI', 'NYR', 'OTT', 'PHI', 'PIT', 'SJS', 'SEA', 'STL', 'TBL', 'TOR', 'UTA', 'VAN', 'VGK', 'WSH', 'WPG', 'ARI'];
// MoneyPuck abbreviation -> the NHL API / board abbreviation
export const MP_TO_NHL = { LAK: 'LAK', NJD: 'NJD', SJS: 'SJS', TBL: 'TBL', WSH: 'WSH', UTA: 'UTA', ARI: 'ARI', MTL: 'MTL' };
const ESPN_TO_MP = { LA: 'LAK', NJ: 'NJD', SJ: 'SJS', TB: 'TBL', WSH: 'WSH', UTAH: 'UTA', UTA: 'UTA', MTL: 'MTL', ARI: 'ARI', VGK: 'VGK', VGS: 'VGK' };
const MP_LOG = (t) => `https://moneypuck.com/moneypuck/playerData/careers/gameByGame/regular/teams/${t}.csv`;
const ESPN_SB = (d) => `https://site.web.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=${d}&limit=50`;
const ESPN_ODDS = (id) => `https://sports.core.api.espn.com/v2/sports/hockey/leagues/nhl/events/${id}/competitions/${id}/odds?limit=100`;
const DAY_TTL = 24 * 3600e3, RETRY_MS = 3600e3;
const XG_FROM = Number(process.env.NHL_XG_FROM) || 2023;   // first season (start year) the own-xG fallback downloads
const NOT_BOOKS = /live|consensus|numberfire|teamrankings|accuscore|opening|titanbets|holland/i;

export function createLoader({ dir, log = () => {}, now = () => Date.now(), xg = null }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = (n) => path.join(dir, n);
  const status = { sources: {}, lastRefresh: null, lastError: null };
  let blockedAt = 0;
  async function download(url, dest, { ttl = Infinity } = {}) {
    try { const st = await fsp.stat(dest); if (now() - st.mtimeMs < ttl) return false; } catch {}
    const meta = status.sources[path.basename(dest)] ||= {};
    if (meta.lastFailAt && now() - meta.lastFailAt < RETRY_MS) throw new Error('recent failure, retry later');
    const r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(120_000) });
    if (!r.ok) { meta.lastFailAt = now(); throw new Error(`${url} -> ${r.status}`); }
    const buf = Buffer.from(await r.arrayBuffer()); await fsp.writeFile(dest + '.tmp', buf); await fsp.rename(dest + '.tmp', dest);
    Object.assign(meta, { url, fetchedAt: new Date(now()).toISOString(), bytes: buf.length, lastFailAt: null }); return true;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------- team game logs -> one row per game-team: { gid, season, date, team, opp, home, gf, ga, xgf, xga, sf, sa, toi, xg5 } ---------- */
  async function teamLogs({ minSeason = 2021 } = {}) {
    const out = [];
    // MoneyPuck sits behind a Cloudflare challenge that refuses servers. After one 403 stop asking for an hour and
    // use the xG rebuilt from NHL play-by-play (nhl-xg.js) for any team whose log MoneyPuck did not supply.
    for (const t of MP_TEAMS) {
      const dest = file(`mp_${t}.csv`);
      if (!(blockedAt && now() - blockedAt < RETRY_MS) || fs.existsSync(dest)) {
        try { if (await download(MP_LOG(t), dest, { ttl: DAY_TTL })) await sleep(1200); } catch (e) { status.lastError = e.message; log(`moneypuck ${t}`, e.message); if (/-> 40[13]/.test(e.message)) blockedAt = now(); }
      }
      if (!fs.existsSync(dest)) continue;
      const lines = (await fsp.readFile(dest, 'utf8')).split('\n'); const head = parseCsvLine(lines[0]); const ix = Object.fromEntries(head.map((h, i) => [h, i]));
      const byGame = new Map();
      for (let i = 1; i < lines.length; i++) {
        if (!lines[i]) continue; const c = parseCsvLine(lines[i]); const g = (k) => c[ix[k]];
        const season = Number(g('season')); if (season < minSeason) continue;
        const sit = g('situation'); if (sit !== 'all' && sit !== '5on5') continue;
        const gid = g('gameId'); let row = byGame.get(gid);
        if (!row) { row = { gid, season, date: String(g('gameDate')), team: t, opp: g('opposingTeam'), home: g('home_or_away') === 'HOME', gf: null, ga: null, xgf: null, xga: null, sf: null, sa: null, toi: null, xg5: null }; byGame.set(gid, row); }
        if (sit === 'all') { row.gf = num(g('goalsFor')); row.ga = num(g('goalsAgainst')); row.xgf = num(g('xGoalsFor')); row.xga = num(g('xGoalsAgainst')); row.sf = num(g('shotsOnGoalFor')); row.sa = num(g('shotsOnGoalAgainst')); row.toi = num(g('iceTime')); }
        else row.xg5 = num(g('xGoalsPercentage'));
      }
      out.push(...byGame.values());
    }
    let source = 'moneypuck';
    if (xg) {
      const have = new Set(out.map((r) => r.team));
      if (have.size < MP_TEAMS.length * 0.8) {
        await xg.sync({ minSeason: Math.max(minSeason, XG_FROM) }).catch((e) => { status.lastError = e.message; });
        const own = xg.teamLogs({ minSeason }).filter((r) => !have.has(r.team));
        out.push(...own); source = have.size ? 'moneypuck+own-xg' : 'own-xg';
      }
    }
    status.sources.teamLogs = { rows: out.length, teams: MP_TEAMS.length, source, xg: xg?.status || null, at: new Date(now()).toISOString() };
    return out;
  }
  /* ---------- ESPN odds: event ids by date, then open/close moneylines per event ---------- */
  async function odds(dates, { max = 800, concurrency = 6 } = {}) {
    const dest = file('odds.json'); let store = { byDate: {}, games: {} };
    try { store = JSON.parse(await fsp.readFile(dest, 'utf8')); } catch {}
    let fetched = 0;
    for (const d of dates) {
      if (store.byDate[d] || fetched >= max) continue;
      try { const r = await fetch(ESPN_SB(d), { signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error('sb ' + r.status); const j = await r.json();
        store.byDate[d] = (j.events || []).map((e) => { const c = e.competitions?.[0]; const h = c?.competitors?.find((x) => x.homeAway === 'home'), a = c?.competitors?.find((x) => x.homeAway === 'away'); return { id: e.id, home: ESPN_TO_MP[h?.team?.abbreviation] || h?.team?.abbreviation, away: ESPN_TO_MP[a?.team?.abbreviation] || a?.team?.abbreviation, final: c?.status?.type?.completed === true }; }); fetched++; }
      catch (e) { log('espn scoreboard', d, e.message); }
    }
    const todo = Object.values(store.byDate).flat().filter((e) => e.final && !(e.id in store.games)).slice(0, max * 4);
    let i = 0; const worker = async () => { while (i < todo.length) { const e = todo[i++]; try { store.games[e.id] = await espnOdds(e.id); } catch { store.games[e.id] = null; } } };
    await Promise.all(Array.from({ length: concurrency }, worker));
    await fsp.writeFile(dest, JSON.stringify(store));
    status.sources['odds.json'] = { dates: Object.keys(store.byDate).length, games: Object.keys(store.games).length, withOpen: Object.values(store.games).filter((o) => o?.openHome != null).length };
    return store;
  }
  async function espnOdds(id) {
    const r = await fetch(ESPN_ODDS(id), { signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error('espn ' + r.status);
    const d = await r.json(); const am = (x) => { const v = Number(String(x?.american ?? x?.alternateDisplayValue ?? '').replace('EVEN', '100')); return Number.isFinite(v) && Math.abs(v) >= 100 ? v : null; };
    const PREF = [/draft ?kings/i, /espn bet/i, /fanduel/i, /mgm/i, /caesars/i, /bet365/i];
    const closes = []; let openHome = null, openAway = null, openBook = null, rank = 99;
    for (const it of d.items || []) {
      const name = it.provider?.name || ''; if (NOT_BOOKS.test(name)) continue;
      const h = Number(it.homeTeamOdds?.moneyLine), a = Number(it.awayTeamOdds?.moneyLine);
      if (Number.isFinite(h) && Number.isFinite(a) && Math.abs(h) >= 100 && Math.abs(a) >= 100) closes.push([h, a]);
      const oh = am(it.homeTeamOdds?.open?.moneyLine), oa = am(it.awayTeamOdds?.open?.moneyLine); const rk = PREF.findIndex((re) => re.test(name)); const rr = rk < 0 ? 50 : rk;
      if (oh != null && oa != null && rr < rank) { openHome = oh; openAway = oa; openBook = name; rank = rr; }
    }
    const imp = (x) => (x > 0 ? 100 / (x + 100) : -x / (-x + 100));
    const ps = closes.map(([h, a]) => imp(h) / (imp(h) + imp(a))).sort((x, y) => x - y);
    return { closeHomeProb: ps.length ? ps[Math.floor(ps.length / 2)] : null, books: closes.length, openHome, openAway, openBook, openHomeProb: openHome != null ? imp(openHome) / (imp(openHome) + imp(openAway)) : null };
  }
  return { teamLogs, odds, status, dir };
}
