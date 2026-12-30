// Each player's real results in his last games, next to the line on the Props page: "over 6.5 in 8 of the last 10".
// Source: ESPN's team rosters (to find the player) and player game logs (his box-score line in every game he played).
// Nothing is estimated. A player the roster does not have, or a stat the game log does not carry, simply has no results.
// Serves GET /api/form/:sport/:game (everyone with a prop in that game) and GET /api/form/:sport?p=game:who,... (a few).
import { json, notFound } from './http.js';
import { cached, fetchJson } from './fetch.js';
import { teamScore, norm } from './match.js';

const API = 'https://site.web.api.espn.com/apis';
const LEAGUE = { nfl: 'football/nfl', ncaaf: 'football/college-football', nhl: 'hockey/nhl', mlb: 'baseball/mlb' };
export const KEEP = 20;                       // games shown at most
const TEAMS_TTL = 24 * 3600e3, ROSTER_TTL = 6 * 3600e3, LOG_TTL = 2 * 3600e3, OLD_TTL = 24 * 3600e3, AT_ONCE = 8, MAX_ASK = 48;

// Prop stat -> the box-score columns that add up to it. A column in [brackets] counts as zero when the log leaves it out
// (a back with no catches); `need` columns must be there or the stat is unknown. "a-b" columns read "made-tried".
const F = {
  passing_yards: ['passingYards'], passing_completions: ['completions'], passing_attempts: ['passingAttempts'], passing_touchdowns: ['passingTouchdowns'], passing_interceptions: ['interceptions'], passing_longestCompletion: ['longPassing'],
  rushing_yards: ['rushingYards'], rushing_attempts: ['rushingAttempts'], rushing_longestRush: ['longRushing'],
  receiving_yards: ['receivingYards'], receiving_receptions: ['receptions'], receiving_longestReception: ['longReception'],
  'rushing+receiving_yards': ['rushingYards', 'receivingYards'], 'passing+rushing_yards': ['passingYards', 'rushingYards'], touchdowns: ['rushingTouchdowns', '[receivingTouchdowns]'],
  defense_sacks: ['sacks'], defense_combinedTackles: ['totalTackles'], kicking_totalPoints: ['totalKickingPoints'], fieldGoals_made: ['fieldGoalsMade-fieldGoalAttempts'],
};
export const COLUMNS = {
  nfl: F, ncaaf: F,
  // SportsGameOdds calls a hockey goal a "point".
  nhl: { points: ['goals'], assists: ['assists'], 'goals+assists': ['points'], shots_onGoal: ['shotsTotal'], 'powerPlay_goals+assists': ['powerPlayGoals', 'powerPlayAssists'], goalie_saves: ['saves'] },
  mlb: {
    batting_hits: ['hits'], batting_homeRuns: ['homeRuns'], batting_RBI: ['RBIs'], batting_doubles: ['doubles'], batting_basesOnBalls: ['walks'], batting_strikeouts: ['strikeouts'], batting_stolenBases: ['stolenBases'], points: ['runs'], 'batting_hits+runs+rbi': ['hits', 'runs', 'RBIs'],
    pitching_strikeouts: ['strikeouts'], pitching_earnedRuns: ['earnedRuns'], pitching_hits: ['hits'], pitching_basesOnBalls: ['walks'],
  },
};
// The same column name means one thing for a batter and another for a pitcher (or a passer and a safety), so a stat is only
// read from a log that has this column too.
const NEEDS = (stat) => stat.startsWith('batting_') || stat === 'points_mlb' ? 'atBats' : stat.startsWith('pitching_') ? 'innings' : stat === 'passing_interceptions' ? 'passingAttempts' : stat === 'defense_sacks' ? 'totalTackles' : null;

const cell = (s) => { if (s == null || s === '' || s === '-' || s === '--') return null; const m = String(s).match(/^-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : null; };
export function valueOf(sport, stat, names, stats) {
  const cols = COLUMNS[sport]?.[stat]; if (!cols) return null;
  const need = NEEDS(sport === 'mlb' && stat === 'points' ? 'points_mlb' : stat); if (need && !names.includes(need)) return null;
  let sum = 0;
  for (const c0 of cols) { const opt = c0.startsWith('['), c = opt ? c0.slice(1, -1) : c0, i = names.indexOf(c), v = i < 0 ? null : cell(stats[i]); if (v == null) { if (opt) continue; return null; } sum += v; }
  return sum;
}

// One ESPN game log -> the games he played, newest first: { id, d, opp, at, res, score, season, stats }. Preseason is left out.
export function parseLog(j) {
  const names = j?.names || [], out = new Map();
  for (const s of j?.seasonTypes || []) {
    if (/pre-?season|spring/i.test(s.displayName || '')) continue;
    for (const c of s.categories || []) for (const e of c.events || []) {
      const g = j.events?.[e.eventId]; if (!g || !g.gameDate || !g.gameResult || out.has(e.eventId)) continue;
      out.set(e.eventId, { id: String(e.eventId), d: g.gameDate, opp: g.opponent?.abbreviation || '', at: g.atVs === '@' ? 1 : 0, res: String(g.gameResult).slice(0, 1), score: g.score || '', season: s.displayName || '', stats: e.stats || [] });
    }
  }
  return { names, games: [...out.values()].sort((a, b) => Date.parse(b.d) - Date.parse(a.d)) };
}
// The stats of one or two logs (this season, then last) as columns of numbers aligned with one list of games.
export function columns(sport, logs, keep = KEEP) {
  const games = [], v = {}; const seen = new Set();
  for (const L of logs) for (const g of L.games) {
    if (games.length >= keep || seen.has(g.id)) continue; seen.add(g.id);
    const { stats, id, ...row } = g; games.push(row);
    for (const stat of Object.keys(COLUMNS[sport] || {})) (v[stat] ||= []).push(valueOf(sport, stat, L.names, stats));
  }
  for (const k of Object.keys(v)) if (v[k].every((x) => x == null)) delete v[k];
  return { games, v };
}

const plain = (s) => norm(String(s || '').replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/gi, ''));
// The one roster player with this name; null when nobody or two people fit.
export function findPlayer(roster, name) {
  const full = roster.filter((p) => norm(p.name) === norm(name)); if (full.length === 1) return full[0]; if (full.length > 1) return null;
  const k = plain(name), loose = roster.filter((p) => plain(p.name) === k); if (loose.length === 1) return loose[0]; if (loose.length) return null;
  // "Mitch Marner" against "Mitchell Marner": same last name, one first name starting with the other, nobody else like it.
  const cut = (s) => { const w = String(s).replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/gi, '').trim().split(/\s+/); return [norm(w[0]), norm(w.slice(1).join(''))]; };
  const [f, l] = cut(name); if (f.length < 3) return null;
  const near = roster.filter((p) => { const [a, b] = cut(p.name); return b === l && a.length >= 3 && (a.startsWith(f) || f.startsWith(a)); });
  return near.length === 1 ? near[0] : null;
}

async function pool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch { out[k] = null; } } })); return out; }

export function createForm({ game, get = async (url) => { const r = await fetchJson(url, { timeoutMs: 8000 }); if (!r.ok) throw r.error; return r.json; }, now = () => Date.now() }) {
  const stats = { players: 0, missing: 0, at: null, error: null };
  const site = (sport, rest) => `${API}/site/v2/sports/${LEAGUE[sport]}/${rest}`;
  const teams = (sport) => cached(`form:teams:${sport}`, TEAMS_TTL, async () => ((await get(site(sport, 'teams?limit=1000'))).sports?.[0]?.leagues?.[0]?.teams || []).map(({ team: t }) => ({ id: t.id, full: t.displayName, place: t.location, abbr: t.abbreviation, logo: t.logos?.[0]?.href || null })));
  async function teamOf(sport, t) {
    const T = await teams(sport), pro = sport !== 'ncaaf'; let best = null, top = 0, tie = false;
    for (const x of T) { const s = Math.max(teamScore(t.name, x.full, { aShort: pro ? t.abbr : null, bShort: pro ? x.abbr : null, pro }) * 2, !pro && norm(t.name) === norm(x.place) ? 7 : 0); if (s > top) { best = x; top = s; tie = false; } else if (s && s === top) tie = true; }
    return top >= 4 && !tie ? best : null;
  }
  const roster = (sport, id) => cached(`form:roster:${sport}:${id}`, ROSTER_TTL, async () => ((await get(site(sport, `teams/${id}/roster`))).athletes || []).flatMap((a) => a.items || [a]).map((a) => ({ id: a.id, name: a.fullName || a.displayName, pos: a.position?.abbreviation || '', no: a.jersey || null, head: a.headshot?.href ? 1 : 0 })));
  const log = (sport, id, season) => cached(`form:log:${sport}:${id}:${season || ''}`, season ? OLD_TTL : LOG_TTL, async () => parseLog(await get(`${API}/common/v3/sports/${LEAGUE[sport]}/athletes/${id}/gamelog${season ? `?season=${season}` : ''}`)));
  // ESPN names a hockey season by the year it ends in, the others by the year they start in.
  const lastSeason = (sport) => { const d = new Date(now()), y = d.getUTCFullYear(), m = d.getUTCMonth(); return sport === 'nhl' ? (m >= 8 ? y : y - 1) : sport === 'mlb' ? (m >= 2 ? y - 1 : y - 2) : (m >= 7 ? y - 1 : y - 2); };

  async function player(sport, team, name) {
    if (!team) return null; const p = findPlayer(await roster(sport, team.id), name); if (!p) return null;
    const L = [await log(sport, p.id)]; if (L[0].games.length < KEEP) { try { L.push(await log(sport, p.id, lastSeason(sport))); } catch { /* this season is enough */ } }
    return { id: p.id, pos: p.pos, no: p.no, head: p.head ? `https://a.espncdn.com/combiner/i?img=/i/headshots/${LEAGUE[sport].split('/')[1]}/players/full/${p.id}.png&w=144&h=105` : null, ...columns(sport, L) };
  }
  async function people(sport, g, whos) {
    const [H, A] = await Promise.all([teamOf(sport, g.home), teamOf(sport, g.away)]), players = {};
    const got = await pool(whos, AT_ONCE, (w) => { const p = g.players[w]; return p ? player(sport, p.home === 1 ? H : p.home === 0 ? A : null, p.name) : null; });
    whos.forEach((w, i) => { if (got[i]) players[w] = got[i]; });
    stats.players += whos.length; stats.missing += whos.length - Object.keys(players).length; stats.at = now();
    return { players, logos: { home: H?.logo || null, away: A?.logo || null } };
  }
  // What a player finished with in the game that started at `start`: { v } with his number, { out: true } when his log has
  // moved past that day without him, or null when it is not known (yet).
  async function result(sport, { home, away, name, stat, start }) {
    const t = Date.parse(start || ''); if (!Number.isFinite(t) || !COLUMNS[sport]?.[stat]) return null;
    const found = [];
    for (const team of [home, away]) { const T = await teamOf(sport, { name: team, abbr: null }); const p = T && findPlayer(await roster(sport, T.id), name); if (p) found.push(p); }
    if (found.length !== 1) return null;
    const L = await log(sport, found[0].id), near = L.games.find((g) => Math.abs(Date.parse(g.d) - t) < 10 * 3600e3);
    if (near) { const v = valueOf(sport, stat, L.names, near.stats); return v == null ? null : { v }; }
    return L.games.some((g) => Date.parse(g.d) > t + 10 * 3600e3) ? { out: true } : null;
  }
  // A player's picture and which side he is on, when exactly one of the two rosters has him.
  async function face(sport, { home, away, name }) {
    if (!LEAGUE[sport]) return null; const found = [];
    for (const [side, team] of [['home', home], ['away', away]]) { const T = await teamOf(sport, { name: team, abbr: null }); const p = T && findPlayer(await roster(sport, T.id), name); if (p) found.push({ side, p }); }
    if (found.length !== 1) return null; const { side, p } = found[0];
    return { team: side, img: p.head ? `https://a.espncdn.com/combiner/i?img=/i/headshots/${LEAGUE[sport].split('/')[1]}/players/full/${p.id}.png&w=144&h=105` : null };
  }
  async function handle(req, res, ctx) {
    const m = ctx.url.pathname.match(/^\/api\/form\/([a-z]+)(?:\/([A-Za-z0-9_-]{1,64}))?$/); if (!m) return false; const sport = m[1]; if (!LEAGUE[sport]) return notFound(req, res), true;
    try {
      if (m[2]) { const g = game(sport, m[2]); if (!g) return notFound(req, res), true; return json(req, res, 200, { sport, id: m[2], ...(await people(sport, g, Object.keys(g.players))) }), true; }
      const by = new Map(); for (const x of String(ctx.url.searchParams.get('p') || '').split(',').slice(0, MAX_ASK)) { const i = x.indexOf(':'); if (i > 0) { const id = x.slice(0, i); by.set(id, [...(by.get(id) || []), x.slice(i + 1)]); } }
      const out = {}; for (const [id, whos] of by) { const g = game(sport, id); if (g) out[id] = await people(sport, g, [...new Set(whos)]); }
      return json(req, res, 200, { sport, games: out }), true;
    } catch (e) { stats.error = e.message; return json(req, res, 502, { error: 'The game logs did not answer.' }), true; }
  }
  return { handle, people, result, face, health: () => stats };
}
