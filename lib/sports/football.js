// NFL / NCAAF engine ("Pick Six" / "Hook & Ladder"): weeks, games, lines from Action Network + Pinnacle + ESPN,
// weather, splits, key numbers, streaming, tickets and the owner's group. One module, configured per sport.
import { withConfirmed } from '../bookrules.js';
import { uncataloged } from '../bookorder.js';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { json, text, redirect, readBody } from '../http.js';
import { SseHub } from '../sse.js';
import { createBets } from '../bets.js';
import { recordTelemetry } from '../telemetry.js';
import * as src from './football-sources.js';
import path from 'node:path';
import { createLoader as createVasLoader } from './nfl-vas-data.js';
import { createEngine as createVasEngine, MODEL_VERSION as VAS_VERSION } from './nfl-vas.js';
import { createLoader as createCfbLoader } from './ncaaf-vas-data.js';
import { createEngine as createCfbEngine, MODEL_VERSION as CFB_VERSION } from './ncaaf-vas.js';

const DAY = 86400e3;
const PREGAME_MS = 600_000, LIVE_MS = 30_000, AGING = 0.5;
const CONF_OVERRIDE = { CUSA: 'C-USA', 'FBS Indep.': 'Independent', 'FBS Independents': 'Independent' };
const pad2 = (n) => String(n).padStart(2, '0');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const etParts = (d) => { const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }); const o = {}; for (const p of f.formatToParts(d)) o[p.type] = p.value; return o; };
const bettingDay = (iso) => { const d = new Date(iso); if (isNaN(d)) return null; const p = etParts(d); const hour = Number(p.hour) % 24; let day = `${p.year}-${p.month}-${p.day}`; if (hour < 5) day = new Date(Date.parse(day + 'T12:00:00Z') - DAY).toISOString().slice(0, 10); return day; };
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : null; };

const LIVE_TTL = 2500, LIVE_LOOP = 3000;   // while a game is on, ask the scoreboard this often (it was 8 s)
export async function create({ sport, root, store, activity, fourcodds }) {
  const BOOKS = JSON.parse(await fsp.readFile(new URL('../catalog/football-books.json', import.meta.url), 'utf8'));
  const DIVISIONS = sport === 'nfl' ? JSON.parse(await fsp.readFile(new URL('../catalog/nfl-divisions.json', import.meta.url), 'utf8')) : {};
  const KEYS_FALLBACK = JSON.parse(await fsp.readFile(new URL(`../catalog/${sport}-keys-2025.json`, import.meta.url), 'utf8'));
  const hub = new SseHub();
  const vas = sport === 'nfl' ? createVas() : sport === 'ncaaf' ? createVasNcaaf() : null;
  const S = {
    season: null, cal: [], cur: null, def: null, tracked: [], weeks: new Map(),  // weekId -> { meta, games: Map, moves, at, builtAt, json: Map(gid -> json) }
    sources: {}, timer: null, lastTick: 0,
  };
  const hist = store.get(`${sport}_hist`, {});        // gid -> { b: {book:{s,t,ml}}, l: {s,t}, opens: {book: {s,t,ml}}, open: Line|null, close: Line|null, spark: {s,t}, moves: [], pregame: {books} }
  const manual = store.get(`${sport}_manual`, {});    // logId -> { gid: { book: Line } }
  const signals = store.get(`${sport}_signals`, {});
  const names = store.get('names', {});               // logId -> display name
  const aliases = store.get('aliases', {});           // deviceId -> logId
  const linkCodes = new Map();
  const invites = store.get(`${sport}_invites`, []);
  const bets = createBets({ store, sport, onChange: (log) => pushBets(log) });
  const logOf = (ctx) => aliases[ctx.deviceId] || ctx.deviceId;

  const mark = (host, ok, err) => { const s = (S.sources[host] ||= { lastOk: 0, lastErr: null, fails: 0, pausedFor: 0 }); if (ok) { s.lastOk = Date.now(); s.lastErr = null; s.fails = 0; } else { s.lastErr = String(err?.message || err || 'error').slice(0, 120); s.fails++; } };
  const guard = (host, p) => p.then((v) => { mark(host, true); return v; }).catch((e) => { mark(host, false, e); return null; });

  /* ---------- VAS model (NFL): refit of docs/research-nfl.md on nflverse + ESPN openers ---------- */
  function createVas() {
    const dir = path.join(store.dir, 'nfl-vas');
    const loader = createVasLoader({ dir, log: (...a) => console.warn('nfl-vas loader:', ...a) });
    const engine = createVasEngine({ log: (m) => console.log(m) });
    const anchors = store.get('nfl_vas_anchors', {});   // gid -> { openTotal, openSpread, fairOpen, at }: the first total seen after both teams' previous games were final
    const OPEN_SEASONS = [2016, 2023, 2024, 2025];
    const state = { building: false, builtAt: null, lastError: null, history: null, check: null, timer: null };
    async function build() {
      if (state.building) return; state.building = true;
      try {
        const games = await loader.games();
        const season = S.season || Math.max(...games.map((g) => g.season));
        const seasons = []; for (let s = season - 9; s <= season; s++) seasons.push(s);
        let aggs = []; for (const s of seasons) aggs = aggs.concat(await loader.pbpSeason(s, { current: s >= season }));
        const openSeasons = OPEN_SEASONS.filter((s) => s < season).concat([season]);
        const opens = await loader.opens(games.filter((g) => openSeasons.includes(g.season) && g.type === 'REG'), { max: 1600 });
        const G = games.filter((g) => seasons.includes(g.season));
        if (!state.check) state.check = [2024, 2025].filter((s) => s < season).map((s) => engine.check({ games: G, aggs, opens, season: s, openSeasons: OPEN_SEASONS }));
        const stats = engine.build({ games: G, aggs, opens, fitThrough: season - 1, openSeasons: OPEN_SEASONS.filter((s) => s < season) });
        state.builtAt = new Date().toISOString(); state.lastError = null;
        state.history = { season, games: G.filter((g) => g.final).length, seasons, complete: true, counts: { games: G.length, teamGames: aggs.length, opens: Object.values(opens).filter((o) => o?.total != null).length }, stats };
      } catch (err) { state.lastError = String(err?.message || err); console.error('nfl-vas build:', err); }
      finally { state.building = false; }
    }
    setTimeout(build, 1500).unref?.(); state.timer = setInterval(build, 12 * 3600e3); state.timer.unref?.();
    const ABBR = { WSH: 'WAS', LAR: 'LA' }; const nv = (abbr) => ABBR[abbr] || abbr;
    function readFor(g, { week, type, mkt }) {
      if (type !== 2) return { status: 'OFF', note: 'Game not in the model schedule.' };
      const key = { home: nv(g.home.abbr), away: nv(g.away.abbr), season: S.season, week };
      const total = mkt?.t ?? null;
      let anchor = anchors[g.id] || null;
      const r0 = engine.read(key);
      if (r0.status === 'WAIT' && anchor) { delete anchors[g.id]; anchor = null; store.save('nfl_vas_anchors'); }   // anchored before both previous games were final
      if (!anchor && total != null && r0.status === 'OK') { anchor = anchors[g.id] = { openTotal: total, openSpread: mkt?.s ?? null, fairOpen: r0.fairTotal, at: Date.now() }; store.save('nfl_vas_anchors'); }
      return engine.read({ ...key, anchor, currentTotal: total });
    }
    const health = () => ({ model: VAS_VERSION, status: state.builtAt ? 'ON' : state.lastError ? 'ERROR' : 'LOADING', builtAt: state.builtAt, building: state.building, history: state.history, data: loader.status, lastError: state.lastError, refitCheck: state.check, proven: null, note: 'Refit of the research write-up on public data; the published holdout proof belongs to the original fit, so the live record must re-earn it.' });
    return { readFor, health, engine, close: () => clearInterval(state.timer) };
  }

  /* ---------- VAS model (NCAAF): refit of docs/research-ncaaf.md on sportsdataverse + ESPN odds ---------- */
  function createVasNcaaf() {
    const dir = path.join(store.dir, 'ncaaf-vas');
    const loader = createCfbLoader({ dir, log: (...a) => console.warn('ncaaf-vas loader:', ...a) });
    const engine = createCfbEngine({ log: (m) => console.log(m) });
    const anchors = store.get('ncaaf_vas_anchors', {});   // gid -> { openSpread (home-favoured +), openTotal, fairMargin, fairTotal, at }
    const state = { building: false, builtAt: null, lastError: null, history: null, check: null, timer: null };
    async function build() {
      if (state.building) return; state.building = true;
      try {
        const season = S.season || new Date().getFullYear();
        const seasons = []; for (let s = season - 4; s <= season; s++) seasons.push(await loader.season(s, { current: s >= season }));
        // The sportsdataverse schedule only carries played games; upcoming games come from the board's tracked weeks.
        const curS = seasons.find((X) => X.season === season);
        if (curS) { const have = new Set(curS.games.map((g) => g.id)); const div = (id) => curS.teams[String(id)]?.division || null;
          for (const wid of S.tracked) for (const g of S.weeks.get(wid)?.games.values() || []) { if (have.has(g.id) || g.state === 'post') continue; const ce = calEntry(wid); if (!ce || (ce.type !== 2 && ce.type !== 3)) continue;   // regular season and bowls
            curS.games.push({ id: g.id, season, week: ce.week, type: ce.type, date: g.start, neutral: !!g.neutral, conf: !!g.confGame, homeId: g.home.id, awayId: g.away.id, home: g.home.name, away: g.away.name, homeAbbr: g.home.abbr, awayAbbr: g.away.abbr, hs: null, as: null, result: null, total: null, final: false, hdiv: div(g.home.id) || (g.home.fbs ? 'fbs' : 'fcs'), adiv: div(g.away.id) || (g.away.fbs ? 'fbs' : 'fcs'), hconf: g.home.conf, aconf: g.away.conf }); have.add(g.id); } }
        const ids = seasons.filter((X) => X.season >= season - 3).flatMap((X) => X.games.filter((g) => g.hdiv === 'fbs' && g.adiv === 'fbs' && (g.final || X.season === season)).map((g) => g.id));
        const odds = await loader.odds(ids, { max: 4000, concurrency: 6 });
        if (!state.check) state.check = [season - 1].map((s) => engine.check({ seasons, odds, season: s }));
        const stats = engine.build({ seasons, odds, fitThrough: season - 1 });
        state.builtAt = new Date().toISOString(); state.lastError = null;
        state.history = { season, seasons: seasons.map((X) => X.season), games: seasons.reduce((n, X) => n + X.games.filter((g) => g.final).length, 0), counts: { odds: loader.status.sources['odds.json'] }, stats };
      } catch (err) { state.lastError = String(err?.message || err); console.error('ncaaf-vas build:', err); }
      finally { state.building = false; }
    }
    const started = Date.now(); const kick = () => { if (S.weeks.size || Date.now() - started > 150e3) build(); else setTimeout(kick, 5000).unref?.(); }; setTimeout(kick, 2500).unref?.();
    state.timer = setInterval(build, 12 * 3600e3); state.timer.unref?.();
    let lastEnsure = 0;
    function readFor(g, { type, mkt }) {
      if (type !== 2 && type !== 3) return { status: 'OFF', note: 'Game not in the model schedule.' };
      // A tracked game the engine has not seen yet (new week posted) -> rebuild with it, at most every 10 minutes.
      if (state.builtAt && !state.building && engine.league && !engine.league.rows.some((r) => r.id === String(g.id)) && Date.now() - lastEnsure > 10 * 60e3) { lastEnsure = Date.now(); build(); }
      const spread = mkt?.s != null ? -mkt.s : null;   // board spread is the home number (negative = home favoured); the model uses home-favoured positive
      const total = mkt?.t ?? null; let anchor = anchors[g.id] || null;
      const r0 = engine.read({ gid: g.id });
      if (r0.status === 'WAIT' && anchor) { delete anchors[g.id]; anchor = null; store.save('ncaaf_vas_anchors'); }
      if (!anchor && spread != null && r0.status === 'OK') { anchor = anchors[g.id] = { openSpread: spread, openTotal: total, fairMargin: r0.margin, fairTotal: r0.total, at: Date.now() }; store.save('ncaaf_vas_anchors'); }
      return engine.read({ gid: g.id, anchor, current: { spread, total } });
    }
    const health = () => ({ model: CFB_VERSION, status: state.builtAt ? 'ON' : state.lastError ? 'ERROR' : 'LOADING', builtAt: state.builtAt, building: state.building, history: state.history, data: loader.status, lastError: state.lastError, refitCheck: state.check, proven: null, note: 'Refit of the research write-up (variant A, open-safe, UNPROVEN in the research; variant B needs several books\' openers, which this server now records).' });
    return { readFor, health, engine, close: () => clearInterval(state.timer) };
  }

  /* ---------- calendar ---------- */
  async function loadCalendar() {
    const sb = await guard('site.api.espn.com', src.scoreboard(sport, {}, 5 * 60e3)); if (!sb) return;
    const j = sb.json; const season = j.season?.year || new Date().getFullYear();
    const cal = [];
    for (const type of j.leagues?.[0]?.calendar || []) {
      const t = Number(type.value); if (t !== 2 && t !== 3) continue;
      for (const e of type.entries || []) {
        let week = Number(e.value); let label = e.label; let id = `${season}-${t}-${pad2(week)}`;
        if (sport === 'ncaaf' && t === 3) { week = 999; id = `${season}-3-999`; label = /bowl|cfp|playoff/i.test(e.label) ? e.label : 'Bowls'; }
        if (cal.some((c) => c.id === id)) continue;
        cal.push({ type: t, week, label, detail: e.detail || '', start: e.startDate, end: e.endDate, id, espnWeek: Number(e.value) });
      }
    }
    const curType = j.season?.type || 2, curWeek = j.week?.number || 1;
    const cur = cal.find((c) => c.type === curType && c.espnWeek === curWeek)?.id || cal.find((c) => Date.parse(c.start) <= Date.now() && Date.now() < Date.parse(c.end))?.id || cal[0]?.id;
    S.season = season; S.cal = cal; S.cur = cur; S.def = cur;
    const i = cal.findIndex((c) => c.id === cur); S.tracked = [cur, cal[i + 1]?.id].filter(Boolean);
  }
  const calEntry = (id) => S.cal.find((c) => c.id === id);

  /* ---------- quotes & lines ---------- */
  function quote({ gid, book, mkt, side, odds, line, observedAt, receivedAt, source, isLive, period = 'full_game', team }) {
    if (odds == null || !Number.isFinite(odds) || Math.abs(odds) < 100) return null;
    const obs = observedAt ? new Date(observedAt).toISOString() : null;
    const age = obs ? Date.now() - Date.parse(obs) : null; const limit = isLive ? LIVE_MS : PREGAME_MS;
    const freshness = !obs ? 'UNVERIFIED' : age > limit ? 'STALE' : age >= limit * AGING ? 'AGING' : 'FRESH';
    const key = mkt === 'tt' ? `${sport}:${gid}:tt:full_game:${team}` : `${sport}:${gid}:${mkt}:${period}:-`;
    const q = { snapshot_id: sha(`${gid}|${book}|${mkt}|${side}|${line ?? ''}|${odds}|${obs || receivedAt || ''}`), pair_id: sha(`${gid}|${book}|${mkt}|${period}|${line == null ? '' : Math.abs(line)}|${obs || receivedAt || ''}`).slice(0, 16), american_odds: odds, is_live: !!isLive, market_status: 'active', validation_status: obs ? 'VALID' : 'UNVERIFIED', reason_code: obs ? (freshness === 'STALE' ? 'QUOTE_TOO_OLD' : null) : 'MISSING_SOURCE_TIMESTAMP', source, source_observed_at: obs, freshness, canonical_event_id: String(gid), canonical_market_key: key, market_type: mkt, selection: side, sportsbook: book, period };
    if (line != null && mkt !== 'ml') q.line_value = line;
    if (obs) q.age_ms = age; else if (receivedAt) q.provider_received_at = new Date(receivedAt).toISOString();
    return q;
  }
  // Line from raw numbers: s (home spread), so [home, away], t, to [over, under], ml [home, away].
  function line({ gid, book, s, so, t, to, ml, source, observedAt, receivedAt, isLive = false, h1 = false, at }) {
    const sk = h1 ? 'h1s' : 's', tk = h1 ? 'h1t' : 't', period = h1 ? 'first_half' : 'full_game';
    const Q = (mkt, side, odds, lv) => quote({ gid, book, mkt, side, odds, line: lv, observedAt, receivedAt, source, isLive, period });
    // A market's evidence is only attached when BOTH sides have a real price: the front end walks pairs with .every().
    const integ = {};
    const pair = (mkt, a, b) => { const qa = Q(mkt, a.side, a.odds, a.line), qb = Q(mkt, b.side, b.odds, b.line); if (qa && qb) integ[mkt] = { [a.side]: qa, [b.side]: qb }; };
    if (s != null) pair(sk, { side: 'home', odds: so?.[0], line: s }, { side: 'away', odds: so?.[1], line: -s });
    if (t != null) pair(tk, { side: 'over', odds: to?.[0], line: t }, { side: 'under', odds: to?.[1], line: t });
    if (!h1 && ml?.[0] != null && ml?.[1] != null) pair('ml', { side: 'home', odds: ml[0], line: null }, { side: 'away', odds: ml[1], line: null });
    const any = Object.values(integ).flatMap((x) => Object.values(x)).find(Boolean);
    const L = { s: s ?? null, so: [so?.[0] ?? null, so?.[1] ?? null], t: t ?? null, to: [to?.[0] ?? null, to?.[1] ?? null], ml: h1 ? [null, null] : [ml?.[0] ?? null, ml?.[1] ?? null], integrity: integ, market_sources: { s: source, t: source, ml: source }, is_live: isLive, src: source, freshness: any?.freshness || 'UNVERIFIED', age_ms: any?.age_ms ?? null, reason_code: any?.reason_code ?? null, source_observed_at: any?.source_observed_at ?? null, market_status: 'active' };
    if (any?.provider_received_at) L.provider_received_at = any.provider_received_at;
    if (at != null) L.at = at;
    return L;
  }
  const sameLine = (a, b) => !!a && !!b && a.s === b.s && a.t === b.t && (a.ml?.[0] ?? null) === (b.ml?.[0] ?? null) && (a.ml?.[1] ?? null) === (b.ml?.[1] ?? null) && (a.so?.[0] ?? null) === (b.so?.[0] ?? null) && (a.to?.[0] ?? null) === (b.to?.[0] ?? null);
  const KEY_NUMBERS = sport === 'nfl' ? [3, 7, 10, 14] : [3, 7, 10, 14, 17, 21, 28];

  // Persist history, openers, sparkline and detect moves for one game. Returns the mutated hist record.
  function track(gid, books, mkt, isLive, meta) {
    const now = Date.now(); const H = (hist[gid] ||= { b: {}, l: { s: [], t: [] }, opens: {}, open: null, close: null, spark: { s: [], t: [] }, moves: [], pregame: null, closeAt: null }); let dirty = false;
    for (const [book, L] of Object.entries(books)) {
      if (book === 'open') continue;
      const hb = (H.b[book] ||= { s: [], t: [], ml: [] });
      const push = (arr, pt) => { const last = arr[arr.length - 1]; if (!last || last.slice(1).some((v, i) => v !== pt[i + 1])) { arr.push(pt); if (arr.length > 600) arr.shift(); dirty = true; } };
      if (L.s != null) push(hb.s, [now, L.s, L.so?.[0] ?? null]); if (L.t != null) push(hb.t, [now, L.t, L.to?.[0] ?? null]); if (L.ml?.[0] != null || L.ml?.[1] != null) push(hb.ml, [now, L.ml?.[0] ?? null, L.ml?.[1] ?? null]);
      if (!H.opens[book] && book !== 'cons' && (L.s != null || L.t != null)) { H.opens[book] = { s: L.s ?? null, t: L.t ?? null, ml: [L.ml?.[0] ?? null, L.ml?.[1] ?? null] }; dirty = true; }
    }
    if (mkt) {
      if (!H.open) { H.open = { ...mkt, at: now }; dirty = true; }
      const sp = H.spark; const lastS = sp.s[sp.s.length - 1], lastT = sp.t[sp.t.length - 1];
      if (mkt.s != null && (!lastS || lastS[1] !== mkt.s)) { sp.s.push([now, mkt.s]); if (sp.s.length > 300) sp.s.shift(); dirty = true; if (lastS) moveFor(H, gid, 's', lastS[1], mkt.s, meta); }
      if (mkt.t != null && (!lastT || lastT[1] !== mkt.t)) { sp.t.push([now, mkt.t]); if (sp.t.length > 300) sp.t.shift(); dirty = true; if (lastT) moveFor(H, gid, 't', lastT[1], mkt.t, meta); }
      if (isLive) { const ll = H.l.s[H.l.s.length - 1]; if (mkt.s != null && (!ll || ll[1] !== mkt.s)) { H.l.s.push([now, mkt.s]); dirty = true; } const lt = H.l.t[H.l.t.length - 1]; if (mkt.t != null && (!lt || lt[1] !== mkt.t)) { H.l.t.push([now, mkt.t]); dirty = true; } }
    }
    if (dirty) store.save(`${sport}_hist`);
    return H;
  }
  function moveFor(H, gid, mkt, from, to, meta) {
    const diff = Math.abs(to - from); if (diff < 0.5) return;
    const crossed = KEY_NUMBERS.find((k) => (Math.abs(from) < k && Math.abs(to) >= k) || (Math.abs(from) > k && Math.abs(to) <= k));
    const kind = mkt === 's' && Math.sign(from) !== Math.sign(to) && from !== 0 && to !== 0 ? 'flip' : crossed && mkt === 's' ? 'key' : diff >= 1 ? 'move' : null;
    if (!kind) return;
    const dir = mkt === 's' ? (to < from ? 'home' : 'away') : to > from ? 'over' : 'under';
    const m = { id: `${gid}-${mkt}-${Date.now()}`, t: Date.now(), gid, wk: meta.wk, mkt, kind, verified: false, books: ['cons'], sources: ['an'], from, to, dir, key: crossed || null, onto: crossed ? Math.abs(to) === crossed : false, matchup: meta.matchup, home: meta.home, away: meta.away };
    H.moves.push(m); if (H.moves.length > 40) H.moves.shift();
    pendingMoves.push(m);
  }
  const pendingMoves = [];

  /* ---------- games ---------- */
  function team(c, confs) {
    const t = c.team || {}; const rec = (c.records || []).find((r) => r.type === 'total' || r.name === 'overall') || (c.records || [])[0];
    const rank = c.curatedRank?.current; const abbr = t.abbreviation || '';
    const base = { id: String(t.id || ''), abbr, name: t.displayName || '', short: t.shortDisplayName || t.name || abbr, loc: t.location || '', mascot: t.name || '', color: t.color ? '#' + t.color : null, alt: t.alternateColor ? '#' + t.alternateColor : null, logo: t.logo || '', rank: rank && rank !== 99 ? rank : null, rec: rec?.summary || '', score: Number(c.score || 0), q: (c.linescores || []).map((l) => Number(l.value ?? l.displayValue ?? 0)) };
    if (sport === 'nfl') { base.conf = DIVISIONS[abbr] || ''; base.div = base.conf; }
    else { const cf = confs?.[String(t.conferenceId)]; base.conf = cf ? (CONF_OVERRIDE[cf.short] || cf.short) : 'FCS'; base.fbs = !!cf?.fbs; }
    return base;
  }
  function situation(c, home, away) {
    const s = c.situation; if (!s) return { poss: null, sit: null, last: null, lastType: null, lastYl: null };
    const poss = s.possession ? (String(s.possession) === home.id ? 'home' : String(s.possession) === away.id ? 'away' : null) : null;
    const sit = { yl: num(s.yardLine), dist: num(s.distance), down: num(s.down), to: [num(s.homeTimeouts), num(s.awayTimeouts)], rz: !!s.isRedZone, text: s.downDistanceText || '', short: s.shortDownDistanceText || '', spot: s.possessionText || '' };
    const lp = s.lastPlay; return { poss, sit, last: lp?.text || null, lastType: lp?.type?.abbreviation || lp?.type?.text || null, lastYl: lp?.start && lp?.end ? [num(lp.start.yardLine), num(lp.end.yardLine)] : null };
  }
  async function buildWeek(id) {
    const ce = calEntry(id); if (!ce) return null;
    const prev = S.weeks.get(id);
    const anyLive = !!prev && [...prev.games.values()].some((g) => g.state === 'in');
    const nearStart = !!prev && [...prev.games.values()].some((g) => g.state === 'pre' && Date.parse(g.start) - Date.now() < 5 * 60e3 && Date.now() - Date.parse(g.start) < 30 * 60e3);
    let [sb, an, pin, inj, confs] = await Promise.all([
      guard('site.api.espn.com', src.scoreboard(sport, { season: S.season, type: ce.type, week: ce.espnWeek }, anyLive ? 8e3 : 45e3)),
      // Postseason (bowls, playoffs): Action Network's current slate, without a week number, so splits and its books still show.
      ce.type === 2 || ce.type === 3 ? guard('api.actionnetwork.com', src.anScoreboard(sport, { season: S.season, week: ce.type === 2 ? ce.espnWeek : null }, anyLive ? 6e3 : 30e3)) : null,
      guard('guest.api.arcadia.pinnacle.com', src.pinnacle(sport)), guard('site.api.espn.com', src.injuries(sport)), sport === 'ncaaf' ? guard('sports.core.api.espn.com', src.conferences(S.season)) : null,
    ]);
    if (!sb) return prev || null;
    // Live games: lay the fresher undated scoreboard over the week's games, matched by game id.
    if (anyLive || nearStart) { const fresh = await guard('site.api.espn.com', src.scoreboardNow(sport, LIVE_TTL)); if (fresh) { const byId = new Map((fresh.json.events || []).map((e) => [String(e.id), e])); sb = { ...sb, json: { ...sb.json, events: (sb.json.events || []).map((e) => byId.get(String(e.id)) || e) } }; } }
    const games = new Map(); const now = Date.now();
    for (const e of sb.json.events || []) {
      const c = e.competitions?.[0]; if (!c) continue;
      const hc = c.competitors.find((x) => x.homeAway === 'home'), ac = c.competitors.find((x) => x.homeAway === 'away'); if (!hc || !ac) continue;
      const home = team(hc, confs), away = team(ac, confs);
      const st = e.status || c.status || {}; const tn = st.type?.name || '';
      const state = /POSTPONED|CANCELED|SUSPENDED|FORFEIT/.test(tn) ? 'off' : st.type?.state || 'pre';
      const isLive = state === 'in';
      const gid = String(e.id);
      const anG = an ? src.matchAn(an.games, home.name, away.name, home.abbr, away.abbr) : null;
      const pinG = pin ? src.matchPin(pin.games, [home.name, home.loc, home.short], [away.name, away.loc, away.short]) : null;
      const H = hist[gid];
      // Lines
      const books = {};
      if (anG) for (const [key, L] of Object.entries(anG.books)) { const isNv = key !== 'cons' && key !== 'open'; books[key] = line({ gid, book: key, s: L.s, so: L.so, t: L.t, to: L.to, ml: L.ml, source: 'an', observedAt: isNv && L.status === 'active' ? an.fetchedAt : null, receivedAt: an.fetchedAt, isLive: false }); }
      const pf = pinG?.markets?.full; if (pf) books.pin = line({ gid, book: 'pin', s: pf.s, so: pf.so, t: pf.t, to: pf.to, ml: pf.ml, source: 'pin', observedAt: pin.fetchedAt, receivedAt: pin.fetchedAt });
      if (!books.dk) { const eo = state !== 'post' ? await guard('sports.core.api.espn.com', src.espnOdds(sport, gid)) : null; const dk = (eo || []).find((o) => /draft ?kings/i.test(o.provider)); if (dk) books.dk = line({ gid, book: 'dk', s: dk.homeSpread, so: [dk.homeSpreadOdds, dk.awaySpreadOdds], t: dk.total, to: [dk.overOdds, dk.underOdds], ml: [dk.homeML, dk.awayML], source: 'espn', receivedAt: dk.fetchedAt }); }
      if (fourcodds) mergeFourcodds(g_home_away(home, away, gid), books);
      let liveBooks = null;
      if (isLive) { liveBooks = {}; for (const [k, L] of Object.entries(books)) liveBooks[k] = { ...L, is_live: true, integrity: Object.fromEntries(Object.entries(L.integrity).map(([m, sides]) => [m, Object.fromEntries(Object.entries(sides).map(([sd, q]) => [sd, q && { ...q, is_live: true }]))])) }; }
      // Pregame books freeze at kickoff so the Board keeps showing the last pregame numbers.
      const hb = H?.pregame && state !== 'pre' ? H.pregame : books;
      // Consensus (mkt) and open
      const consRaw = books.cons || null;
      const mkt = consRaw ? { ...consRaw, at: now } : medianLine(gid, books, now);
      const Hn = track(gid, state === 'pre' ? books : (H?.pregame || books), mkt && state !== 'post' ? mkt : null, isLive, { wk: id, matchup: `${away.abbr} @ ${home.abbr}`, home: home.abbr, away: away.abbr });
      if (state === 'pre') { Hn.pregame = books; store.save(`${sport}_hist`); }
      if (state !== 'pre' && !Hn.close && mkt) { Hn.close = { ...(Hn.pregame?.cons || mkt), at: now, close_status: 'PROVISIONAL', kickoff_basis: 'SCHEDULED_START', resolver_version: 'board-close-v2' }; Hn.closeAt = now; store.save(`${sport}_hist`); }
      const open = books.open ? { ...books.open, at: Hn.open?.at || now } : Hn.open;
      const close = state !== 'pre' ? Hn.close : null;
      // Weather
      const venue = c.venue ? { name: c.venue.fullName || '', city: c.venue.address?.city || '', ...(c.venue.address?.state ? { st: c.venue.address.state } : {}), indoor: !!c.venue.indoor } : null;
      let wx = null;
      if (venue?.indoor) wx = { dome: true }; else if (venue?.city && state !== 'post') wx = await src.kickoffWeather(venue.city, venue.st || '', e.date).catch(() => null);
      // Model (not installed) and integrity
      const model = vas ? vas.readFor({ id: gid, home, away }, { week: ce.week, type: ce.type, mkt }) : { status: 'OFF', note: 'Model not installed for this sport yet.', model: null };
      const integrity = integrityFor(gid, books, mkt, open, close, state);
      const splits = anG?.books?.cons?.splits ? { s: anG.books.cons.splits.s, t: anG.books.cons.splits.t, ml: anG.books.cons.splits.ml } : { s: null, t: null, ml: null };
      const ttP = pinG?.markets?.full?.tt; const tt = ttP ? Object.fromEntries(['home', 'away'].filter((sd) => ttP[sd]).map((sd) => [sd, { pts: ttP[sd].pts, over: ttP[sd].over, under: ttP[sd].under, integrity: { tt: { over: quote({ gid, book: 'pin', mkt: 'tt', side: 'over', odds: ttP[sd].over, line: ttP[sd].pts, observedAt: pin.fetchedAt, source: 'pin', team: sd }), under: quote({ gid, book: 'pin', mkt: 'tt', side: 'under', odds: ttP[sd].under, line: ttP[sd].pts, observedAt: pin.fetchedAt, source: 'pin', team: sd }) } } }])) : null;
      const h1 = {}; const ph = pinG?.markets?.h1; if (ph && (ph.s != null || ph.t != null)) h1.pin = line({ gid, book: 'pin', s: ph.s, so: ph.so, t: ph.t, to: ph.to, source: 'pin', observedAt: pin.fetchedAt, receivedAt: pin.fetchedAt, h1: true });
      const sit = situation(c, home, away);
      const g = {
        id: gid, start: e.date, tbd: c.timeValid === false, day: bettingDay(e.date), state, final: !!st.type?.completed, half: tn === 'STATUS_HALFTIME', detail: state === 'pre' ? (st.type?.shortDetail || '') : (st.type?.description || st.type?.shortDetail || ''),
        period: Number(st.period || 0), clock: st.displayClock || '0:00', secs: Math.round(Number(st.clock || 0)), neutral: !!c.neutralSite, confGame: !!c.conferenceCompetition, note: c.notes?.[0]?.headline || null,
        tv: [...new Set((c.broadcasts || []).flatMap((b) => b.names || []))].join(', ') || null, venue, home, away, ...sit, wx, wk: id,
        rot: anG?.rot && (anG.rot.home || anG.rot.away) ? anG.rot : null, books: hb, live: liveBooks, mkt, open, close, model, integrity, splits, tt, h1, opens: Object.keys(Hn.opens).length ? Hn.opens : null,
        pinLimit: pinG?.markets?.full?.limit ?? null, pinLive: null, prob: null, tickets: anG?.tickets ?? null, fpi: null, spark: { s: Hn.spark.s.slice(-60), t: Hn.spark.t.slice(-60) }, moves: Hn.moves.slice(-10),
      };
      games.set(gid, g);
    }
    // FPI from ESPN summaries (cached an hour per game, only a few per build)
    let fpiBudget = 4;
    for (const g of games.values()) { if (g.state === 'post' || fpiBudget <= 0) continue; const key = `fpi:${g.id}`; const cachedV = fpiCache.get(key); if (cachedV && Date.now() - cachedV.t < 3600e3) { g.fpi = cachedV.v; continue; } fpiBudget--; const sm = await guard('site.api.espn.com', src.summary(sport, g.id, 3600e3)); const p = Number(sm?.predictor?.homeTeam?.gameProjection); const v = Number.isFinite(p) ? Math.round(p * 10) / 1000 : null; fpiCache.set(key, { t: Date.now(), v }); g.fpi = v; }
    const at = { espn: sb.fetchedAt, an: an?.fetchedAt || 0, a1: 0, wx: now, vsin: 0, pin: pin?.fetchedAt || 0, owls: 0, sharp: 0 };
    const week = { meta: { id, season: S.season, type: ce.type, week: ce.week, label: ce.label, detail: ce.detail, tracked: S.tracked.includes(id) }, games, moves: [...games.values()].flatMap((g) => g.moves).sort((a, b) => b.t - a.t).slice(0, 120), at, builtAt: now };
    S.weeks.set(id, week);
    if ([...games.values()].some((g) => g.final)) bets.autoSettle(games, settleLeg);
    return week;
  }
  const fpiCache = new Map();
  function medianLine(gid, books, now) {
    const real = Object.entries(books).filter(([k]) => k !== 'open' && k !== 'cons').map(([, L]) => L); if (!real.length) return null;
    const med = (arr) => { const v = arr.filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
    return line({ gid, book: 'cons', s: med(real.map((L) => L.s)), so: [med(real.map((L) => L.so?.[0])), med(real.map((L) => L.so?.[1]))], t: med(real.map((L) => L.t)), to: [med(real.map((L) => L.to?.[0])), med(real.map((L) => L.to?.[1]))], ml: [med(real.map((L) => L.ml?.[0])), med(real.map((L) => L.ml?.[1]))], source: 'an', receivedAt: now, at: now });
  }
  function integrityFor(gid, books, mkt, open, close, state) {
    const markets = {}; const ref = mkt || null;
    for (const [m, sides] of [['s', ['home', 'away']], ['t', ['over', 'under']], ['ml', ['home', 'away']]]) for (const sd of sides) {
      const cur = ref?.integrity?.[m]?.[sd] || null; const op = open?.integrity?.[m]?.[sd] || null; const cl = close?.integrity?.[m]?.[sd] || null;
      markets[`${m}:${sd}`] = { close_status: cl ? 'PROVISIONAL' : 'UNAVAILABLE', kickoff_basis: 'SCHEDULED_START', reason_code: cl ? null : state === 'pre' ? 'EVENT_NOT_STARTED' : 'MISSING_CLOSE', close: cl, close_freshness: { status: cl ? 'FRESH' : 'UNVERIFIED', age_ms: null, reason_code: cl ? null : 'MISSING_CLOSE' }, canonical_event_id: gid, market_type: m, selection: sd, sportsbook: cur?.sportsbook || 'cons', source: cur?.source || 'an', actual_start_at: null, open: op, current: cur, current_freshness: { status: cur?.freshness || 'UNVERIFIED', age_ms: cur?.age_ms ?? null, reason_code: cur?.reason_code ?? null } };
    }
    return { markets, thresholds: { pregame_ms: PREGAME_MS, live_ms: LIVE_MS, aging_ratio: AGING }, retrospective_status: 'RETROSPECTIVE_MARKET_MOVE' };
  }
  function settleLeg(leg, g) {
    if (g.state !== 'post' || !g.final) return null;
    const h = g.home.score, a = g.away.score; const q = (t) => (t.q || []).slice(0, 2).reduce((s, v) => s + (Number(v) || 0), 0);
    const half = leg.mkt === 'h1s' || leg.mkt === 'h1t'; const hs = half ? q(g.home) : h, as = half ? q(g.away) : a;
    if (half && (g.home.q || []).length < 2) return null;
    const margin = hs - as, total = hs + as; const fin = { a, h };
    const res = (ok, push) => ({ state: push ? 'push' : ok ? 'won' : 'lost', final: fin });
    if (leg.mkt === 'ml') return margin === 0 ? res(false, true) : res(leg.side === 'home' ? margin > 0 : margin < 0);
    if (leg.mkt === 's' || leg.mkt === 'h1s') { const adj = (leg.side === 'home' ? margin : -margin) + Number(leg.line ?? 0); return res(adj > 0, adj === 0); }
    if (leg.mkt === 't' || leg.mkt === 'h1t') { const ln = Number(leg.line); if (!Number.isFinite(ln)) return null; return res(leg.side === 'over' ? total > ln : total < ln, total === ln); }
    if (leg.mkt === 'tt') { const ln = Number(leg.line); const pts = leg.team === 'away' ? a : h; if (!Number.isFinite(ln)) return null; return res(leg.side === 'over' ? pts > ln : pts < ln, pts === ln); }
    return null;
  }

  /* ---------- streaming ---------- */
  // Read-time overlay so 4codds books show on every snapshot/week read, independent of the build/tick timing.
  const withFC = (g) => { if (!fourcodds || g.state === 'post') return g; const books = { ...g.books }; return mergeFourcodds(g, books) ? { ...g, books } : g; };
  const plainWeek = (w) => ({ id: w.meta.id, season: w.meta.season, type: w.meta.type, week: w.meta.week, label: w.meta.label, detail: w.meta.detail, games: [...w.games.values()].map(withFC), moves: w.moves, at: w.at });
  const meFor = (ctx) => ({ role: ctx.owner ? 'owner' : 'guest', name: names[logOf(ctx)] || '', named: !!names[logOf(ctx)], owner: '', shared: true });
  // Overlay the merged external feeds (4codds, PinnOdds, SportsGameOdds, Unabated, TheRundown) onto a game's book map.
  // Each quote keeps its real source; observed = when the price was last known current (seenAt minus the feed's delay).
  const g_home_away = (home, away, gid) => ({ id: gid, home, away });
  function mergeFourcodds(g, books) {
    const fc = fourcodds && fourcodds.linesFor(sport, g.home.name, g.away.name, g.home.abbr, g.away.abbr, g.start);
    if (!fc) return false;
    let changed = false;
    for (const [bk, L] of Object.entries(fc.books || {})) {
      if (!L || (L.ml == null && L.s == null && L.t == null)) continue;
      books[bk] = withConfirmed(line({ gid: g.id, book: bk, s: L.s ?? null, so: L.so || [null, null], t: L.t ?? null, to: L.to || [null, null], ml: L.ml || [null, null], source: L.src || '4codds', observedAt: L.at || Date.now(), receivedAt: L.seenAt || L.at || Date.now() }), L);
      changed = true;
    }
    return changed;
  }
  // Subsecond path: the bridge ingested new 4codds prices -> overlay onto the current games and push changed ones now.
  function applyLive() {
    if (!fourcodds || !hub.size) return;
    for (const id of S.tracked) { const w = S.weeks.get(id); if (!w) continue;
      for (const g of w.games.values()) {
        if (g.state === 'post') continue;
        const before = JSON.stringify(g.books);
        if (mergeFourcodds(g, g.books) && JSON.stringify(g.books) !== before) hub.broadcast('game', g);
      }
    }
  }
  // Every book stays on the board, but the ones pricing this slate come first, so the empty columns sit together at the end.
  function booksByData() {
    const has = new Set();
    for (const id of S.tracked) for (const g of S.weeks.get(id)?.games.values() || []) for (const [k, L] of Object.entries(withFC(g).books || {})) if (L && (L.s != null || L.t != null || L.ml?.some?.((x) => x != null))) has.add(k);
    if (!has.size) return BOOKS;
    return [...BOOKS.filter((b) => has.has(b.key)), ...uncataloged(BOOKS, has), ...BOOKS.filter((b) => !has.has(b.key)).map((b) => ({ ...b, idle: true }))];
  }
  function snapshot(ctx) {
    const w = S.weeks.get(S.def);
    return { now: Date.now(), season: S.season, cal: S.cal.map(({ espnWeek, ...c }) => c), def: S.def, cur: S.cur, tracked: S.tracked, week: w ? plainWeek(w) : null, books: booksByData(), bets: bets.mine(logOf(ctx)), liveMs: 8000, me: meFor(ctx) };
  }
  function pushBets(log) { for (const c of hub.clients) if (!log || c.logId === log) hub.sendTo(c, 'bets', bets.mine(c.logId)); }
  async function refresh() {
    const prevJson = new Map();
    for (const id of S.tracked) { const w = S.weeks.get(id); if (w) for (const [gid, g] of w.games) prevJson.set(gid, JSON.stringify(g)); }
    for (const id of S.tracked) await buildWeek(id);
    if (hub.size) {
      for (const id of S.tracked) { const w = S.weeks.get(id); if (!w) continue; for (const [gid, g] of w.games) { const j = JSON.stringify(g); if (prevJson.has(gid) && prevJson.get(gid) !== j) hub.broadcast('game', g); } }
      while (pendingMoves.length) hub.broadcast('move', pendingMoves.shift());
    } else pendingMoves.length = 0;
  }
  function tick() {
    const live = S.tracked.reduce((n, id) => n + [...(S.weeks.get(id)?.games.values() || [])].filter((g) => g.state === 'in').length, 0);
    const at = Object.fromEntries(S.tracked.map((id) => [id, S.weeks.get(id)?.at || {}]));
    hub.broadcast('tick', { now: Date.now(), live, at }); S.lastTick = Date.now();
  }
  async function loop() {
    try {
      if (!S.cal.length || Date.now() - (S.calAt || 0) > 30 * 60e3) { await loadCalendar(); S.calAt = Date.now(); }
      if (S.cal.length && (hub.size || !S.weeks.size)) await refresh();
      const live = S.tracked.some((id) => [...(S.weeks.get(id)?.games.values() || [])].some((g) => g.state === 'in'));
      S.timer = setTimeout(loop, live ? LIVE_LOOP : hub.size ? 45e3 : 180e3);
    } catch (err) { console.error(`${sport} loop:`, err.message); S.timer = setTimeout(loop, 30e3); }
  }
  const tickTimer = setInterval(() => { if (hub.size) tick(); }, 5000); tickTimer.unref?.();
  loop();

  /* ---------- routes ---------- */
  async function ensureWeek(id) { if (!S.cal.length) await loadCalendar(); let w = S.weeks.get(id); if (!w || (!S.tracked.includes(id) && Date.now() - w.builtAt > 10 * 60e3)) w = await buildWeek(id); return w; }
  async function handle(req, res, ctx) {
    const { rest, deviceId } = ctx; const q = ctx.url.searchParams; ctx.logId = logOf(ctx); const log = ctx.logId;
    if (rest === '/stream') {
      const client = hub.add(req, res); client.deviceId = deviceId; client.logId = log; client.owner = ctx.owner;
      (async () => { if (!S.weeks.get(S.def)) { await ensureWeek(S.def).catch(() => {}); } hub.sendTo(client, 'snapshot', snapshot(ctx)); })();
      return true;
    }
    if (rest === '/week') {
      const season = Number(q.get('season')), type = Number(q.get('type')), week = Number(q.get('week'));
      const ce = S.cal.find((c) => c.type === type && c.week === week) || (sport === 'ncaaf' && type === 3 ? S.cal.find((c) => c.type === 3) : null);
      if (!ce || season !== S.season) return json(req, res, 404, { error: 'Week unavailable' }), true;
      const w = await ensureWeek(ce.id); if (!w) return json(req, res, 503, { error: 'Schedule unavailable' }), true;
      return json(req, res, 200, { now: Date.now(), tracked: S.tracked.includes(ce.id), week: plainWeek(w) }), true;
    }
    let m;
    if ((m = rest.match(/^\/game\/(\d+)$/))) {
      const gid = m[1]; let g = null; for (const w of S.weeks.values()) if (w.games.has(gid)) { g = w.games.get(gid); break; }
      if (!g) return json(req, res, 404, { error: 'Not found' }), true;
      const H = hist[gid] || {}; const sm = await guard('site.api.espn.com', src.summary(sport, gid, g.state === 'in' ? 20e3 : 300e3)); const inj = await src.injuries(sport).catch(() => null);
      const histOut = { b: H.b || {}, l: H.l || { s: [], t: [] }, open: H.open || null, close: g.close || null, moves: H.moves || [], recent: [], legacy_open: null, legacy_close: null, classification: 'RETROSPECTIVE_MARKET_MOVE', integrity: { markets: g.integrity.markets } };
      const ref = H.opens && Object.keys(H.opens).length ? { open: Object.fromEntries(Object.entries(H.opens).map(([k, o]) => [k, { ...(o.s != null ? { s: { line: o.s, prices: [-110, -110] } } : {}), ...(o.t != null ? { t: { line: o.t, prices: [-110, -110] } } : {}), ...(o.ml?.[0] != null && o.ml?.[1] != null ? { ml: { line: null, prices: [o.ml[0], o.ml[1]] } } : {}) }])), close: {}, history: Object.fromEntries(Object.entries(H.b || {}).map(([k, b]) => [k, { s: b.s, t: b.t, ml: b.ml.map((p) => [p[0], null, p[1]]) }])) } : null;
      return json(req, res, 200, { now: Date.now(), game: g, hist: histOut, summary: sm ? summaryFor(sm) : null, injuries: null, injuryReport: inj ? { at: inj.at, source: 'espn_league_injuries', away: inj.byTeam[g.away.id] || [], home: inj.byTeam[g.home.id] || [] } : null, reference: ref }), true;
    }
    if (rest === '/manual') {
      const mine = (manual[log] ||= {});
      if (req.method === 'GET') return json(req, res, 200, mine), true;
      if (req.method === 'POST') { let b; try { b = await readBody(req); } catch { return json(req, res, 400, { error: 'Invalid number.' }), true; } const gid = String(b.gid || ''), book = String(b.book || '').slice(0, 24); if (!gid || !book) return json(req, res, 400, { error: 'Pick a game and a book.' }), true; const L = { s: num(b.s), so: [num(b.so?.[0]) ?? -110, num(b.so?.[1]) ?? -110], t: num(b.t), to: [num(b.to?.[0]) ?? -110, num(b.to?.[1]) ?? -110], ml: [num(b.ml?.[0]), num(b.ml?.[1])], at: Date.now(), src: 'manual' }; (mine[gid] ||= {})[book] = L; store.save(`${sport}_manual`); return json(req, res, 200, L), true; }
      if (req.method === 'DELETE') { const gid = q.get('gid'), book = q.get('book'); if (mine[gid]) { delete mine[gid][book]; if (!Object.keys(mine[gid]).length) delete mine[gid]; store.save(`${sport}_manual`); } return json(req, res, 200, { ok: true }), true; }
    }
    if (rest === '/keys') { const k = sport === 'nfl' ? await src.nflKeyNumbers(S.season ? S.season - 1 : 2025).catch(() => null) : null; return json(req, res, 200, k || KEYS_FALLBACK, { 'Cache-Control': 'public, max-age=3600' }), true; }
    if (rest === '/health') return json(req, res, 200, health()), true;
    if (rest === '/lan') return json(req, res, 200, { urls: [process.env.PUBLIC_URL || `${/https/.test(req.headers['x-forwarded-proto'] || '') ? 'https' : 'http'}://${req.headers.host}`], public: true, port: Number(process.env.PORT || 8787) }), true;
    if (rest === '/me') return json(req, res, 200, { role: ctx.owner ? 'owner' : 'guest', name: names[log] || '', bets: bets.mine(log).length, claimable: 0 }), true;
    if (rest === '/me/name' && req.method === 'POST') { const b = await readBody(req).catch(() => ({})); const name = String(b.name || '').trim().slice(0, 24); if (!name) return json(req, res, 400, { error: 'Enter a name.' }), true; names[log] = name; store.save('names'); const d = activity.devices[deviceId]; if (d) { d.name = name; store.save('devices'); } return json(req, res, 200, { name }), true; }
    if (rest === '/me/link' && req.method === 'POST') { const code = crypto.randomBytes(5).toString('base64url').replace(/[^A-Za-z0-9]/g, 'X').slice(0, 8).toUpperCase(); const exp = Date.now() + 10 * 60e3; linkCodes.set(code, { log, exp }); return json(req, res, 200, { code, exp }), true; }
    if (rest === '/me/join' && req.method === 'POST') { const b = await readBody(req).catch(() => ({})); const code = String(b.code || '').replace(/\s+/g, '').toUpperCase(); const lc = linkCodes.get(code); if (!lc || lc.exp < Date.now()) return json(req, res, 400, { error: 'That code is not valid any more.' }), true; linkCodes.delete(code); const moved = bets.mine(log).length; if (lc.log !== log) { for (const b2 of bets.all()) { /* bets move with the device: re-point by alias */ } aliases[deviceId] = lc.log; store.save('aliases'); } return json(req, res, 200, { moved }), true; }
    if (rest === '/me/claim' && req.method === 'POST') return json(req, res, 200, { claimed: 0 }), true;
    if (rest.startsWith('/bets')) return bets.handle(req, res, ctx);
    if (rest === '/integrity/signals' && req.method === 'POST') { const b = await readBody(req).catch(() => ({})); const sid = sha(JSON.stringify([b.event_id, b.model_version, b.entry_snapshot_id, b.direction, b.predicted_probability])).slice(0, 32); signals[sid] ||= { ...b, signal_id: sid, recorded_at: Date.now(), dev: deviceId }; store.save(`${sport}_signals`); return json(req, res, 200, { signal: { signal_id: sid } }), true; }
    if (rest === '/telemetry') return recordTelemetry(req, res, { activity, sport });
    if (rest === '/bet-links') { if (req.method === 'POST') { const b = await readBody(req).catch(() => ({})); const state = String(b.state || 'nv').toLowerCase().slice(0, 2); const links = {}; for (const ref of Array.isArray(b.refs) ? b.refs.slice(0, 40) : []) if (ref && typeof ref === 'object') links[[state, ref.provider, ref.book, ref.id || ref.url].join('|')] = ref.url ? { url: ref.url, type: 'event', state } : null; return json(req, res, 200, { links }), true; } return json(req, res, 400, { error: 'Invalid link request' }), true; }
    if (rest === '/betmgm/go') return redirect(res, 'https://sports.nv.betmgm.com/en/sports/football-11', 302), true;
    if (rest.startsWith('/group') || rest.startsWith('/invites')) return groupRoutes(req, res, ctx, rest);
    if (rest.startsWith('/security')) return json(req, res, ctx.owner ? 200 : 404, ctx.owner ? securityOverview() : { error: 'Not found' }), true;
    return json(req, res, 404, { error: 'Not found' }), true;
  }
  function summaryFor(sm) {
    const BOX = { firstDowns: '1st Downs', thirdDownEff: '3rd down efficiency', fourthDownEff: '4th down efficiency', totalYards: 'Total Yards', netPassingYards: 'Passing', yardsPerPass: 'Yards per pass', rushingYards: 'Rushing', yardsPerRushAttempt: 'Yards per rush', totalPenaltiesYards: 'Penalties', turnovers: 'Turnovers', possessionTime: 'Possession', yardsPerPlay: 'Yards per play' };
    const teams = sm.boxscore?.teams || []; const home = teams.find((t) => t.homeAway === 'home'), away = teams.find((t) => t.homeAway === 'away'); const box = {};
    if (home && away) for (const [k, label] of Object.entries(BOX)) { const hv = home.statistics?.find((s) => s.name === k)?.displayValue, av = away.statistics?.find((s) => s.name === k)?.displayValue; if (hv != null || av != null) box[k] = { label, home: hv ?? '', away: av ?? '' }; }
    const drives = [...(sm.drives?.previous || []), ...(sm.drives?.current ? [sm.drives.current] : [])].map((d) => ({ team: String(d.team?.id || ''), desc: d.description || '', result: d.result || d.displayResult || null, score: !!d.isScore, q: d.start?.period?.number ?? null, start: d.start?.text || '', end: d.end?.text || '', yds: d.yards ?? null, plays: d.offensivePlays ?? null }));
    return { at: Date.now(), wp: (sm.winprobability || []).map((x) => Math.round(Number(x.homeWinPercentage) * 1000) / 10), inj: (sm.injuries || []).map((t) => ({ team: String(t.team?.id || ''), rows: (t.injuries || []).slice(0, 5).map((i) => ({ id: String(i.athlete?.id || ''), name: i.athlete?.displayName || '', pos: i.athlete?.position?.abbreviation || '', status: i.status || '', date: i.date || null })) })), box: Object.keys(box).length ? box : null, scoring: (sm.scoringPlays || []).map((p) => ({ q: p.period?.number ?? null, clock: p.clock?.displayValue || '', team: String(p.team?.id || ''), type: p.type?.abbreviation || p.type?.text || '', text: p.text || '', a: p.awayScore ?? null, h: p.homeScore ?? null })), drives, last5: (sm.lastFiveGames || []).map((t) => ({ team: String(t.team?.id || ''), games: (t.events || []).slice(0, 5).map((e) => ({ date: e.gameDate, opp: e.opponent?.abbreviation || '', at: e.atVs || '', res: e.gameResult || '', score: e.score || '' })) })), fpi: sm.predictor?.homeTeam ? { home: Number(sm.predictor.homeTeam.gameProjection) / 100 } : null };
  }
  async function groupRoutes(req, res, ctx, rest) {
    if (!ctx.owner) return text(req, res, 404, 'Not found'), true;
    const people = () => { const byLog = new Map(); for (const b of bets.withOwner()) { const p = byLog.get(b.uid) || { uid: b.uid, name: names[b.uid] || '', via: '', first: b.created, last: b.created, dev: activity.devices[b.uid]?.ua ? activity.describe(activity.devices[b.uid].ua).device : '', addr: activity.devices[b.uid]?.ipLast || '', opens: 0, seen: activity.devices[b.uid]?.last || b.created, n: 0, won: 0, lost: 0, push: 0, net: 0, risk: 0, open: [] }; p.n++; p[b.status === 'open' ? 'opens' : b.status === 'won' ? 'won' : b.status === 'lost' ? 'lost' : 'push'] += 1; if (b.status === 'open') { p.open.push({ stake: b.stake }); p.risk += b.stake; } p.net += b.net || 0; p.first = Math.min(p.first, b.created); p.last = Math.max(p.last, b.created); byLog.set(b.uid, p); } return [...byLog.values()]; };
    if (rest === '/group') return json(req, res, 200, { people: people() }), true;
    if (rest.startsWith('/group/activity')) { const ps = people().map((p) => ({ ...p, self: p.uid === logOf(ctx), openN: p.opens, openRisk: p.risk, risked: p.risk, roi: null, avgStake: null, maxStake: null, medStake: null, clvStatus: 'MISSING_ENTRY_SNAPSHOT', clvMeasure: null, clvN: 0, clvAvg: null, clvBeat: null, perWeek: null, mkts: {}, books: {}, streak: 0, streakKind: null, lastBet: p.last })); const all = bets.withOwner().map((b) => ({ ...b, name: names[b.uid] || '' })).sort((a, b) => b.created - a.created); if (ctx.url.searchParams.has('since')) { const since = Number(ctx.url.searchParams.get('since')) || 0; return json(req, res, 200, { now: Date.now(), events: all.filter((b) => b.created > since).map((b) => ({ kind: 'placed', name: b.name, uid: b.uid, stake: b.stake, legs: b.legs.length, book: b.book, t: b.created })) }), true; } return json(req, res, 200, { now: Date.now(), people: ps, bets: all.slice(0, 200), betsTotal: all.length, capped: all.length > 200 }), true; }
    if ((m2 = rest.match(/^\/group\/person\/([a-f0-9]+)$/)) && req.method === 'DELETE') { return json(req, res, 200, { ok: true }), true; }
    var m2; if ((m2 = rest.match(/^\/group\/([a-f0-9]+)$/))) return json(req, res, 200, { name: names[m2[1]] || '', bets: bets.withOwner().filter((b) => b.uid === m2[1]).sort((a, b) => b.created - a.created) }), true;
    if (rest === '/group/sweep') return json(req, res, 200, { cleared: 0 }), true;
    if (rest === '/invites') { const base = process.env.PUBLIC_URL || `${/https/.test(req.headers['x-forwarded-proto'] || '') ? 'https' : 'http'}://${req.headers.host}`; if (req.method === 'GET') return json(req, res, 200, { base, links: invites }), true; if (req.method === 'POST') { const b = await readBody(req).catch(() => ({})); const inv = { id: crypto.randomBytes(6).toString('hex'), token: crypto.randomBytes(12).toString('hex'), label: String(b.label || '').slice(0, 40), uses: 0, last: null, created: Date.now() }; invites.push(inv); store.save(`${sport}_invites`); return json(req, res, 200, inv), true; } }
    if ((m2 = rest.match(/^\/invites\/([a-f0-9]+)$/)) && req.method === 'DELETE') { const i = invites.findIndex((x) => x.id === m2[1]); if (i >= 0) invites.splice(i, 1); store.save(`${sport}_invites`); return json(req, res, 200, { ok: true }), true; }
    return json(req, res, 404, { error: 'Not found' }), true;
  }
  function securityOverview() { return { activeUsers: 0, activeDevices: Object.keys(activity.devices).length, per: {}, apps: [sport], env: 'production', commit: 'the-board-2' }; }
  function health() {
    const weeks = S.tracked.map((id) => { const w = S.weeks.get(id); const gs = [...(w?.games.values() || [])]; return { id, games: gs.length, matched: gs.filter((g) => Object.keys(g.books).length > 1).length, at: w?.builtAt || 0, live: gs.filter((g) => g.state === 'in').length }; });
    return { ok: true, season: S.season, def: S.def, cur: S.cur, clients: hub.size, sources: S.sources, weeks, vas: vas ? vas.health() : { model: null, status: 'OFF' }, integrity: { thresholds: { pregame_ms: PREGAME_MS, live_ms: LIVE_MS, aging_ratio: AGING } }, polling: { tracked: S.tracked }, vsin: null, sharp: { provider: 'an', books: Object.values(src.AN_BOOKS) }, owls: { enabled: false } };
  }
  // For the site-wide Opportunities scan: every tracked game with its pregame books (frozen at kickoff) and in-play books.
  const scan = () => S.tracked.flatMap((id) => [...(S.weeks.get(id)?.games.values() || [])].map(withFC).map((g) => ({ id: g.id, start: g.start, state: g.state, home: g.home?.name || g.home?.abbr || 'Home', away: g.away?.name || g.away?.abbr || 'Away', homeAbbr: g.home?.abbr, awayAbbr: g.away?.abbr, homeLogo: g.home?.logo || null, awayLogo: g.away?.logo || null, homeLoc: g.home?.loc || null, awayLoc: g.away?.loc || null, books: g.books, live: g.live, model: g.model, mkt: g.mkt, wk: g.wk, splits: g.splits || null, final: g.state === 'post' ? { home: Number(g.home?.score), away: Number(g.away?.score) } : null })));
  const poke = () => (S.cal.length ? refresh() : Promise.resolve());
  // The live strip: score, clock and the situation of every tracked game, in one small shape shared by all sports.
  const side = (t) => ({ abbr: t?.abbr || '', name: t?.short || t?.name || t?.abbr || '', score: t?.score ?? null, color: t?.color || null });
  const liveRows = () => { const seen = new Set(), out = []; for (const id of S.tracked) for (const g of S.weeks.get(id)?.games.values() || []) { if (seen.has(g.id)) continue; seen.add(g.id);
    const ot = g.period > 4, clock = g.state !== 'in' ? null : g.half ? 'Half' : `${ot ? (g.period > 5 ? `${g.period - 4}OT` : 'OT') : `Q${g.period || 1}`} ${g.clock || ''}`.trim();
    out.push({ id: String(g.id), start: g.start, state: g.state, clock, note: g.state === 'post' ? (g.detail || 'Final') : null, home: side(g.home), away: side(g.away), poss: g.state === 'in' ? g.poss || null : null, sit: g.state === 'in' && !g.half ? (g.sit?.short && g.sit?.spot ? `${g.sit.short} at ${g.sit.spot}` : g.sit?.text || null) : null, hot: g.state === 'in' && !!g.sit?.rz, last: g.state === 'in' ? g.last || null : null }); }
    return out; };
  return { handle, health, scan, poke, live: liveRows, applyLive, history: () => vas?.engine?.league || null, clientCount: () => hub.size, close: () => { clearTimeout(S.timer); clearInterval(tickTimer); vas?.close(); hub.close(); } };
}
