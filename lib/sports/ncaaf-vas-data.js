// NCAAF VAS loader (docs/research-ncaaf.md): sportsdataverse per-team-game advanced box (EPA etc.), schedules and team
// summaries (division / conference) per season, plus ESPN core odds per game (consensus close for the market rating,
// a book's opener for stage 2). Cached under <dir>; past seasons fetched once, the current season every 12 h.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { parseCsvLine, num } from './nfl-vas-data.js';

const R = 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download';
const URLS = { gamelog: (s) => `${R}/espn_cfb_adv_team_gamelog/adv_team_gamelog_${s}.csv`, schedule: (s) => `${R}/espn_cfb_schedules/cfb_schedule_${s}.csv`, teams: (s) => `${R}/espn_cfb_team_summaries/cfb_team_summaries_${s}.csv` };
const ESPN_ODDS = (id) => `https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/events/${id}/competitions/${id}/odds?limit=100`;
const CURRENT_TTL = 12 * 3600e3, RETRY_MS = 3600e3;
const NOT_BOOKS = /live|consensus|numberfire|teamrankings|accuscore|sportsinsights|opening/i;

export function createLoader({ dir, log = () => {}, now = () => Date.now() }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = (n) => path.join(dir, n);
  const status = { sources: {}, lastRefresh: null, lastError: null };
  async function download(url, dest, { ttl = Infinity } = {}) {
    try { const st = await fsp.stat(dest); if (now() - st.mtimeMs < ttl) return false; } catch {}
    const meta = status.sources[path.basename(dest)] ||= {};
    if (meta.lastFailAt && now() - meta.lastFailAt < RETRY_MS) throw new Error('recent failure, retry later');
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(180_000) });
    if (!r.ok) { meta.lastFailAt = now(); throw new Error(`${url} -> ${r.status}`); }
    const buf = Buffer.from(await r.arrayBuffer()); await fsp.writeFile(dest + '.tmp', buf); await fsp.rename(dest + '.tmp', dest);
    Object.assign(meta, { url, fetchedAt: new Date(now()).toISOString(), bytes: buf.length, lastFailAt: null }); return true;
  }
  async function csv(kind, season, current) {
    const dest = file(`${kind}_${season}.csv`);
    try { await download(URLS[kind](season), dest, { ttl: current ? CURRENT_TTL : Infinity }); } catch (e) { status.lastError = e.message; log(`${kind} ${season}`, e.message); }
    if (!fs.existsSync(dest)) return [];
    const lines = (await fsp.readFile(dest, 'utf8')).split('\n'); const head = parseCsvLine(lines[0]); const ix = Object.fromEntries(head.map((h, i) => [h, i]));
    const out = []; for (let i = 1; i < lines.length; i++) { if (!lines[i]) continue; const c = parseCsvLine(lines[i]); const row = {}; for (const h of head) row[h] = c[ix[h]]; out.push(row); }
    status.sources[`${kind}_${season}.csv`] = { ...(status.sources[`${kind}_${season}.csv`] || {}), rows: out.length };
    return out;
  }
  // Season bundle: games (schedule), stats (per team-game), teams (division/conference by team id).
  async function season(s, { current = false } = {}) {
    const [sched, logs, teams] = await Promise.all([csv('schedule', s, current), csv('gamelog', s, current), csv('teams', s, current)]);
    const div = {}; for (const t of teams) div[t.team_id] = { division: t.division, conference: t.conference, name: t.pos_team };
    const games = sched.map((g) => { const hs = num(g.home_score), as = num(g.away_score); return { id: g.game_id, season: Number(g.season), week: Number(g.week), type: Number(g.season_type), date: g.game_date, neutral: g.neutral_site === 'true' || g.neutral_site === 'TRUE', conf: g.conference_competition === 'true' || g.conference_competition === 'TRUE', homeId: g.home_id, awayId: g.away_id, home: g.home_team, away: g.away_team, homeAbbr: g.home_abbreviation, awayAbbr: g.away_abbreviation, hs, as, result: hs != null && as != null ? hs - as : null, total: hs != null && as != null ? hs + as : null, final: g.status === 'STATUS_FINAL' || (hs != null && as != null && !(hs === 0 && as === 0) && Date.parse(g.game_date) < now() - 4 * 3600e3), hdiv: div[g.home_id]?.division || null, adiv: div[g.away_id]?.division || null, hconf: div[g.home_id]?.conference || null, aconf: div[g.away_id]?.conference || null }; });
    const stats = []; const seen = new Set();
    for (const r of logs) { const key = r.game_id + '|' + r.team_id; if (seen.has(key)) continue; seen.add(key);
      stats.push({ gid: r.game_id, teamId: r.team_id, oppId: r.opponent_id, home: r.is_home === 'true' || r.is_home === 'TRUE', pf: num(r.points_for), pa: num(r.points_against), epa: num(r.EPA_per_play), repa: num(r.EPA_rushing_per_play), pepa: num(r.EPA_passing_per_play), fdr: num(r.first_downs_created_rate), expl: num(r.EPA_explosive_rate), ypp: num(r.yards_per_play), st: num(r.EPA_special_teams), plays: num(r.scrimmage_plays) }); }
    return { season: s, games, stats, teams: div };
  }
  /* ---------- ESPN odds per game: median close of real books (home-favoured positive), and one book's opener ---------- */
  async function odds(gameIds, { max = 600, concurrency = 6 } = {}) {
    const dest = file('odds.json'); let store = {};
    try { store = JSON.parse(await fsp.readFile(dest, 'utf8')); } catch {}
    const todo = gameIds.filter((id) => !(id in store)).slice(0, max);
    let i = 0; const worker = async () => { while (i < todo.length) { const id = todo[i++]; try { store[id] = await espnOdds(id); } catch { store[id] = null; } } };
    await Promise.all(Array.from({ length: concurrency }, worker));
    if (todo.length) await fsp.writeFile(dest, JSON.stringify(store));
    status.sources['odds.json'] = { games: Object.keys(store).length, withClose: Object.values(store).filter((o) => o?.close != null).length, withOpen: Object.values(store).filter((o) => o?.open != null).length };
    return store;
  }
  async function espnOdds(id) {
    const r = await fetch(ESPN_ODDS(id), { signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error('espn ' + r.status);
    const d = await r.json(); const am = (x) => { const v = Number(String(x?.american ?? x?.alternateDisplayValue ?? '').replace('EVEN', '100')); return Number.isFinite(v) ? v : null; };
    const closes = [], totals = []; let open = null, openTotal = null, openBook = null, openRank = 99;
    // Opener preference follows the research (ESPN BET 2024-25, DraftKings 2026, then others); a 0 opener is a placeholder
    // and an opener more than 14 pts (20 for totals) from that book's own current number is a data error (write-up's rule).
    const PREF = [/espn bet/i, /draft ?kings/i, /bovada/i, /caesars/i, /mgm/i, /fanduel/i];
    for (const it of d.items || []) {
      const name = it.provider?.name || ''; if (NOT_BOOKS.test(name)) continue;
      const sp = num(it.spread); if (sp != null && Math.abs(sp) < 60) closes.push(-sp);          // ESPN spread is the home number; flip to home-favoured positive
      const ou = num(it.overUnder); if (ou != null && ou > 20 && ou < 120) totals.push(ou);
      const rank = PREF.findIndex((re) => re.test(name)); const r = rank < 0 ? 50 : rank;
      const ho = am(it.homeTeamOdds?.open?.pointSpread); const ot = Number(it.open?.total?.alternateDisplayValue ?? NaN);
      const cur = sp != null ? -sp : null;
      if (ho != null && Math.abs(ho) < 60 && r < openRank && !(ho === 0 && (cur == null || Math.abs(cur) > 3)) && (cur == null || Math.abs(-ho - cur) <= 14)) { open = -ho; openBook = name; openRank = r; }
      if (Number.isFinite(ot) && ot > 20 && ot < 120 && (openTotal == null || r < openRank) && (ou == null || Math.abs(ot - ou) <= 20)) openTotal = ot;
    }
    const med = (a) => { if (!a.length) return null; const v = [...a].sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
    return { close: med(closes), closeTotal: med(totals), books: closes.length, open, openTotal, openBook };
  }
  return { season, odds, status, dir };
}
