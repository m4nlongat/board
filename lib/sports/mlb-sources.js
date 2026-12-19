// MLB data sources: MLB Stats API (schedule, live feed, win probability, content, people, leaders, teams, venues),
// Baseball Savant (Statcast per play), Action Network + Pinnacle (lines), ESPN (injuries), Open-Meteo (weather).
import { fetchJson, cached } from '../fetch.js';
import { kickoffWeather, geocode } from './football-sources.js';

const API = 'https://statsapi.mlb.com/api/v1';
const PIN = 'https://guest.api.arcadia.pinnacle.com/0.1';
const PIN_KEY = 'CmX2KcMrXuFmNg6YFbmTxE0y9CIrOi0R';
const AN = 'https://api.actionnetwork.com/web/v2/scoreboard/mlb';
export const AN_BOOKS = { 15: 'cons', 30: 'open', 68: 'dk', 69: 'fd', 75: 'mgm', 444: 'mgm', 123: 'czr', 49: 'czr', 79: 'bet365', 972: 'betrivers', 247: 'unibet', 2724: 'hardrock', 2988: 'fanatics', 4620: 'thescore', 4693: 'ballybet' };
const AN_PREFER = { mgm: '444', czr: '49' };
export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export async function schedule(date, ttl = 30e3) {
  return cached(`mlb:sched:${date}`, ttl, async () => {
    const r = await fetchJson(`${API}/schedule?sportId=1&date=${date}&hydrate=linescore,probablePitcher,team,venue(fieldInfo,location),weather,broadcasts(all)`); if (!r.ok) throw r.error;
    return { games: (r.json.dates || []).flatMap((d) => d.games || []), fetchedAt: Date.now() };
  });
}
export async function liveFeed(pk, ttl) {
  return cached(`mlb:live:${pk}`, ttl, async () => { const r = await fetchJson(`${API}.1/game/${pk}/feed/live`, { timeoutMs: 12_000 }); if (!r.ok) throw r.error; return { json: r.json, fetchedAt: Date.now() }; });
}
export async function winProbability(pk, ttl) {
  return cached(`mlb:wp:${pk}`, ttl, async () => { const r = await fetchJson(`${API}/game/${pk}/winProbability`); if (!r.ok) throw r.error; return r.json; });
}
export async function content(pk, ttl = 120e3) {
  return cached(`mlb:content:${pk}`, ttl, async () => {
    const r = await fetchJson(`${API}/game/${pk}/content`); if (!r.ok) throw r.error;
    const items = r.json.highlights?.highlights?.items || [];
    return items.filter((it) => it.type === 'video').map((it) => {
      const mp4s = (it.playbacks || []).filter((p) => /mp4/i.test(p.name) && /\.mp4$/i.test(p.url)); const best = mp4s.find((p) => /1280x720/.test(p.url) && /4000K/.test(p.url)) || mp4s.find((p) => /1280x720/.test(p.url)) || mp4s[0];
      const players = (it.keywordsAll || []).filter((k) => k.type === 'player_id').map((k) => String(k.value));
      return { title: it.title || '', description: it.description || '', dur: it.duration || '', date: it.date, mp4: best?.url || null, thumb: it.image?.cuts?.[0]?.src || null, players, isHomer: /\b(homer|home run|homers|grand slam|solo shot|two-run shot|three-run shot|walk-off)/i.test(`${it.title} ${it.description}`) && !/highlights|recap|every call|discusses|on his|talks|interview|condensed/i.test(it.title) };
    });
  });
}
export async function savant(pk, ttl) {
  return cached(`mlb:savant:${pk}`, ttl, async () => {
    const r = await fetchJson(`https://baseballsavant.mlb.com/gf?game_pk=${pk}`, { timeoutMs: 15_000, headers: { Referer: 'https://baseballsavant.mlb.com/' } }); if (!r.ok) throw r.error;
    const j = r.json; const byPlay = {}; const pitches = [];
    for (const side of ['team_home', 'team_away']) for (const p of j[side] || []) { pitches.push(p); }
    for (const p of j.exit_velocity || []) byPlay[p.play_id] = p;
    return { byPlay, pitches, fetchedAt: Date.now() };
  });
}
export async function venue(id) {
  return cached(`mlb:venue:${id}`, 7 * 24 * 3600e3, async () => { const r = await fetchJson(`${API}/venues/${id}?hydrate=location,fieldInfo`); if (!r.ok) throw r.error; const v = r.json.venues?.[0]; return v ? { id: v.id, name: v.name, lat: v.location?.defaultCoordinates?.latitude ?? null, lon: v.location?.defaultCoordinates?.longitude ?? null, city: v.location?.city, state: v.location?.stateAbbrev, field: v.fieldInfo || null } : null; });
}
export async function weatherAt(v, startIso, roof) {
  if (!v) return null; if (roof === 'Dome') return { roof: 'Dome', src: 'Venue', at: Date.now() };
  const w = v.lat != null && v.lon != null ? await (async () => { const fc = await cached(`wx:${v.lat.toFixed(2)}:${v.lon.toFixed(2)}`, 3600e3, async () => { const r = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${v.lat}&longitude=${v.lon}&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation_probability,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph&forecast_days=7&past_days=1&timezone=UTC`); if (!r.ok) throw r.error; return r.json.hourly; }).catch(() => null); if (!fc) return null; const want = new Date(startIso).toISOString().slice(0, 13); const i = fc.time.findIndex((x) => x.startsWith(want)); if (i < 0) return null; const C = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']; return { temp: Math.round(fc.temperature_2m[i]), wind: Math.round(fc.wind_speed_10m[i]), gust: Math.round(fc.wind_gusts_10m[i]), dir: C[Math.round(((fc.wind_direction_10m[i] % 360) / 45)) % 8], pop: fc.precipitation_probability[i] ?? 0 }; })() : (v.city ? await kickoffWeather(v.city, v.state || '', startIso).catch(() => null) : null);
  return w ? { ...w, roof: roof || 'Open', src: 'Open-Meteo', at: Date.now() } : null;
}
export async function teams() {
  return cached('mlb:teams', 24 * 3600e3, async () => { const r = await fetchJson(`${API}/teams?sportId=1`); if (!r.ok) throw r.error; return (r.json.teams || []).map((t) => ({ id: t.id, abbr: t.abbreviation, name: t.teamName, full: t.name })).sort((a, b) => a.abbr.localeCompare(b.abbr)); });
}
export async function leaders(season) {
  return cached(`mlb:leaders:${season}`, 3 * 60e3, async () => {
    const r = await fetchJson(`${API}/stats/leaders?leaderCategories=homeRuns,hits,runsBattedIn,stolenBases&season=${season}&sportId=1&limit=20&statGroup=hitting`); if (!r.ok) throw r.error;
    const T = await teams().catch(() => []); const abbr = (id) => T.find((t) => t.id === id)?.abbr || '';
    const cats = {}; for (const l of r.json.leagueLeaders || []) cats[l.leaderCategory] = (l.leaders || []).map((x) => ({ rank: x.rank, value: Number(x.value), id: x.person?.id, name: x.person?.fullName, teamId: x.team?.id, abbr: abbr(x.team?.id) }));
    return { season: String(season), cats, at: Date.now() };
  });
}
export async function person(id, season) {
  return cached(`mlb:person:${id}:${season}`, 10 * 60e3, async () => { const r = await fetchJson(`${API}/people/${id}?hydrate=stats(group=[hitting,pitching],type=[season,gameLog],season=${season}),currentTeam`); if (!r.ok) throw r.error; return r.json.people?.[0] || null; });
}
export async function vsPlayer(b, p) {
  return cached(`mlb:vs:${b}:${p}`, 6 * 3600e3, async () => { const r = await fetchJson(`${API}/people/${b}/stats?stats=vsPlayer&opposingPlayerId=${p}&group=hitting`); if (!r.ok) throw r.error; const tot = (r.json.stats || []).find((s) => s.type?.displayName === 'vsPlayerTotal'); return tot?.splits?.[0]?.stat || null; });
}
export async function injuries() {
  return cached('mlb:injuries', 10 * 60e3, async () => {
    const r = await fetchJson('https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/injuries'); if (!r.ok) throw r.error;
    const byName = {};
    for (const t of r.json.injuries || []) byName[norm(t.displayName)] = (t.injuries || []).map((i) => ({ name: i.athlete?.displayName || '', pos: i.athlete?.position?.abbreviation || '', status: i.status || '', date: i.date || null, comment: i.shortComment || i.longComment || '', type: i.details?.type || '', returnDate: i.details?.returnDate || null }));
    return { byName, at: Date.now() };
  });
}
export async function anDay(date, ttl = 30e3) {
  return cached(`mlb:an:${date}`, ttl, async () => {
    const r = await fetchJson(`${AN}?bookIds=${Object.keys(AN_BOOKS).join(',')}&periods=event&date=${date.replace(/-/g, '')}`, { timeoutMs: 15_000 }); if (!r.ok) throw r.error;
    const games = [];
    for (const g of r.json.games || []) {
      const home = (g.teams || []).find((t) => t.id === g.home_team_id), away = (g.teams || []).find((t) => t.id === g.away_team_id);
      const books = {};
      for (const [bid, mk] of Object.entries(g.markets || {})) {
        const key = AN_BOOKS[bid]; const ev = mk.event; if (!key || !ev) continue; if (books[key] && AN_PREFER[key] && AN_PREFER[key] !== bid) continue;
        const side = (rows, s) => (rows || []).find((x) => x.side === s && !x.is_alt_market);
        const sh = side(ev.spread, 'home'), sa = side(ev.spread, 'away'), to = side(ev.total, 'over'), tu = side(ev.total, 'under'), mh = side(ev.moneyline, 'home'), ma = side(ev.moneyline, 'away');
        const pct = (row) => row?.bet_info ? { tix: row.bet_info.tickets?.percent ?? null, money: row.bet_info.money?.percent ?? null } : null;
        books[key] = { ml: [mh?.odds ?? null, ma?.odds ?? null], rl: sh?.value != null ? { line: sh.value, odds: [sh?.odds ?? null, sa?.odds ?? null] } : null, t: (to?.value ?? tu?.value) != null ? { line: to?.value ?? tu?.value, odds: [to?.odds ?? null, tu?.odds ?? null] } : null, splits: key === 'cons' ? { ml: pct(mh), rl: pct(sh), t: pct(to) } : undefined, status: [sh, sa, to, tu, mh, ma].some((x) => x && x.line_status && x.line_status !== 'normal') ? 'suspended' : 'active', live: !![sh, mh, to].find((x) => x?.is_live) };
      }
      games.push({ id: g.id, start: g.start_time, status: g.status, home: { abbr: home?.abbr, name: home?.full_name }, away: { abbr: away?.abbr, name: away?.full_name }, tickets: g.num_bets ?? null, books });
    }
    return { games, fetchedAt: Date.now() };
  });
}
export const matchAn = (games, homeFull, awayFull, homeAbbr, awayAbbr) => { const h = norm(homeFull), a = norm(awayFull); return games.find((g) => norm(g.home.name) === h && norm(g.away.name) === a) || games.find((g) => g.home.abbr === homeAbbr && g.away.abbr === awayAbbr) || games.find((g) => norm(g.home.name).endsWith(h.slice(-5)) && norm(g.away.name).endsWith(a.slice(-5))) || null; };
export async function pinnacle(ttl = 45e3) {
  return cached('mlb:pin', ttl, async () => {
    const h = { 'X-API-Key': PIN_KEY, Accept: 'application/json' };
    const [m, k] = await Promise.all([fetchJson(`${PIN}/leagues/246/matchups`, { headers: h, timeoutMs: 20_000 }), fetchJson(`${PIN}/leagues/246/markets/straight`, { headers: h, timeoutMs: 20_000 })]);
    if (!m.ok || !k.ok) throw m.error || k.error;
    const byId = {};
    for (const x of m.json) { if (x.type !== 'matchup' || x.parent) continue; const home = x.participants?.find((p) => p.alignment === 'home'), away = x.participants?.find((p) => p.alignment === 'away'); if (!home || !away) continue; byId[x.id] = { id: x.id, start: x.startTime, live: !!x.isLive, home: home.name, away: away.name, markets: {} }; }
    for (const mk of k.json) { const g = byId[mk.matchupId]; if (!g || mk.isAlternate || mk.status !== 'open') continue; const period = mk.period === 0 ? 'full' : mk.period === 1 ? 'f5' : null; if (!period) continue; const p = (d) => mk.prices?.find((x) => x.designation === d); const slot = (g.markets[period] ||= {}); const limit = mk.limits?.find((l) => l.type === 'maxRiskStake')?.amount; if (limit) slot.limit = Math.max(slot.limit || 0, limit);
      if (mk.type === 'spread') { const hp = p('home'), ap = p('away'); slot.rl = { line: hp?.points ?? null, odds: [hp?.price ?? null, ap?.price ?? null] }; }
      else if (mk.type === 'total') { const o = p('over'), u = p('under'); slot.t = { line: o?.points ?? null, odds: [o?.price ?? null, u?.price ?? null] }; }
      else if (mk.type === 'moneyline') slot.ml = [p('home')?.price ?? null, p('away')?.price ?? null];
      else if (mk.type === 'team_total') { const o = p('over'), u = p('under'); (slot.tt ||= {})[mk.side === 'home' ? 'home' : 'away'] = { pts: o?.points ?? null, over: o?.price ?? null, under: u?.price ?? null }; }
    }
    return { games: Object.values(byId), fetchedAt: Date.now() };
  });
}
export const matchPin = (games, homeFull, awayFull) => { const h = norm(homeFull), a = norm(awayFull); return games.find((g) => norm(g.home) === h && norm(g.away) === a) || games.find((g) => norm(g.home).endsWith(h.slice(-6)) && norm(g.away).endsWith(a.slice(-6))) || null; };
// Last season's finals → key numbers (winning margin, combined runs, per-team runs).
export async function keyNumbers(season) {
  return cached(`mlb:keys:${season}`, 24 * 3600e3, async () => {
    const r = await fetchJson(`${API}/schedule?sportId=1&season=${season}&gameType=R&hydrate=linescore&fields=dates,games,gamePk,status,abstractGameState,teams,home,away,score`, { timeoutMs: 40_000 }); if (!r.ok) throw r.error;
    const margin = {}, total = {}, runs = {}; let n = 0;
    for (const d of r.json.dates || []) for (const g of d.games || []) { if (g.status?.abstractGameState !== 'Final') continue; const h = g.teams?.home?.score, a = g.teams?.away?.score; if (h == null || a == null) continue; n++; const m = Math.abs(h - a); margin[m] = (margin[m] || 0) + 1; total[h + a] = (total[h + a] || 0) + 1; runs[h] = (runs[h] || 0) + 1; runs[a] = (runs[a] || 0) + 1; }
    return { season, n, margin, total, runs, built: Date.now() };
  });
}
