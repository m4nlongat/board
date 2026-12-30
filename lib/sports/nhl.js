// NHL board engine: builds the `api/day` slate the original front end expects, streams it over SSE, serves game rooms,
// tickets, bet links and telemetry. Data: NHL public API, ESPN (DraftKings lines, injuries), MoneyPuck (goalie xG).
import { comparable, withConfirmed } from '../bookrules.js';
import { booksByData } from '../bookorder.js';
import fsp from 'node:fs/promises';
import { json, redirect, readBody } from '../http.js';
import { SseHub } from '../sse.js';
import { createBets } from '../bets.js';
import { recordTelemetry } from '../telemetry.js';
import * as src from './nhl-sources.js';
import path from 'node:path';
import { createLoader as createVasLoader } from './nhl-vas-data.js';
import { createXg } from './nhl-xg.js';
import { createEngine as createVasEngine, MODEL_VERSION as VAS_REFIT } from './nhl-vas.js';
import { shootouts } from './nhl-shootouts.js';

const DAY = 86400e3;
const MODEL_VERSION = 'nhl-baseline-logit-v2';
const VAS_MODEL = 'nhl-vas-portable-v2';
const FRESH_MS = 600_000;

const etDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const shift = (ymd, n) => new Date(Date.parse(ymd + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const american = (p) => { if (!(p > 0 && p < 1)) return null; const v = p >= 0.5 ? (-100 * p) / (1 - p) : (100 * (1 - p)) / p; return Math.abs(v) > 2500 ? null : Math.round(v); };
const implied = (a) => { const n = Number(a); if (!Number.isFinite(n) || n === 0) return null; return n > 0 ? 100 / (n + 100) : -n / (-n + 100); };
const round = (x, d = 4) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
const toiSec = (s) => { const m = String(s || '').match(/^(\d+):(\d+)$/); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };

export async function create({ sport, root, store, activity, fourcodds }) {
  const BOOKS = JSON.parse(await fsp.readFile(new URL('../catalog/nhl-books.json', import.meta.url), 'utf8'));
  const hub = new SseHub();
  const starters = store.get('nhl_starters', {});       // gameId -> { home: {id,name,toi}, away: {...} }
  const lineHist = store.get('nhl_linehist', {});       // gameId -> { dk: { ml: [[t,null,homePrice]], s: [[t,line,homePrice]], t: [[t,line,overPrice]] } }
  const days = new Map();                                 // date -> { payload, builtAt, json }
  const gameDate = new Map();                             // gameId -> date
  const linkIndex = new Map();                            // bet_link id -> url
  let scheduleError = null, scheduleAt = 0, lastBuildMs = 0;
  const bets = createBets({ store, sport, onChange: () => pushBets() });

  /* ---------- VAS model: refit of docs/research-nhl.md on MoneyPuck team logs + ESPN moneyline openers ---------- */
  const vasEngine = createVasEngine({ log: (m) => console.log(m) });
  const xg = createXg({ dir: path.join(store.dir, 'nhl-xg'), log: (m) => console.log(m) });
  const vasLoader = createVasLoader({ dir: path.join(store.dir, 'nhl-vas'), log: (...a) => console.warn('nhl-vas loader:', ...a), xg });
  const vasAnchors = store.get('nhl_vas_anchors', {});   // gameId -> { openHomeProb, openHome, openAway, pModel, at }
  const soStore = shootouts(store.dir, (m) => console.warn('nhl-vas:', m));
  const vasState = { building: false, builtAt: null, lastError: null, history: null, check: null };
  async function vasBuild() {
    if (vasState.building) return; vasState.building = true;
    try {
      const logs = await vasLoader.teamLogs({ minSeason: 2021 });
      // No team logs (MoneyPuck blocked and the play-by-play fallback empty) means nothing to fit: report it, keep the board.
      if (!logs?.length) { vasState.lastError = 'No NHL team game logs (MoneyPuck and the NHL play-by-play fallback both empty); model not built'; return; }
      const pad = (n) => String(n).padStart(2, '0'); const dates = []; const today = new Date();
      for (let y = 2023; y <= today.getUTCFullYear(); y++) for (let d = new Date(Date.UTC(y, 9, 1)); d <= new Date(Date.UTC(y + 1, 5, 30)) && d <= today; d.setUTCDate(d.getUTCDate() + 1)) dates.push(`${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`);
      const store2 = await vasLoader.odds(dates, { max: 1200, concurrency: 6 });
      const odds = {}; for (const [d, evs] of Object.entries(store2.byDate)) for (const e of evs) { const o = store2.games[e.id]; if (o) odds[`${d}|${e.home}|${e.away}`] = o; }
      const cur = Math.max(...logs.map((r) => r.season));
      const upcoming = [...(days.get(etDate())?.payload.week.games || [])].filter((g) => g.state === 'pre').map((g) => ({ gid: g.id, season: cur, date: etDate().replace(/-/g, ''), home: g.home.abbr, away: g.away.abbr }));
      if (!vasState.check) vasState.check = [cur - 1].map((s) => vasEngine.check({ logs, odds, season: s, so: soStore.map }));
      const stats = vasEngine.build({ logs, odds, upcoming, fitThrough: cur - 1, so: soStore.map });
      // Shootout winners not on disk yet are fetched in the background; the model is rebuilt once they are known.
      soStore.load(vasEngine.league.rows).then((got) => { if (got) setTimeout(vasBuild, 1000); }).catch(() => {});
      vasState.builtAt = new Date().toISOString(); vasState.lastError = null; vasState.history = { season: cur, teamGames: logs.length, odds: vasLoader.status.sources['odds.json'], stats };
    } catch (err) { vasState.lastError = String(err?.message || err); console.error('nhl-vas build:', err); }
    finally { vasState.building = false; }
  }
  setTimeout(vasBuild, 4000).unref?.(); const vasTimer = setInterval(vasBuild, 12 * 3600e3); vasTimer.unref?.();
  function vasReadFor({ id, home, away, date, mkt, books, pregame = true }) {
    if (!vasState.builtAt) return { status: vasState.lastError ? 'ERROR' : 'LOADING', note: vasState.lastError || 'Model history is still loading.' };
    let anchor = vasAnchors[id] || null;
    if (!anchor && mkt != null && pregame) { const r0 = vasEngine.read({ gid: id, home, away }); if (r0.status === 'OK') { const ref = books.pin?.integrity?.ml || books.dk?.integrity?.ml || null; anchor = vasAnchors[id] = { openHomeProb: mkt, openHome: ref?.home?.american_odds ?? null, openAway: ref?.away?.american_odds ?? null, pModel: r0.pHome, at: Date.now() }; store.save('nhl_vas_anchors'); } }
    return vasEngine.read({ gid: id, home, away, anchor, current: { homeProb: mkt } });
  }
  const vasHealth = () => ({ model: VAS_REFIT, status: vasState.builtAt ? 'ON' : vasState.lastError ? 'ERROR' : 'LOADING', builtAt: vasState.builtAt, building: vasState.building, history: vasState.history, data: vasLoader.status, lastError: vasState.lastError, refitCheck: vasState.check, proven: null, note: 'Refit of the research write-up (team vector only; goalie history and the shot-map CNN are not ported). Rule: predicted move >= 0.08 logit.' });

  /* ---------- model ---------- */
  function teamStrength(st) { if (!st || !st.gp) return { gd: 0, n: 0 }; const gd = (st.gf - st.ga) / st.gp; return { gd: gd * (st.gp / (st.gp + 10)), n: st.gp }; }
  function model(home, away, stand, goalies) {
    const h = teamStrength(stand[home.abbr]), a = teamStrength(stand[away.abbr]);
    const gH = goalies.home?.gsax100, gA = goalies.away?.gsax100;
    const goalieEdge = Number.isFinite(gH) && Number.isFinite(gA) ? round(gH - gA, 2) : Number.isFinite(gH) ? round(gH, 2) : Number.isFinite(gA) ? round(-gA, 2) : 0;
    const lineupEdge = round(h.gd - a.gd, 4);
    const logit = 0.17 + 0.45 * lineupEdge + 0.1 * goalieEdge;
    return { pHome: round(sigmoid(logit), 6), goalieEdge, lineupEdge, inputs: { home: h, away: a } };
  }

  /* ---------- goalies: projected starters from recent boxscores ---------- */
  async function recordStarters(gameId) {
    if (starters[gameId]) return starters[gameId];
    const box = await src.boxscore(gameId, 24 * 3600e3).catch(() => null);
    if (!box || !['FINAL', 'OFF'].includes(box.gameState)) return null;
    const pick = (side) => { const gs = (box.playerByGameStats?.[side]?.goalies || []).map((g) => ({ id: String(g.playerId), name: g.name?.default || '', toi: toiSec(g.toi), saves: g.saves, shots: g.shotsAgainst })).sort((x, y) => y.toi - x.toi); const starter = gs[0] || null; return starter ? { id: starter.id, name: starter.name, toi: starter.toi, dressed: gs.map((g) => ({ id: g.id, name: g.name, toi: g.toi })) } : null; };
    const rec = { home: pick('homeTeam'), away: pick('awayTeam'), homeAbbr: box.homeTeam?.abbrev, awayAbbr: box.awayTeam?.abbrev, date: box.gameDate };
    starters[gameId] = rec; store.save('nhl_starters'); return rec;
  }
  async function teamStarterHistory(abbr, beforeDate, n = 10) {
    const sched = await src.clubSchedule(abbr).catch(() => null);
    if (!sched) return [];
    const past = sched.filter((g) => g.type >= 2 && g.date < beforeDate && ['FINAL', 'OFF'].includes(g.state)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, n);
    const out = [];
    for (const g of past) { const rec = await recordStarters(g.id); if (!rec) continue; const side = rec.homeAbbr === abbr ? 'home' : 'away'; if (rec[side]) out.push({ date: g.date, ...rec[side] }); }
    return out;
  }
  function project(history, backToBack) {
    if (!history.length) return null;
    const counts = new Map();
    for (const h of history) counts.set(h.id, (counts.get(h.id) || 0) + 1);
    const names = new Map(history.map((h) => [h.id, h.name]));
    const dressed = new Map(); for (const h of history) for (const d of h.dressed || []) dressed.set(d.id, d.name);
    let choice = history[0].id;
    if (backToBack) { const other = [...dressed.keys()].filter((id) => id !== history[0].id).sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0))[0]; if (other) choice = other; }
    else { const recent = history.slice(0, 5); const top = [...new Set(recent.map((h) => h.id))].sort((a, b) => recent.filter((h) => h.id === b).length - recent.filter((h) => h.id === a).length)[0]; if (top) choice = top; }
    const starts10 = counts.get(choice) || 0, starts20 = starts10;
    return { id: choice, name: names.get(choice) || dressed.get(choice) || '#' + choice, share10: round(Math.min(1, starts10 / Math.min(10, Math.max(history.length, 1))), 2), share20: round(Math.min(1, starts20 / Math.min(20, Math.max(history.length, 1))), 2), backToBack: backToBack && history[0].id === choice, lastStart: history[0].date };
  }

  /* ---------- odds → quotes in the original "integrity" shape ---------- */
  function quote({ odds, line, book, side, mkt, eventId, isLive, link, fetchedAt, source = 'espn', observedAt = null }) {
    if (!Number.isFinite(odds) || Math.abs(odds) < 100) return null;
    const id = `${eventId}:${book}:${mkt}:${side}`;
    if (link) linkIndex.set(id, link);
    const fetched = typeof fetchedAt === 'number' ? new Date(fetchedAt).toISOString() : fetchedAt;
    const obs = observedAt ? new Date(observedAt).toISOString() : null;
    const age = Date.now() - Date.parse(obs || fetched);
    return { american_odds: odds, line_value: line, source_observed_at: obs, provider_received_at: fetched, timestamp_kind: obs ? 'SOURCE_OBSERVED' : 'FEED_DELIVERY', market_status: 'active', is_live: !!isLive, provider_event_id: String(eventId), provider_quote_id: id, optionMarketId: null, optionId: null, bet_link: { provider: source, id, book, ...(link ? { url: link } : {}) }, provider_channel: source, pair_id: `${source}:${book}:${eventId}:${mkt}:${line ?? 'ml'}`, max_bet: null, source, sportsbook: book, freshness: age <= FRESH_MS ? 'FRESH' : 'STALE', reason_code: obs ? null : 'MISSING_SOURCE_TIMESTAMP', max_age_ms: FRESH_MS, conflicted: false, ...(obs ? { age_ms: age } : {}) };
  }
  // Books from Action Network (every major book) and Pinnacle (the sharp reference), in the same per-selection shape.
  function extraBooks(anG, an, pinG, pin, eventId, isLive) {
    const out = {};
    const add = (book, L, source, fetchedAt, observedAt) => {
      const q = (odds, line, side, mkt) => quote({ odds, line, book, side, mkt, eventId, isLive, fetchedAt, source, observedAt });
      const integ = {};
      if (L.ml?.[0] != null && L.ml?.[1] != null) integ.ml = { away: q(L.ml[1], null, 'away', 'ml'), home: q(L.ml[0], null, 'home', 'ml') };
      if (L.s != null && L.so?.[0] != null && L.so?.[1] != null) integ.s = { away: q(L.so[1], -L.s, 'away', 's'), home: q(L.so[0], L.s, 'home', 's') };
      if (comparable('nhl', book, 't') && L.t != null && L.to?.[0] != null && L.to?.[1] != null) integ.t = { over: q(L.to[0], L.t, 'over', 't'), under: q(L.to[1], L.t, 'under', 't') };
      for (const m of Object.keys(integ)) { for (const sd of Object.keys(integ[m])) if (!integ[m][sd]) delete integ[m][sd]; if (!Object.keys(integ[m]).length) delete integ[m]; }
      if (Object.keys(integ).length) out[book] = { integrity: integ };
    };
    if (anG) for (const [k, L] of Object.entries(anG.books)) { if (k === 'cons' || k === 'open' || L.status !== 'active') continue; add(k, L, 'an', an.fetchedAt, an.fetchedAt); }
    const pf = pinG?.markets?.full; if (pf) add('pin', pf, 'pin', pin.fetchedAt, pin.fetchedAt);
    return out;
  }
  function booksFor(oddsItems, eventId, isLive, gid) {
    const out = {}; const ref = { open: {}, close: {}, history: {} };
    for (const o of oddsItems || []) {
      const book = src.bookKeyFor(o.provider); if (!book) continue;
      const q = (odds, line, side, mkt) => quote({ odds, line, book, side, mkt, eventId, isLive, link: o.link, fetchedAt: o.fetchedAt });
      const integ = {};
      if (o.homeML != null || o.awayML != null) integ.ml = { away: q(o.awayML, null, 'away', 'ml'), home: q(o.homeML, null, 'home', 'ml') };
      if (o.homeSpread != null) integ.s = { away: q(o.awaySpreadOdds, -o.homeSpread, 'away', 's'), home: q(o.homeSpreadOdds, o.homeSpread, 'home', 's') };
      if (o.total != null) integ.t = { over: q(o.overOdds, o.total, 'over', 't'), under: q(o.underOdds, o.total, 'under', 't') };
      for (const m of Object.keys(integ)) for (const s of Object.keys(integ[m])) if (!integ[m][s]) delete integ[m][s];
      if (Object.keys(integ).length) out[book] = { integrity: integ };
      // openers from ESPN + our own observed history
      const open = {};
      if (o.openHomeML != null && o.openAwayML != null) open.ml = { line: null, prices: [o.openHomeML, o.openAwayML] };
      if (o.openSpread != null && o.openHomeSpreadOdds != null && o.openAwaySpreadOdds != null) open.s = { line: o.openSpread, prices: [o.openHomeSpreadOdds, o.openAwaySpreadOdds] };
      if (o.openTotal != null && o.openOverOdds != null && o.openUnderOdds != null) open.t = { line: o.openTotal, prices: [o.openOverOdds, o.openUnderOdds] };
      if (Object.keys(open).length) ref.open[book] = open;
      const now = Date.now(); const h = (lineHist[gid] ||= {}); const hb = (h[book] ||= {});
      const push = (m, line, price) => { if (price == null) return; const arr = (hb[m] ||= []); const last = arr[arr.length - 1]; if (!last || last[1] !== line || last[2] !== price) { arr.push([now, line, price]); if (arr.length > 400) arr.shift(); store.save('nhl_linehist'); } };
      push('ml', null, o.homeML); push('s', o.homeSpread, o.homeSpreadOdds); push('t', o.total, o.overOdds);
      ref.history[book] = hb;
    }
    return { books: out, reference: Object.keys(ref.open).length || Object.keys(ref.history).length ? ref : null };
  }
  function marketProb(books) {
    const ps = [];
    for (const b of Object.values(books)) { const ml = b.integrity?.ml; const h = implied(ml?.home?.american_odds), a = implied(ml?.away?.american_odds); if (h != null && a != null && ml.home.freshness === 'FRESH') ps.push(h / (h + a)); }
    if (!ps.length) return null; ps.sort((x, y) => x - y); return ps[Math.floor(ps.length / 2)];
  }
  function bestPrice(books, side) {
    let best = null;
    for (const [key, b] of Object.entries(books)) { const q = b.integrity?.ml?.[side]; if (!q || q.freshness !== 'FRESH') continue; if (!best || q.american_odds > best.odds) best = { odds: q.american_odds, book: key }; }
    return best;
  }

  /* ---------- the slate ---------- */
  async function buildDay(date) {
    const live = [...(days.get(date)?.payload?.week?.games || [])].some((g) => g.state === 'in');
    const [sched, score, stand, inj, events] = await Promise.all([
      src.scheduleWeek(date).then((s) => { scheduleError = null; scheduleAt = Date.now(); return s; }).catch((e) => { scheduleError = 'NHL schedule unavailable: ' + (e?.message || e); return null; }),
      src.scoreDay(date, live).catch(() => null), src.standings().catch(() => ({})), src.injuries().catch(() => null), src.espnEvents(date).catch(() => []),
    ]);
    const list = sched?.days?.[date] || [];
    const season = list[0]?.season || score?.games?.[0]?.season || seasonFor(date);
    const mp = (await src.moneypuckGoalies(String(season).slice(0, 4)).catch(() => null)) || {};
    const [an, pin] = await Promise.all([src.anDay(date).catch(() => null), src.pinnacle().catch(() => null)]);
    const scoreById = new Map((score?.games || []).map((g) => [String(g.id), g]));
    const games = [];
    for (const sg of list) {
      const id = String(sg.id); gameDate.set(id, date);
      const sc = scoreById.get(id);
      const stateRaw = sc?.gameState || sg.gameState;
      const state = ['LIVE', 'CRIT'].includes(stateRaw) ? 'in' : ['FINAL', 'OFF'].includes(stateRaw) ? 'post' : 'pre';
      const final = state === 'post';
      const team = (t, scT) => ({ id: t.id, abbr: t.abbrev, name: src.teamFullName(t) || t.name?.default || t.abbrev, score: scT?.score ?? (final || state === 'in' ? Number(t.score ?? 0) : null), sog: scT?.sog ?? null, logo: t.logo || null, loc: t.placeName?.default || null });
      const home = team(sg.homeTeam, sc?.homeTeam), away = team(sg.awayTeam, sc?.awayTeam);
      const pd = sc?.periodDescriptor || sg.periodDescriptor || {};
      const clock = sc?.clock || null;
      const detail = state === 'pre' ? (sg.gameScheduleState === 'PPD' ? 'Postponed' : 'Scheduled') : state === 'in' ? (clock?.inIntermission ? `Intermission` : `P${pd.number || 1} · ${clock?.timeRemaining || ''}`.trim()) : pd.periodType === 'SO' ? 'Final/SO' : pd.periodType === 'OT' ? 'Final/OT' : 'Final';
      const ev = src.matchEspnEvent(events, home.name, away.name);
      const oddsItems = ev && state !== 'post' ? await src.espnOdds(ev.id).catch(() => []) : [];
      const { books: espnBooks, reference } = booksFor(oddsItems, ev?.id || id, state === 'in', id);
      const anG = an ? src.matchAn(an.games, home.name, away.name) : null, pinG = pin ? src.matchPin(pin.games, home.name, away.name) : null;
      const books = state === 'post' ? espnBooks : { ...extraBooks(anG, an, pinG, pin, ev?.id || id, state === 'in'), ...espnBooks };
      // rest & goalies
      const [hs, as] = await Promise.all([src.clubSchedule(home.abbr).catch(() => null), src.clubSchedule(away.abbr).catch(() => null)]);
      const schedule = { home: src.restProfile(hs, home.abbr, date), away: src.restProfile(as, away.abbr, date) };
      const [hHist, aHist] = await Promise.all([teamStarterHistory(home.abbr, date), teamStarterHistory(away.abbr, date)]);
      let gH = project(hHist, schedule.home.backToBack), gA = project(aHist, schedule.away.backToBack);
      let confirmed = null;
      if (state !== 'pre') { const box = await src.boxscore(id, final ? 24 * 3600e3 : 30e3).catch(() => null); if (box) { const st = (side) => (box.playerByGameStats?.[side]?.goalies || []).map((g) => ({ id: String(g.playerId), name: g.name?.default, toi: toiSec(g.toi) })).sort((x, y) => y.toi - x.toi)[0]; const sh = st('homeTeam'), sa = st('awayTeam'); if (sh?.toi || sa?.toi) { confirmed = { home: sh?.id || null, away: sa?.id || null }; if (sh && (!gH || gH.id !== sh.id)) gH = { ...(gH || {}), id: sh.id, name: sh.name, share10: gH?.share10 ?? null, share20: gH?.share20 ?? null, backToBack: !!gH?.backToBack }; if (sa && (!gA || gA.id !== sa.id)) gA = { ...(gA || {}), id: sa.id, name: sa.name, share10: gA?.share10 ?? null, share20: gA?.share20 ?? null, backToBack: !!gA?.backToBack }; } } if (final) recordStarters(id).catch(() => {}); }
      const goalie = (g, rest) => g ? { id: Number(g.id), name: g.name, gsax100: mp[g.id]?.gsax100 ?? null, share10: g.share10, share20: g.share20, backToBack: !!g.backToBack, teamBackToBack: !!rest.backToBack, rest: rest.restDays } : null;
      const goalies = { home: goalie(gH, schedule.home), away: goalie(gA, schedule.away) };
      const m = model(home, away, stand, goalies);
      const mkt = marketProb(books);
      const vr = vasReadFor({ id, home: home.abbr, away: away.abbr, date, mkt, books, pregame: state === 'pre' });   // live and final games keep the pregame model read (no new open anchor)
      if (vr?.status === 'OK') m.pHome = vr.pHome;
      const edge = mkt == null ? null : round(m.pHome - mkt, 4);
      const side = vr?.move ? vr.side : edge == null ? null : edge > 0 ? 'home' : 'away';
      const sampleOk = (stand[home.abbr]?.gp || 0) >= 10 && (stand[away.abbr]?.gp || 0) >= 10;
      const tier = vr?.move ? vr.tier : edge == null || !sampleOk ? 'PASS' : Math.abs(edge) >= 0.08 ? 'DIAMOND' : Math.abs(edge) >= 0.05 ? 'GOLD' : 'PASS';
      const entry = side && tier !== 'PASS' ? bestPrice(books, side) : null;
      const reason = vr?.move ? (tier === 'PASS' ? `Model expects the line to move ${Math.abs(vr.move.logit).toFixed(2)} logit toward the ${vr.side}; needs 0.05.` : entry ? '' : 'No fresh price for the model side.') : mkt == null ? 'No fresh two-way moneyline yet.' : vr?.status === 'LOADING' ? 'VAS model history is still loading; baseline read shown.' : !sampleOk ? 'Season sample under 10 games; no signal yet.' : tier === 'PASS' ? `Model within ${Math.abs(Math.round(edge * 100))} points of the market; needs 5.` : entry ? '' : 'No fresh price for the model side.';
      const vas = { status: 'OK', model: vr?.status === 'OK' ? VAS_REFIT : VAS_MODEL, read: vr, pHome: m.pHome, goals: vasState.builtAt ? vasEngine.goals({ home: home.abbr, away: away.abbr, pHome: m.pHome }) : null, goalies, goalieEdge: m.goalieEdge, lineupEdge: m.lineupEdge, confirmed, market: mkt == null ? null : { prob: round(mkt, 4), source: 'espn' }, tier: entry ? tier : 'PASS', reason, ...(entry ? { side, entry, edge } : {}) };
      const analysis = analysisFor(m, goalies, confirmed, stand, home, away, mkt, edge);
      const goals = (sc?.goals || []).map((x, i) => ({ id: `${id}-${i}-${x.playerId}`, clip: clipId(x), url: x.highlightClipSharingUrl || null, player: x.name?.default || `${x.firstName?.default || ''} ${x.lastName?.default || ''}`.trim(), team: x.teamAbbrev, period: x.period || x.periodDescriptor?.number || 1, time: x.timeInPeriod || '0:00', strength: x.strength || 'ev', away: x.awayScore ?? null, home: x.homeScore ?? null }));
      games.push({ id, start: sg.startTimeUTC, date, gameType: sg.gameType, preseason: sg.gameType === 1, home, away, state, final, detail, period: pd.number || 1, periodType: pd.periodType || 'REG', clock: state === 'in' ? clock?.timeRemaining || null : null, intermission: !!clock?.inIntermission, venue: sg.venue?.default || sc?.venue?.default || '', updatedAt: new Date().toISOString(), books, splits: anG?.books?.cons?.splits || null, analysis, schedule, vas, reference, injuryReport: { at: inj?.at || Date.now(), source: 'espn_league_injuries', away: src.injuriesFor(inj, away.name), home: src.injuriesFor(inj, home.name) }, goals });
    }
    games.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
    const payload = { now: Date.now(), date, week: { games }, books: booksByData(BOOKS, games.map((g) => g.books)), bets: [], me: { role: 'guest' }, health: health().board };
    const snap = JSON.stringify({ ...payload, now: 0, health: null });
    const prev = days.get(date);
    days.set(date, { payload, builtAt: Date.now(), json: snap });
    if (games.some((g) => g.final)) bets.autoSettle(new Map(games.map((g) => [g.id, g])), settleLeg);
    return { payload, changed: !prev || prev.json !== snap };
  }
  const seasonFor = (date) => { const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)); return m >= 9 ? `${y}${y + 1}` : `${y - 1}${y}`; };
  const clipId = (x) => { const n = x.highlightClip ?? x.highlightClipSharingUrl?.match(/-(\d{10,16})$/)?.[1]; return n && /^[1-9]\d{9,15}$/.test(String(n)) ? String(n) : null; };
  function analysisFor(m, goalies, confirmed, stand, home, away, mkt, edge) {
    const reasons = [], codes = [];
    if (!confirmed?.home) { reasons.push('Home starting goalie is not confirmed with pregame source evidence.'); codes.push('HOME_STARTER_UNCONFIRMED'); }
    if (!confirmed?.away) { reasons.push('Away starting goalie is not confirmed with pregame source evidence.'); codes.push('AWAY_STARTER_UNCONFIRMED'); }
    if ((stand[home.abbr]?.gp || 0) < 20) { reasons.push('Home team history has fewer than 20 eligible games.'); codes.push('HOME_TEAM_SAMPLE_SMALL'); }
    if ((stand[away.abbr]?.gp || 0) < 20) { reasons.push('Away team history has fewer than 20 eligible games.'); codes.push('AWAY_TEAM_SAMPLE_SMALL'); }
    if (goalies.home?.gsax100 == null) { reasons.push('Home goalie xG history is unavailable.'); codes.push('HOME_GOALIE_SAMPLE_SMALL'); }
    if (goalies.away?.gsax100 == null) { reasons.push('Away goalie xG history is unavailable.'); codes.push('AWAY_GOALIE_SAMPLE_SMALL'); }
    const blocked = codes.some((c) => /SAMPLE_SMALL|UNCONFIRMED/.test(c));
    return {
      status: mkt == null ? 'NO ACTION: NO FRESH MARKET' : blocked ? 'NO ACTION: VARIANCE TOO HIGH' : Math.abs(edge) >= 0.05 ? 'EDGE: MODEL DISAGREES WITH MARKET' : 'NO ACTION: PRICED FAIRLY',
      regime: blocked ? 'Unrated' : 'Baseline', script: blocked ? 'Awaiting Verified Inputs' : 'Baseline Read', vas: blocked ? 'Pending' : 'Active', units: 0, fairProbability: m.pHome, probabilitySide: 'home', market: 'full-game two-way moneyline', edge,
      reasons, reasonCodes: codes,
      failureMode: 'A goalie change, injuries, special teams or roster changes can invalidate an estimate based on historical all-situation results.',
      inputs: { xg: null, hdcf: null, pdo: null, gsaa: goalies.home?.gsax100 != null && goalies.away?.gsax100 != null ? { home: goalies.home.gsax100, away: goalies.away.gsax100 } : null, teams: { home: teamInputs(stand[home.abbr]), away: teamInputs(stand[away.abbr]) }, starters: { home: goalies.home?.id || null, away: goalies.away?.id || null } },
      model: { version: MODEL_VERSION, status: blocked ? 'BLOCKED' : 'VALIDATED_BASELINE', validatedThrough: null, validation: null },
      method: 'Logistic baseline on shrunk season goal differential per game with home ice (+0.17 logit) and a goalie term from MoneyPuck GSAx per 100 shots. Tiers: GOLD at 5 and DIAMOND at 8 probability points of edge against the fresh no-vig moneyline. No stake recommendation or profitability claim.',
    };
  }
  const teamInputs = (s) => s ? { games: s.gp, goalDifferential: s.gp ? round((s.gf - s.ga) / s.gp, 4) : 0, winRate: s.gp ? round(s.w / s.gp, 4) : null, goalieId: null, goalieShots: 0, goalieSaveRate: null, restDays: null } : { games: 0, goalDifferential: 0, winRate: null, goalieId: null, goalieShots: 0, goalieSaveRate: null, restDays: null };
  function settleLeg(leg, g) {
    if (!g.final || g.home.score == null || g.away.score == null) return null;
    const h = g.home.score, a = g.away.score, margin = h - a, total = h + a;
    if (leg.mkt === 'ml') return (leg.side === 'home' ? margin > 0 : margin < 0) ? 'won' : 'lost';
    if (leg.mkt === 's') { const line = Number(leg.line ?? 0); const adj = leg.side === 'home' ? margin + line : -margin + line; return adj > 0 ? 'won' : adj < 0 ? 'lost' : 'push'; }
    if (leg.mkt === 't') { const line = Number(leg.line); if (!Number.isFinite(line)) return null; if (total === line) return 'push'; return (leg.side === 'over' ? total > line : total < line) ? 'won' : 'lost'; }
    return null;
  }

  async function day(date) {
    const hit = days.get(date);
    const live = hit?.payload.week.games.some((g) => g.state === 'in');
    const ttl = date === etDate() ? (live ? 2500 : 45e3) : 10 * 60e3;
    if (hit && Date.now() - hit.builtAt < ttl) return hit.payload;
    const t0 = Date.now(); const { payload } = await buildDay(date); lastBuildMs = Date.now() - t0; return payload;
  }
  // 4codds bridge: overlay Nevada/sharp books onto an NHL game's book map.
  function mergeFC(g) {
    const fc = fourcodds && fourcodds.linesFor('nhl', g.home.name, g.away.name, g.home.abbr, g.away.abbr, g.start);
    if (!fc) return null;
    const out = {};
    for (const [bk, L] of Object.entries(fc.books || {})) {
      if (!L) continue; const q = (odds, line, side, mkt) => quote({ odds, line, book: bk, side, mkt, eventId: g.id, isLive: g.state === 'in', fetchedAt: L.seenAt || L.at || Date.now(), source: L.src || '4codds', observedAt: L.at || Date.now() });
      const integ = {};
      if (L.ml?.[0] != null && L.ml?.[1] != null) integ.ml = { home: q(L.ml[0], null, 'home', 'ml'), away: q(L.ml[1], null, 'away', 'ml') };
      if (L.s != null && L.so?.[0] != null && L.so?.[1] != null) integ.s = { home: q(L.so[0], L.s, 'home', 's'), away: q(L.so[1], -L.s, 'away', 's') };
      if (comparable('nhl', bk, 't') && L.t != null && L.to?.[0] != null && L.to?.[1] != null) integ.t = { over: q(L.to[0], L.t, 'over', 't'), under: q(L.to[1], L.t, 'under', 't') };
      for (const m of Object.keys(integ)) for (const sd of Object.keys(integ[m])) if (!integ[m][sd]) delete integ[m][sd];
      if (Object.keys(integ).length) out[bk] = withConfirmed({ integrity: integ }, L);
    }
    return Object.keys(out).length ? out : null;
  }
  const withFC = (g) => { if (!fourcodds || g.state === 'post') return g; const fc = mergeFC(g); return fc ? { ...g, books: { ...g.books, ...fc } } : g; };
  function applyLive() { if (!fourcodds || !hub.size) return; const d = days.get(etDate()); if (!d) return; for (const g of d.payload.week.games) { if (g.state === 'post') continue; const fc = mergeFC(g); if (!fc) continue; const merged = { ...g.books, ...fc }; if (JSON.stringify(merged) !== JSON.stringify(g.books)) { g.books = merged; hub.broadcast('game', g); } } }
  const withClient = (payload, deviceId, role) => { const games = payload.week.games.map(withFC); return { ...payload, now: Date.now(), books: booksByData(BOOKS, games.map((g) => g.books)), bets: bets.mine(deviceId), me: { role }, health: health().board, week: { ...payload.week, games } }; };

  /* ---------- SSE ---------- */
  async function pushSnapshots() {
    if (!hub.size) return;
    const payload = await day(etDate()).catch(() => null); if (!payload) return;
    for (const c of hub.clients) hub.sendTo(c, 'snapshot', withClient(payload, c.deviceId, c.role));
  }
  function pushBets() { for (const c of hub.clients) hub.sendTo(c, 'bets', bets.mine(c.deviceId)); }
  let timer = null;
  async function loop() {
    try {
      const today = etDate(); const before = days.get(today)?.json;
      const live = days.get(today)?.payload.week.games.some((g) => g.state === 'in');
      if (hub.size || !days.has(today)) { const r = await buildDay(today); if (r.changed || !before) await pushSnapshots(); }
      timer = setTimeout(loop, live ? 3e3 : hub.size ? 30e3 : 120e3);
    } catch (err) { console.error('nhl loop:', err.message); timer = setTimeout(loop, 30e3); }
  }
  loop();

  /* ---------- routes ---------- */
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return null; const t = Date.parse(s + 'T12:00:00Z'); if (!Number.isFinite(t)) return null;
    if (Math.abs(t - Date.now()) > 366 * DAY) return null; return s;
  }
  async function handle(req, res, ctx) {
    const { rest, deviceId } = ctx; const role = ctx.owner ? 'owner' : 'guest'; const q = ctx.url.searchParams;
    if (rest === '/day') {
      const raw = q.get('date'); const date = raw == null || raw === '' ? etDate() : validDate(raw);
      if (!date) return json(req, res, 400, { error: 'Choose a date within one year.' }), true;
      const payload = await day(date);
      return json(req, res, 200, withClient(payload, deviceId, role)), true;
    }
    if (rest === '/stream') {
      const client = hub.add(req, res); client.deviceId = deviceId; client.role = role;
      day(etDate()).then((p) => hub.sendTo(client, 'snapshot', withClient(p, deviceId, role))).catch((e) => hub.sendTo(client, 'snapshot', { now: Date.now(), date: etDate(), week: { games: [] }, books: BOOKS, bets: bets.mine(deviceId), me: { role }, health: { scheduleAt, scheduleError: 'NHL schedule unavailable right now.', model: health().board.model } }));
      return true;
    }
    let m;
    if ((m = rest.match(/^\/game\/(\d+)$/))) {
      const id = m[1]; let date = gameDate.get(id);
      if (!date) { for (const d of [etDate(), shift(etDate(), -1), shift(etDate(), 1)]) { await day(d); if (gameDate.has(id)) { date = d; break; } } }
      if (!date) return json(req, res, 404, { error: 'Game not found.' }), true;
      const payload = await day(date); const g = payload.week.games.find((x) => x.id === id);
      if (!g) return json(req, res, 404, { error: 'Game not found.' }), true;
      const box = g.state !== 'pre' ? await src.boxscore(id, g.final ? 3600e3 : 20e3).catch(() => null) : null;
      const rows = (side) => (box?.playerByGameStats?.[side]?.goalies || []).map((x) => ({ name: x.name?.default || '', starterConfirmed: toiSec(x.toi) > 0, appeared: toiSec(x.toi) > 0, toi: x.toi || '00:00', saves: x.saves ?? null, shots: x.shotsAgainst ?? null })).sort((a, b) => toiSec(b.toi) - toiSec(a.toi));
      return json(req, res, 200, { ...g, goalies: { home: rows('homeTeam'), away: rows('awayTeam') } }), true;
    }
    if (rest.startsWith('/bets')) return bets.handle(req, res, ctx);
    if (rest === '/bet-links') {
      if (req.method === 'POST') {
        let body = {}; try { body = await readBody(req); } catch { return json(req, res, 400, { error: 'Invalid link request' }), true; }
        const state = String(body.state || 'nv').toLowerCase().slice(0, 2); const links = {};
        for (const ref of Array.isArray(body.refs) ? body.refs.slice(0, 40) : []) { if (!ref || typeof ref !== 'object') continue; const key = [state, ref.provider, ref.book, ref.id || ref.url].join('|'); const url = ref.url || linkIndex.get(ref.id); links[key] = url ? { url, appUrl: url, type: 'event', state } : null; }
        return json(req, res, 200, { links }), true;
      }
      const ref = (() => { try { return JSON.parse(q.get('ref') || ''); } catch { return null; } })();
      const url = ref?.url || (ref?.id && linkIndex.get(ref.id));
      if (!url || !/^https:\/\//.test(url)) return json(req, res, 400, { error: 'Invalid link request' }), true;
      return redirect(res, url, 302), true;
    }
    if (rest === '/telemetry') return recordTelemetry(req, res, { activity, sport });
    if (rest === '/health') return json(req, res, 200, { ok: true, ...health().board, sharp: health().feed, owls: { enabled: false }, clients: hub.size, lastBuildMs }), true;
    if (rest === '/me') return json(req, res, 200, { role, name: '', bets: bets.mine(deviceId).length, claimable: 0 }), true;
    if (rest === '/lan') return json(req, res, 200, { urls: [process.env.PUBLIC_URL || `${/https/.test(req.headers['x-forwarded-proto'] || '') ? 'https' : 'http'}://${req.headers.host}`], public: true, port: Number(process.env.PORT || 8787) }), true;
    if (rest === '/manual') return json(req, res, 200, {}), true;
    return json(req, res, 404, { error: 'Not found' }), true;
  }

  function health() {
    const today = days.get(etDate());
    const booksToday = new Set(); for (const g of today?.payload.week.games || []) for (const k of Object.keys(g.books || {})) booksToday.add(k);
    return {
      board: { scheduleAt, scheduleError, vas: vasHealth(), model: { version: vasState.builtAt ? VAS_REFIT : MODEL_VERSION, status: vasState.builtAt ? 'ON' : 'BASELINE', results: today?.payload.week.games.length || 0, starterObservations: Object.keys(starters).length, conflictingResults: 0, lastLoadedAt: today ? new Date(today.builtAt).toISOString() : null, scope: 'regular-season pregame moneyline', advancedInputs: { xg: false, highDanger: false, gsaa: true }, inputFiles: [] } },
      feed: { provider: 'espn', enabled: true, connection: 'polling', connected: !scheduleError, streamHealthy: false, lastReceivedAt: today?.builtAt || null, transportLatencyMs: null, books: [...booksToday] },
    };
  }
  const scan = () => [...(days.get(etDate())?.payload.week.games || [])].map(withFC).map((g) => ({ id: g.id, start: g.start, state: g.state, home: g.home?.name || g.home?.abbr || 'Home', away: g.away?.name || g.away?.abbr || 'Away', homeAbbr: g.home?.abbr || null, awayAbbr: g.away?.abbr || null, homeLogo: g.home?.logo || null, awayLogo: g.away?.logo || null, homeLoc: g.home?.loc || null, awayLoc: g.away?.loc || null, books: g.books, live: null, vas: g.vas, splits: g.splits || null, final: g.state === 'post' ? { home: Number(g.home?.score), away: Number(g.away?.score) } : null }));
  const poke = () => buildDay(etDate()).then((r) => { if (r.changed) return pushSnapshots(); });
  // The live strip: the same small shape every sport gives (see football.js).
  const liveRows = () => (days.get(etDate())?.payload.week.games || []).map((g) => { const side = (t) => ({ abbr: t?.abbr || '', name: t?.name || t?.abbr || '', score: t?.score ?? null, color: null }), lg = g.state === 'in' && g.goals?.length ? g.goals[g.goals.length - 1] : null;
    const per = g.periodType === 'SO' ? 'SO' : g.periodType === 'OT' ? 'OT' : `P${g.period || 1}`;
    return { id: String(g.id), start: g.start, state: g.state, clock: g.state !== 'in' ? null : g.intermission ? `End ${per}` : `${per} ${g.clock || ''}`.trim(), note: g.state === 'post' ? (g.detail || 'Final') : null, home: side(g.home), away: side(g.away), poss: null,
      sit: g.state === 'in' && g.home?.sog != null && g.away?.sog != null ? `Shots ${g.away.sog}-${g.home.sog}` : null, hot: false, last: lg ? `Goal: ${lg.player} (${lg.team}), ${lg.time} P${lg.period}${lg.strength && lg.strength !== 'ev' ? `, ${String(lg.strength).toUpperCase()}` : ''}` : null }; });
  return { handle, health: () => ({ ok: !scheduleError, ...health().board, feed: health().feed }), scan, poke, live: liveRows, applyLive, history: () => vasEngine.league || null, clientCount: () => hub.size, close: () => { clearTimeout(timer); clearInterval(vasTimer); hub.close(); } };
}
