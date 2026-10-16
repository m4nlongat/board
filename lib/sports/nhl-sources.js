// NHL data sources: the league's public API (schedule, scores, goals, boxscores, standings), ESPN (injuries, DraftKings
// lines), MoneyPuck (goalie xG). Every fetcher is cached and never throws; callers get null on failure.
import { fetchJson, fetchText, cached, parseCsv } from '../fetch.js';

const NHL = 'https://api-web.nhle.com/v1';
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl';
const CORE = 'https://sports.core.api.espn.com/v2/sports/hockey/leagues/nhl';

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const teamFullName = (t) => `${t?.placeName?.default || ''} ${t?.commonName?.default || t?.name?.default || ''}`.trim();

export async function scheduleWeek(date) {
  return cached(`nhl:sched:${date}`, 10 * 60e3, async () => {
    const r = await fetchJson(`${NHL}/schedule/${date}`);
    if (!r.ok) throw r.error;
    const days = {};
    for (const d of r.json.gameWeek || []) days[d.date] = (d.games || []).map((g) => ({ ...g, slateDate: d.date }));
    return { days, meta: { regularSeasonStartDate: r.json.regularSeasonStartDate, regularSeasonEndDate: r.json.regularSeasonEndDate, preSeasonStartDate: r.json.preSeasonStartDate } };
  });
}
export async function scoreDay(date, live) {
  return cached(`nhl:score:${date}`, live ? 4e3 : 60e3, async () => {
    const r = await fetchJson(`${NHL}/score/${date}`);
    if (!r.ok) throw r.error;
    return { games: r.json.games || [], fetchedAt: Date.now() };
  });
}
export async function boxscore(id, ttl = 30e3) {
  return cached(`nhl:box:${id}`, ttl, async () => { const r = await fetchJson(`${NHL}/gamecenter/${id}/boxscore`); if (!r.ok) throw r.error; return r.json; });
}
export async function landing(id, ttl = 10 * 60e3) {
  return cached(`nhl:landing:${id}`, ttl, async () => { const r = await fetchJson(`${NHL}/gamecenter/${id}/landing`); if (!r.ok) throw r.error; return r.json; });
}
export async function standings() {
  return cached('nhl:standings', 10 * 60e3, async () => {
    const r = await fetchJson(`${NHL}/standings/now`); if (!r.ok) throw r.error;
    const byAbbr = {};
    for (const s of r.json.standings || []) byAbbr[s.teamAbbrev?.default] = { gp: s.gamesPlayed, w: s.wins, l: s.losses, otl: s.otLosses, gf: s.goalFor, ga: s.goalAgainst, l10w: s.l10Wins, l10l: s.l10Losses, streak: `${s.streakCode || ''}${s.streakCount || ''}`, record: `${s.wins}-${s.losses}-${s.otLosses}` };
    return byAbbr;
  });
}
export async function clubSchedule(abbr) {
  return cached(`nhl:club:${abbr}`, 12 * 3600e3, async () => {
    const r = await fetchJson(`${NHL}/club-schedule-season/${abbr}/now`); if (!r.ok) throw r.error;
    return (r.json.games || []).map((g) => ({ id: String(g.id), date: g.gameDate, start: g.startTimeUTC, type: g.gameType, state: g.gameState, home: g.homeTeam?.abbrev, away: g.awayTeam?.abbrev }));
  });
}
// Rest profile for a team before a given game date: rest days since its previous game, back-to-back, three games in four days.
export function restProfile(games, abbr, gameDate) {
  const played = (games || []).filter((g) => g.type >= 2 && g.date < gameDate).sort((a, b) => a.date.localeCompare(b.date));
  if (!played.length) return { backToBack: false, threeInFour: false, restDays: null };
  const dayMs = 86400e3; const t = Date.parse(gameDate + 'T12:00:00Z');
  const prev = played[played.length - 1]; const restDays = Math.round((t - Date.parse(prev.date + 'T12:00:00Z')) / dayMs) - 1;
  const inWindow = played.filter((g) => t - Date.parse(g.date + 'T12:00:00Z') <= 3 * dayMs).length;
  return { backToBack: restDays === 0, threeInFour: inWindow >= 2, restDays: Math.max(0, restDays) };
}
export async function injuries() {
  return cached('nhl:injuries', 10 * 60e3, async () => {
    const r = await fetchJson(`${ESPN}/injuries`); if (!r.ok) throw r.error;
    const byTeam = {};
    for (const t of r.json.injuries || []) {
      byTeam[norm(t.displayName)] = (t.injuries || []).map((i) => ({ name: i.athlete?.displayName || '', pos: i.athlete?.position?.abbreviation || '', status: i.status || '', date: i.date || null, comment: i.shortComment || i.longComment || '', type: i.details?.type || '', returnDate: i.details?.returnDate || null }));
    }
    return { byTeam, at: Date.now() };
  });
}
export const injuriesFor = (inj, fullName) => inj?.byTeam?.[norm(fullName)] || [];

// ESPN scoreboard for a date → events keyed by normalized team names, for odds lookups.
export async function espnEvents(date) {
  return cached(`nhl:espn:${date}`, 5 * 60e3, async () => {
    const r = await fetchJson(`${ESPN}/scoreboard?dates=${date.replace(/-/g, '')}`); if (!r.ok) throw r.error;
    const out = [];
    for (const e of r.json.events || []) { const c = e.competitions?.[0]; if (!c) continue; const home = c.competitors.find((x) => x.homeAway === 'home'), away = c.competitors.find((x) => x.homeAway === 'away'); out.push({ id: e.id, start: e.date, home: norm(home?.team?.displayName), away: norm(away?.team?.displayName), homeAbbr: home?.team?.abbreviation, awayAbbr: away?.team?.abbreviation }); }
    return out;
  });
}
export function matchEspnEvent(events, homeFull, awayFull) {
  const h = norm(homeFull), a = norm(awayFull);
  return (events || []).find((e) => e.home === h && e.away === a) || (events || []).find((e) => e.home.endsWith(h.split(/\s/).pop()) && e.away === a) || null;
}
// ESPN per-event odds (every provider ESPN carries; DraftKings for the NHL).
export async function espnOdds(eventId) {
  return cached(`nhl:odds:${eventId}`, 60e3, async () => {
    const r = await fetchJson(`${CORE}/events/${eventId}/competitions/${eventId}/odds?limit=50`); if (!r.ok) throw r.error;
    const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : null; };
    const fetchedAt = new Date().toISOString();
    return (r.json.items || []).map((it) => ({
      provider: it.provider?.name || '', providerId: String(it.provider?.id || ''), fetchedAt,
      homeML: num(it.homeTeamOdds?.moneyLine), awayML: num(it.awayTeamOdds?.moneyLine),
      homeSpread: num(it.spread), homeSpreadOdds: num(it.homeTeamOdds?.spreadOdds), awaySpreadOdds: num(it.awayTeamOdds?.spreadOdds),
      total: num(it.overUnder), overOdds: num(it.overOdds), underOdds: num(it.underOdds),
      openHomeML: num(it.homeTeamOdds?.open?.moneyLine?.american?.replace?.('+', '') ?? it.homeTeamOdds?.open?.moneyLine), openAwayML: num(it.awayTeamOdds?.open?.moneyLine?.american?.replace?.('+', '') ?? it.awayTeamOdds?.open?.moneyLine),
      openSpread: num(it.open?.pointSpread?.home?.line ?? it.homeTeamOdds?.open?.pointSpread?.american?.replace?.('+', '')), openTotal: num(it.open?.total?.over?.line?.replace?.(/^o/i, '') ?? it.open?.overUnder),
      link: (it.links || []).find((l) => /desktop/.test((l.rel || []).join(' ')) && /bets/.test((l.rel || []).join(' ')))?.href || null,
    }));
  });
}
export const BOOK_KEY_BY_PROVIDER = [[/draft ?kings/i, 'dk'], [/fanduel/i, 'fd'], [/betmgm|mgm/i, 'mgm'], [/caesars|william hill/i, 'czr'], [/pinnacle/i, 'pin'], [/bet365/i, 'bet365'], [/unibet/i, 'unibet'], [/bovada/i, 'bovada'], [/betrivers|sugarhouse/i, 'betrivers'], [/hard rock/i, 'hardrock'], [/fanatics/i, 'fanatics'], [/westgate|superbook/i, 'wg'], [/circa/i, 'circa'], [/station/i, 'stn'], [/south ?point/i, 'sp'], [/wynn/i, 'wynn'], [/betonline/i, 'betonline'], [/bet ?rivers/i, 'betrivers'], [/espn ?bet/i, 'espnbet'], [/betway/i, 'betway'], [/ladbrokes/i, 'ladbrokes'], [/paddy/i, 'paddypower'], [/sky ?bet/i, 'skybet'], [/bwin/i, 'bwin'], [/betfair/i, 'betfair'], [/novig/i, 'novig'], [/ps3838/i, 'ps3838']];
export const bookKeyFor = (providerName) => (BOOK_KEY_BY_PROVIDER.find(([re]) => re.test(providerName || '')) || [null, null])[1];

// MoneyPuck goalie season summary → GSAx per 100 shots on goal (all situations).
export async function moneypuckGoalies(season) {
  return cached(`nhl:mp:${season}`, 6 * 3600e3, async () => {
    const r = await fetchText(`https://moneypuck.com/moneypuck/playerData/seasonSummary/${season}/regular/goalies.csv`, { timeoutMs: 20_000 });
    if (!r.ok) throw r.error || new Error('moneypuck unavailable');
    const by = {};
    for (const row of parseCsv(r.text)) {
      if (row.situation !== 'all') continue;
      const xg = Number(row.xGoals), ga = Number(row.goals), sog = Number(row.ongoal), gp = Number(row.games_played);
      by[String(row.playerId)] = { name: row.name, team: row.team, gp, sog, gsax: xg - ga, gsax100: sog > 0 ? Math.round(((xg - ga) / sog) * 100 * 100) / 100 : null };
    }
    return by;
  });
}
