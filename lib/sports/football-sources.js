// Football data sources shared by the NFL and NCAAF engines: ESPN (schedule, scores, situation, summary, injuries),
// Action Network (consensus/open/books, betting splits, ticket counts, rotation numbers), Pinnacle guest API (sharp
// prices + limits), Open-Meteo (kickoff weather), nflverse (key numbers). All cached; failures return null.
import zlib from 'node:zlib';
import { fetchJson, fetchText, cached } from '../fetch.js';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football';
const CORE = 'https://sports.core.api.espn.com/v2/sports/football/leagues';
const AN = 'https://api.actionnetwork.com/web/v2/scoreboard';
const PIN = 'https://guest.api.arcadia.pinnacle.com/0.1';
const PIN_KEY = 'CmX2KcMrXuFmNg6YFbmTxE0y9CIrOi0R';
export const LEAGUE = { nfl: { espn: 'nfl', an: 'nfl', pin: 889, extra: '' }, ncaaf: { espn: 'college-football', an: 'ncaaf', pin: 880, extra: '&groups=80&limit=300' } };
export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

/* ---------- ESPN ---------- */
export async function scoreboard(sport, { season, type, week } = {}, ttlMs = 30e3) {
  const L = LEAGUE[sport]; const qs = week ? `?week=${week}&seasontype=${type || 2}&dates=${season}${L.extra}` : `?x=1${L.extra}`;
  return cached(`fb:sb:${sport}:${season}:${type}:${week}`, ttlMs, async () => { const r = await fetchJson(`${ESPN}/${L.espn}/scoreboard${qs}`); if (!r.ok) throw r.error; return { json: r.json, fetchedAt: Date.now() }; });
}
// The scoreboard with no week or date in the address. ESPN serves it about eight seconds fresher than the dated one
// (measured side by side on a live game), so live games take their score, clock and situation from here.
export async function scoreboardNow(sport, ttlMs = 2500) {
  const L = LEAGUE[sport]; const qs = L.extra ? `?${L.extra.slice(1)}` : '';
  return cached(`fb:sbnow:${sport}`, ttlMs, async () => { const r = await fetchJson(`${ESPN}/${L.espn}/scoreboard${qs}`); if (!r.ok) throw r.error; return { json: r.json, fetchedAt: Date.now() }; });
}
export async function summary(sport, eventId, ttlMs = 60e3) {
  return cached(`fb:sum:${sport}:${eventId}`, ttlMs, async () => { const r = await fetchJson(`${ESPN}/${LEAGUE[sport].espn}/summary?event=${eventId}`); if (!r.ok) throw r.error; return r.json; });
}
export async function injuries(sport) {
  return cached(`fb:inj:${sport}`, 10 * 60e3, async () => {
    const r = await fetchJson(`${ESPN}/${LEAGUE[sport].espn}/injuries`); if (!r.ok) throw r.error;
    const byTeam = {};
    for (const t of r.json.injuries || []) byTeam[String(t.id)] = (t.injuries || []).map((i) => ({ name: i.athlete?.displayName || '', pos: i.athlete?.position?.abbreviation || '', status: i.status || '', date: i.date || null, comment: i.shortComment || i.longComment || '', type: i.type?.description || i.details?.type || '', returnDate: i.details?.returnDate || null, id: String(i.athlete?.id || '') }));
    return { byTeam, at: Date.now() };
  });
}
export async function espnOdds(sport, eventId) {
  return cached(`fb:odds:${sport}:${eventId}`, 60e3, async () => {
    const r = await fetchJson(`${CORE}/${LEAGUE[sport].espn}/events/${eventId}/competitions/${eventId}/odds?limit=50`); if (!r.ok) throw r.error;
    const num = (x) => { const n = Number(typeof x === 'string' ? x.replace('+', '') : x); return Number.isFinite(n) ? n : null; };
    return (r.json.items || []).map((it) => ({ provider: it.provider?.name || '', fetchedAt: new Date().toISOString(), homeML: num(it.homeTeamOdds?.moneyLine), awayML: num(it.awayTeamOdds?.moneyLine), homeSpread: num(it.spread), homeSpreadOdds: num(it.homeTeamOdds?.spreadOdds), awaySpreadOdds: num(it.awayTeamOdds?.spreadOdds), total: num(it.overUnder), overOdds: num(it.overOdds), underOdds: num(it.underOdds), link: (it.links || []).find((l) => /desktop/.test((l.rel || []).join(' ')))?.href || null }));
  });
}
// NCAAF conference id → short name (ESPN core groups), cached for a day.
export async function conferences(season) {
  return cached(`fb:confs:${season}`, 24 * 3600e3, async () => {
    const out = {};
    for (const parent of [80, 81]) {
      const r = await fetchJson(`${CORE}/college-football/seasons/${season}/types/2/groups/${parent}/children?limit=60`); if (!r.ok) continue;
      await Promise.all((r.json.items || []).map(async (it) => { const g = await fetchJson(it.$ref); if (g.ok) out[String(g.json.id)] = { name: g.json.name, short: g.json.shortName || g.json.abbreviation || g.json.name, fbs: parent === 80 }; }));
    }
    return out;
  });
}

/* ---------- Action Network ---------- */
// Book ids → THE.BOARD keys. 15 consensus, 30 open; the rest are the books' NJ/NY/PA skins (prices match the national board).
export const AN_BOOKS = { 15: 'cons', 30: 'open', 68: 'dk', 69: 'fd', 75: 'mgm', 444: 'mgm', 123: 'czr', 49: 'czr', 79: 'bet365', 972: 'betrivers', 247: 'unibet', 2724: 'hardrock', 2988: 'fanatics', 4620: 'thescore', 4693: 'ballybet' };
const AN_PREFER = { mgm: '444', czr: '49' }; // the Nevada skins win when both are present
export async function anScoreboard(sport, { season, week }, ttlMs = 30e3) {
  const L = LEAGUE[sport]; const ids = Object.keys(AN_BOOKS).join(',');
  return cached(`fb:an:${sport}:${season}:${week}`, ttlMs, async () => {
    const r = await fetchJson(`${AN}/${L.an}?bookIds=${ids}&periods=event${week != null ? `&week=${week}` : ''}&season=${season}${sport === 'ncaaf' ? '&division=FBS' : ''}`, { timeoutMs: 15_000 });
    if (!r.ok) throw r.error;
    const games = [];
    for (const g of r.json.games || []) {
      const home = (g.teams || []).find((t) => t.id === g.home_team_id), away = (g.teams || []).find((t) => t.id === g.away_team_id);
      const books = {};
      for (const [bid, mk] of Object.entries(g.markets || {})) {
        const key = AN_BOOKS[bid]; const ev = mk.event; if (!key || !ev) continue;
        if (books[key] && AN_PREFER[key] && AN_PREFER[key] !== bid) continue; // keep the preferred skin
        const side = (rows, s) => (rows || []).find((x) => x.side === s && !x.is_alt_market);
        const sh = side(ev.spread, 'home'), sa = side(ev.spread, 'away'), to = side(ev.total, 'over'), tu = side(ev.total, 'under'), mh = side(ev.moneyline, 'home'), ma = side(ev.moneyline, 'away');
        books[key] = {
          s: sh?.value ?? (sa ? -sa.value : null), so: [sh?.odds ?? null, sa?.odds ?? null], t: to?.value ?? tu?.value ?? null, to: [to?.odds ?? null, tu?.odds ?? null], ml: [mh?.odds ?? null, ma?.odds ?? null],
          splits: key === 'cons' ? { s: pct(sh), t: pct(to), ml: pct(mh) } : undefined,
          deeplinks: { s: [sh?.deeplink_id, sa?.deeplink_id], t: [to?.deeplink_id, tu?.deeplink_id], ml: [mh?.deeplink_id, ma?.deeplink_id] },
          status: [sh, sa, to, tu, mh, ma].some((x) => x && x.line_status && x.line_status !== 'normal') ? 'suspended' : 'active',
        };
      }
      games.push({ id: g.id, start: g.start_time, status: g.status, home: { id: home?.id, abbr: home?.abbr, name: home?.full_name }, away: { id: away?.id, abbr: away?.abbr, name: away?.full_name }, rot: { home: g.home_rotation_number || null, away: g.away_rotation_number || null }, tickets: g.num_bets ?? null, books });
    }
    return { games, fetchedAt: Date.now() };
  });
}
// Action Network zeroes both percentages when it has no split (and once a game is live); that is no data, not 100/0.
const pct = (row) => { const b = row?.bet_info; if (!b) return null; const tix = b.tickets?.percent ?? null, money = b.money?.percent ?? null; return (tix || money) ? { tix, money } : null; };
export function matchAn(anGames, homeName, awayName, homeAbbr, awayAbbr) {
  const h = norm(homeName), a = norm(awayName);
  return anGames.find((g) => norm(g.home.name) === h && norm(g.away.name) === a) || anGames.find((g) => g.home.abbr === homeAbbr && g.away.abbr === awayAbbr) || anGames.find((g) => norm(g.home.name).endsWith(h.slice(-6)) && norm(g.away.name).endsWith(a.slice(-6))) || null;
}

/* ---------- Pinnacle ---------- */
export async function pinnacle(sport, ttlMs = 45e3) {
  const league = LEAGUE[sport].pin;
  return cached(`fb:pin:${sport}`, ttlMs, async () => {
    const h = { 'X-API-Key': PIN_KEY, Accept: 'application/json' };
    const [m, k] = await Promise.all([fetchJson(`${PIN}/leagues/${league}/matchups`, { headers: h, timeoutMs: 20_000 }), fetchJson(`${PIN}/leagues/${league}/markets/straight`, { headers: h, timeoutMs: 20_000 })]);
    if (!m.ok || !k.ok) throw m.error || k.error;
    const byId = {};
    for (const x of m.json) { if (x.type !== 'matchup' || x.parent) continue; const home = x.participants?.find((p) => p.alignment === 'home'), away = x.participants?.find((p) => p.alignment === 'away'); if (!home || !away) continue; byId[x.id] = { id: x.id, start: x.startTime, live: !!x.isLive, home: home.name, away: away.name, markets: {} }; }
    for (const mk of k.json) { const g = byId[mk.matchupId]; if (!g || mk.isAlternate || mk.status !== 'open') continue; const p = (d) => mk.prices?.find((x) => x.designation === d); const period = mk.period === 0 ? 'full' : mk.period === 1 ? 'h1' : null; if (!period) continue; const limit = mk.limits?.find((l) => l.type === 'maxRiskStake')?.amount ?? null; const slot = (g.markets[period] ||= { limit: null }); slot.limit = Math.max(slot.limit || 0, limit || 0) || slot.limit;
      if (mk.type === 'spread') { const hp = p('home'), ap = p('away'); slot.s = hp?.points ?? null; slot.so = [hp?.price ?? null, ap?.price ?? null]; }
      else if (mk.type === 'total') { const o = p('over'), u = p('under'); slot.t = o?.points ?? null; slot.to = [o?.price ?? null, u?.price ?? null]; }
      else if (mk.type === 'moneyline') { slot.ml = [p('home')?.price ?? null, p('away')?.price ?? null]; }
      else if (mk.type === 'team_total') { const o = p('over'), u = p('under'); (slot.tt ||= {})[mk.side === 'home' ? 'home' : 'away'] = { pts: o?.points ?? null, over: o?.price ?? null, under: u?.price ?? null }; }
      slot.version = Math.max(slot.version || 0, mk.version || 0);
    }
    return { games: Object.values(byId), fetchedAt: Date.now() };
  });
}
export function matchPin(pinGames, homeName, awayName) {
  // Each side may be a list of candidate names (ESPN full name, location, short name). Exact first, then one name containing the other.
  const ALIAS = { appstate: 'appalachianstate', olemiss: 'mississippi', louisiana: 'louisianalafayette', ulmonroe: 'louisianamonroe', miami: 'miamifl', miamioh: 'miamiohio', hawaii: 'hawaii', usc: 'southerncalifornia', lsu: 'lsu', smu: 'smu', tcu: 'tcu', byu: 'byu', utsa: 'utsa', utep: 'utep', unlv: 'unlv', ucf: 'ucf', fiu: 'fiu', fau: 'floridaatlantic', umass: 'massachusetts', uconn: 'connecticut', pitt: 'pittsburgh', sanjosestate: 'sanjosestate', southernmiss: 'southernmississippi', texasam: 'texasaandm', texasaandm: 'texasam', jacksonvillestate: 'jacksonvillestate' };
  const expand = (list) => list.flatMap((c) => [c, ALIAS[c]].filter(Boolean));
  const H = expand([].concat(homeName).filter(Boolean).map(norm)), A = expand([].concat(awayName).filter(Boolean).map(norm));
  const eq = (x, list) => list.some((c) => c === x);
  const near = (x, list) => list.some((c) => c.length >= 4 && x.length >= 4 && (x === c || x.startsWith(c) || c.startsWith(x) || x.endsWith(c) || c.endsWith(x)));
  return pinGames.find((g) => eq(norm(g.home), H) && eq(norm(g.away), A)) || pinGames.find((g) => near(norm(g.home), H) && near(norm(g.away), A)) || null;
}

/* ---------- Open-Meteo ---------- */
export async function geocode(city, state) {
  return cached(`geo:${city}:${state}`, 30 * 24 * 3600e3, async () => {
    const r = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=5&language=en&format=json`); if (!r.ok) throw r.error;
    const rs = r.json.results || []; const pick = rs.find((x) => state && (x.admin1_code === state || (x.admin1 || '').startsWith(state))) || rs.find((x) => x.country_code === 'US') || rs[0];
    return pick ? { lat: pick.latitude, lon: pick.longitude } : null;
  });
}
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle', 61: 'Rain', 63: 'Rain', 65: 'Heavy rain', 71: 'Snow', 73: 'Snow', 75: 'Heavy snow', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 95: 'Thunderstorms' };
export async function kickoffWeather(city, state, startIso) {
  const geo = await geocode(city, state).catch(() => null); if (!geo) return null;
  const key = `wx:${geo.lat.toFixed(2)}:${geo.lon.toFixed(2)}`;
  const fc = await cached(key, 60 * 60e3, async () => { const r = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation_probability,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph&forecast_days=10&past_days=1&timezone=UTC`); if (!r.ok) throw r.error; return r.json.hourly; }).catch(() => null);
  if (!fc) return null;
  const t = Date.parse(startIso); if (!Number.isFinite(t)) return null;
  const want = new Date(t).toISOString().slice(0, 13); const i = fc.time.findIndex((x) => x.startsWith(want)); if (i < 0) return null;
  const dir = fc.wind_direction_10m[i]; return { temp: Math.round(fc.temperature_2m[i]), wind: Math.round(fc.wind_speed_10m[i]), gust: Math.round(fc.wind_gusts_10m[i]), dir: COMPASS[Math.round(((dir % 360) / 45)) % 8], pop: fc.precipitation_probability[i] ?? 0, cond: WMO[fc.weather_code[i]] || '', src: 'Open-Meteo', at: Date.now() };
}

/* ---------- nflverse key numbers ---------- */
export async function nflKeyNumbers(season) {
  return cached(`keys:nfl:${season}`, 24 * 3600e3, async () => {
    const r = await fetch('https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv.gz', { redirect: 'follow' }); if (!r.ok) throw new Error('nflverse ' + r.status);
    const csv = zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString('utf8'); const lines = csv.split('\n'); const head = lines[0].split(','); const ix = Object.fromEntries(head.map((h, i) => [h, i]));
    const margin = {}, total = {}; let n = 0;
    for (const l of lines.slice(1)) { const c = l.split(','); if (c[ix.season] !== String(season) || c[ix.game_type] !== 'REG') continue; const res = Number(c[ix.result]), tot = Number(c[ix.total]); if (!Number.isFinite(res) || !Number.isFinite(tot) || c[ix.result] === '') continue; n++; margin[Math.abs(res)] = (margin[Math.abs(res)] || 0) + 1; total[tot] = (total[tot] || 0) + 1; }
    return { season, n, margin, total, built: Date.now() };
  });
}
