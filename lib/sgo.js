// SportsGameOdds feed (api.sportsgameodds.com v2) — the primary odds source. Reads env SPORTSGAMEODDS_API_KEY.
// Pulls full-game moneyline / spread / total per bookmaker for NFL, NCAAF, MLB, NHL, mapped to board book keys.
// Each book line carries two times: seenAt (this server last received the price, i.e. it is current as of then) and
// confirmed (per market, the book's own lastUpdatedAt). Measured on 5,000 prices: lastUpdatedAt advances about every minute
// with the price unchanged, so it says when the feed last checked the book, not when the price moved. The boards judge
// freshness on seenAt; Edges also drops a price the feed has not confirmed at the book for 10 minutes.
import { feedLines } from './match.js';

const BASE = 'https://api.sportsgameodds.com/v2';
const LEAGUES = { nfl: 'NFL', ncaaf: 'NCAAF', mlb: 'MLB', nhl: 'NHL' };
export const BOOKS = { draftkings: 'dk', fanduel: 'fd', betmgm: 'mgm', caesars: 'czr', pinnacle: 'pin', circa: 'circa', bet365: 'bet365', betonline: 'betonline', bovada: 'bovada', novig: 'novig', thescorebet: 'thescore', hardrockbet: 'hardrock', betrivers: 'betrivers', fanatics: 'fanatics', lowvig: 'lowvig', mybookie: 'mybookie', betus: 'betus', kalshi: 'kalshi', polymarket: 'polymarket', unibet: 'unibet', bookmakereu: 'bookmaker', ballybet: 'ballybet', betrsportsbook: 'betr', betparx: 'betparx', fliff: 'fliff', prophetexchange: 'prophetx', espnbet: 'espnbet', betfairexchange: 'betfair', nordicbet: 'nordicbet', betclic: 'betclic', casumo: 'casumo', paddypower: 'paddypower', playup: 'playup', sportsbet: 'sportsbet', sugarhouse: 'sugarhouse', leovegas: 'leovegas', gtbets: 'gtbets', '888sport': '888sport', betsson: 'betsson', tab: 'tab', coral: 'coral', ladbrokes: 'ladbrokes', neds: 'neds', marathonbet: 'marathonbet', betfairsportsbook: 'betfairsportsbook', betanysports: 'betanysports', coolbet: 'coolbet', boylesports: 'boylesports', matchbook: 'matchbook', betway: 'betway', tipico: 'tipico', everygame: 'everygame', betvictor: 'betvictor', tabtouch: 'tabtouch', grosvenor: 'grosvenor', livescorebet: 'livescorebet', virginbet: 'virginbet', '1xbet': '1xbet', williamhill: 'williamhill', pointsbet: 'pointsbet' };
const ODD_IDS = ['points-home-game-ml-home', 'points-away-game-ml-away', 'points-home-game-sp-home', 'points-away-game-sp-away', 'points-all-game-ou-over', 'points-all-game-ou-under'];
const EMPTY_MS = 120_000;
// SportsGameOdds meters requests per minute and entities (games returned, at least 1 per response) per hour, day and month. The
// free plan is 10 requests a minute and 2500 entities a month: one sweep of four leagues is ~60 entities, so polling every 4 s
// spends a month in three minutes, and from then on every /events is a 429. All calls go through one meter that reads the limits
// from /account/usage, spreads each allowance evenly over its window, and stops asking when one is spent.
// `share` is the part of the plan this process may use, because the live site and a preview run on the same key.
const DEFAULT_PER_MIN = 10, USAGE_EVERY_MS = 10 * 60_000;
const WINDOWS = { month: 30 * 86400_000, day: 86400_000, hour: 3600_000 };
// A bookmaker SGO returns that has no short code above is kept under its own id (lowercased, [a-z0-9_-]) instead of dropped, and counted in health().unmapped.
const slug = (id) => String(id).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 47);
const num = (v) => { const x = Number(v); return v !== '' && v != null && Number.isFinite(x) ? x : null; };

export function createSgo({ apiKey, pollMs = 4000, log = () => {}, onUpdate = () => {}, windowMs = 60_000, cooldownMs = 65_000, emptyMs = EMPTY_MS, share = 0.8 } = {}) {
  const WINDOW_MS = windowMs, COOLDOWN_MS = cooldownMs;   // one minute and 65 s in production; shortened only by tests
  const enabled = !!apiKey;
  const bySport = new Map();   // sport -> [{ home, away, homeShort, awayShort, start, live, books }]
  const status = { enabled, lastOk: {}, lastErr: null, errors: {}, events: {}, cost: {}, stream: null, latencyMs: null, nextAt: {}, backoff: {} };
  const unmapped = {};   // bookmaker id -> quotes seen, for books with no short code in BOOKS
  const timers = {}; let stopped = false, started = false;
  const meter = { paused: null, perMin: DEFAULT_PER_MIN, sent: [], cooldownUntil: 0, throttled: 0, usage: null, usageAt: null };   // usage.entities[window] = { used, max }
  const spent = () => { for (const [w, e] of Object.entries(meter.usage?.entities || {})) if (e.max && e.used >= e.max) return `${w} entity allowance used (${e.used} of ${e.max})`; return null; };
  const setPaused = () => { const why = spent(); if (why && !meter.paused) log(`sgo paused: ${why}; it resumes when /account/usage shows room`); if (!why && meter.paused) log('sgo resumed: the plan has room again'); meter.paused = why; };
  const budget = () => Math.max(1, Math.floor(meter.perMin * share));
  // Time between polls of one league so that a sweep of all of them, repeated, stays inside this process's share of every limit.
  const interval = () => {
    const counts = Object.keys(LEAGUES).map((k) => status.events[k]), sweep = Object.keys(LEAGUES).reduce((a, k) => a + Math.max(1, status.cost[k] || 0), 0);   // cost = games billed, with or without odds
    let ms = Math.max(pollMs, Math.ceil(Math.max(1, counts.filter((n) => n > 0).length || counts.length) * WINDOW_MS / budget()));
    for (const [w, len] of Object.entries(WINDOWS)) { const max = meter.usage?.entities?.[w]?.max; if (max) ms = Math.max(ms, Math.ceil(sweep * len / (max * share))); }
    return Math.min(ms, 7 * WINDOWS.day);   // setTimeout cannot hold much more than 24 days
  };
  const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); });
  // One request at a time: resolves when this request fits the window and no cooldown is running, and returns the release to call
  // when the response is in, so a 429 is seen before the next league sends anything.
  let gate = Promise.resolve();
  const acquire = () => { let release; const mine = new Promise((r) => { release = r; }); const ready = gate.then(async () => {
    for (;;) {
      if (stopped) return;
      const now = Date.now(); meter.sent = meter.sent.filter((t) => now - t < WINDOW_MS);
      const wait = Math.max(meter.cooldownUntil - now, meter.sent.length >= budget() ? meter.sent[0] + WINDOW_MS - now + 50 : 0);
      if (wait <= 0) { meter.sent.push(now); return; }
      meter.throttled++; await sleep(Math.min(wait, 5000));
    }
  }); gate = mine; return ready.then(() => release); };

  async function api(path, params) {
    const u = new URL(BASE + path); for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
    const refuse = () => { const e = new Error(`paused: ${meter.paused}`); e.paused = true; return e; };
    if (meter.paused) throw refuse();
    const release = await acquire();
    if (stopped) { release(); throw new Error('closed'); }
    if (meter.paused) { meter.sent.pop(); release(); throw refuse(); }
    try {
      const t0 = Date.now();
      const r = await fetch(u, { headers: { 'x-api-key': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
      if (r.status === 429) meter.cooldownUntil = Math.max(meter.cooldownUntil, Date.now() + Math.max(COOLDOWN_MS, (Number(r.headers.get('retry-after')) || 0) * 1000));
      if (r.status === 429) await readUsage();   // before the next league sends: a spent allowance pauses the feed after this one 429
      if (!r.ok) { const e = new Error(`${path} -> ${r.status}`); e.status = r.status; e.retryAfter = Number(r.headers.get('retry-after')) || 0; throw e; }
      const body = await r.json(); status.latencyMs = Date.now() - t0;
      const cost = Math.max(1, body.data?.length || 0); for (const e of Object.values(meter.usage?.entities || {})) e.used += cost;   // counted here too, so the cap is seen before the next /account/usage
      setPaused();
      return body;
    } finally { release(); }
  }
  function parse(ev, seenAt) {
    if (ev.status?.completed || ev.status?.cancelled || ev.status?.ended) return null;
    const H = ev.teams?.home?.names || {}, A = ev.teams?.away?.names || {};
    if (!H.long || !A.long) return null;
    const o = ev.odds || {}, books = {};
    const b = (bk) => (books[bk] ||= { ml: [null, null], s: null, so: [null, null], t: null, to: [null, null], confirmed: {}, seenAt, src: 'SportsGameOdds' });
    const each = (id, mkt, fn) => { for (const [bm, d] of Object.entries(o[id]?.byBookmaker || {})) { if (d.available === false) continue; const bk = BOOKS[bm] || slug(bm); if (!BOOKS[bm]) unmapped[bm] = (unmapped[bm] || 0) + 1; const odds = num(d.odds); if (odds == null) continue; const x = b(bk); fn(x, d, odds); const at = Date.parse(d.lastUpdatedAt); if (at > 0) x.confirmed[mkt] = Math.min(at, x.confirmed[mkt] ?? seenAt); } };
    // Each book's own link to its bet slip for that price, where the feed has one (DraftKings, FanDuel, Caesars, BetMGM...).
    const link = (x, mkt, i, d) => { if (typeof d.deeplink === 'string' && /^https:\/\//.test(d.deeplink)) ((x.links ||= {})[mkt] ||= [null, null])[i] = d.deeplink.slice(0, 400); };
    each(ODD_IDS[0], 'ml', (x, d, p) => { x.ml[0] = p; link(x, 'ml', 0, d); });
    each(ODD_IDS[1], 'ml', (x, d, p) => { x.ml[1] = p; link(x, 'ml', 1, d); });
    each(ODD_IDS[2], 's', (x, d, p) => { x.so[0] = p; link(x, 's', 0, d); if (num(d.spread) != null) x.s = num(d.spread); });
    each(ODD_IDS[3], 's', (x, d, p) => { x.so[1] = p; link(x, 's', 1, d); if (x.s == null && num(d.spread) != null) x.s = -num(d.spread); });
    each(ODD_IDS[4], 't', (x, d, p) => { x.to[0] = p; link(x, 't', 0, d); if (num(d.overUnder) != null) x.t = num(d.overUnder); });
    each(ODD_IDS[5], 't', (x, d, p) => { x.to[1] = p; link(x, 't', 1, d); if (x.t == null) x.t = num(d.overUnder); });
    for (const [k, L] of Object.entries(books)) {
      if (L.so[0] == null || L.so[1] == null) { L.s = null; L.so = [null, null]; }   // half a market is not a market
      if (L.to[0] == null || L.to[1] == null) { L.t = null; L.to = [null, null]; }
      if (L.ml[0] == null || L.ml[1] == null) L.ml = [null, null];
      if (L.ml[0] == null && L.s == null && L.t == null) delete books[k];
      else L.at = seenAt;
    }
    return Object.keys(books).length ? { home: H.long, away: A.long, homeShort: H.short, awayShort: A.short, start: ev.status?.startsAt, live: !!ev.status?.live, books } : null;
  }
  async function pollSport(sport) {
    let next = interval();
    try {
      const list = []; let cursor, cost = 0;
      for (let page = 0; page < 5; page++) {
        const j = await api('/events', { leagueID: LEAGUES[sport], oddsAvailable: 'true', finalized: 'false', limit: 100, oddIDs: ODD_IDS.join(','), ...(cursor ? { cursor } : {}) });
        const seenAt = Date.now(); cost += Math.max(1, j.data?.length || 0);
        for (const ev of j.data || []) { const g = parse(ev, seenAt); if (g) list.push(g); }
        cursor = j.nextCursor; if (!cursor) break;
      }
      bySport.set(sport, list); try { onUpdate(sport); } catch {}
      status.lastOk[sport] = Date.now(); status.events[sport] = list.length; status.cost[sport] = cost; status.errors[sport] = null; status.backoff[sport] = 0;
      next = list.length ? interval() : Math.max(emptyMs, interval());
    } catch (err) {
      status.lastErr = `${sport}: ${err.message}`; status.errors[sport] = err.message; if (!err.paused) log(`sgo ${sport}: ${err.message}`);
      if (err.paused) { status.backoff[sport] = 0; return emptyMs; }   // costs nothing: api() refuses before sending
      const b = status.backoff[sport] = err.status === 429 ? 0 : Math.min(120_000, Math.max(pollMs, (status.backoff[sport] || pollMs) * 2));
      next = Math.max(b, interval(), (err.retryAfter || 0) * 1000, meter.cooldownUntil - Date.now() + 1000);
    }
    return next;
  }
  // The plan's real limits and what every process on this key has used. The endpoint is free of the limits and answers while /events
  // is refused, so it skips the gate. Never stores the key id or account email.
  async function readUsage() {
    try {
      const r = await fetch(`${BASE}/account/usage`, { headers: { 'x-api-key': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`/account/usage -> ${r.status}`);
      const d = (await r.json())?.data, rl = d?.rateLimits || {}, get = (w, k) => rl[`per-${w}`]?.[k];
      const now = Date.now(), pm = get('minute', 'max-requests'); meter.perMin = pm === 'unlimited' ? 1000 : num(pm) || meter.perMin;
      // Requests this minute from another process (a preview, or the deployment being replaced) fill this window too.
      const mine = meter.sent.filter((t) => now - t < WINDOW_MS).length, others = (num(get('minute', 'current-requests')) || 0) - mine - 1;
      for (let i = 0; i < Math.min(others, budget()); i++) meter.sent.push(now);
      const entities = {}; for (const w of Object.keys(WINDOWS)) entities[w] = { used: num(get(w, 'current-entities')) || 0, max: num(get(w, 'max-entities')) };
      meter.usage = { tier: d?.tier || null, entities }; meter.usageAt = now; setPaused();
    } catch (e) { log(`sgo usage: ${e.message}`); }
  }
  async function watchUsage() { await readUsage(); if (stopped) return; timers.usage = setTimeout(watchUsage, USAGE_EVERY_MS); timers.usage.unref?.(); }
  const linesFor = (sport, home, away, homeShort, awayShort, start) => feedLines(bySport.get(sport) || [], { sport, home, away, homeShort, awayShort, start });
  // book -> { ml: [home, away], s: [home, away, homeLine], t: [over, under, total] }: links straight to each book's bet slip,
  // with the number each link was for, so a link is only offered on a price at that same number.
  const linksFor = (sport, home, away, homeShort, awayShort, start) => {
    const f = linesFor(sport, home, away, homeShort, awayShort, start); if (!f) return null; const out = {};
    for (const [bk, L] of Object.entries(f.books)) if (L.links) out[bk] = { ml: L.links.ml || null, s: L.links.s ? [...L.links.s, L.s] : null, t: L.links.t ? [...L.links.t, L.t] : null };
    return out;
  };
  async function start() {
    if (!enabled || started) return; started = true;
    status.stream = 'not used: this feed polls REST within the plan limits';
    await watchUsage(); if (stopped) return;   // limits first, so the first sweep already keeps to them
    for (const sport of Object.keys(LEAGUES)) {
      const loop = async () => { const wait = await pollSport(sport); if (stopped) return; status.nextAt[sport] = Date.now() + wait; timers[sport] = setTimeout(loop, wait); timers[sport].unref?.(); };
      timers[sport] = setTimeout(loop, 0);
    }
    log(`sgo feed started (REST, ${meter.usage?.tier || 'unknown'} plan, ${meter.perMin} requests a minute, using ${Math.round(share * 100)}% of the plan)`);
  }
  // Newest confirmation across leagues: how current the cached prices are, apart from how fast one request is.
  const newestAt = () => Math.max(0, ...Object.values(status.lastOk)) || null;
  const health = () => ({ enabled, unmapped, rate: { paused: meter.paused, perMinute: meter.perMin, budgetPerMinute: budget(), sentLastMinute: meter.sent.filter((t) => Date.now() - t < WINDOW_MS).length, share, pollEveryMs: interval(), waits: meter.throttled, cooldownMs: Math.max(0, meter.cooldownUntil - Date.now()), usage: meter.usage, usageAt: meter.usageAt }, latencyMs: status.latencyMs, newestAt: newestAt(), pollMs: interval(), emptyPollMs: emptyMs, mode: 'poll', lastErr: Object.values(status.errors).find(Boolean) || null, errors: status.errors, events: status.events, lastOk: status.lastOk, nextAt: status.nextAt, stream: status.stream, ...(enabled ? {} : { note: 'SPORTSGAMEODDS_API_KEY not set' }) });
  const close = () => { stopped = true; for (const t of Object.values(timers)) clearTimeout(t); };
  // A cached price outlives one missed poll, up to 10 minutes; its age is always shown and judged from seenAt.
  // Other SportsGameOdds readers (lib/props.js) go through the same meter, so one process never outspends its share.
  const events = async (params) => { if (!enabled) throw new Error('no SportsGameOdds key'); if (!meter.usage) await readUsage(); return api('/events', params); };
  return { start, events, books: BOOKS, slug, checkPlan: readUsage, linesFor, linksFor, health, close, enabled, get maxAgeMs() { return Math.min(10 * 60_000, Math.max(60_000, interval() * 2)); }, delayMs: 0 };
}
