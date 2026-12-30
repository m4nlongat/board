// /props: every book's player props, put on one scale. For each player and stat it turns every book's line and prices into
// one expected amount and one curve (lib/propfair.js, lib/propmath.js), judges each price against the other books, checks
// that the players add up to the game's own total and to my model's, and hands the page the measured links between stats so
// it can price several results in one game together.
// The curves, links and track record are fitted on settled games by tools/props-study.mjs (lib/propcurves.json).
// Serves GET /props (page), GET /api/props/:sport (slate) and GET /api/props/:sport/:game (one game).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { json, html, notFound, send, MIME } from './http.js';
import { modelOf, modelBook, modelWhy } from './oddsboard.js';
import { findGame } from './match.js';
import { consensus } from './propfair.js';
import * as P from './propmath.js';

const LEAGUE = { nfl: 'NFL', ncaaf: 'NCAAF', nhl: 'NHL', mlb: 'MLB' };
const SKIP = new Set(['unknown', 'prizepicks', 'underdog', 'sleeper']);   // pick'em apps post one flat price for every line
const SCORER = { nfl: 'touchdowns', ncaaf: 'touchdowns', nhl: 'points', mlb: 'points' };
const HOT_MS = 120_000, COLD_MS = 20 * 60_000, VIEWED_MS = 10 * 60_000;   // read often only while someone is looking
const OLD_MS = 45 * 60_000;     // a price the feed has not seen at the book for this long is left out
const MIN_BOOKS = 4;            // a scorer price only one or two books post is no guide to the team's total
const OUT = /^(ir|out|suspended|pup|nfi)$/i;
const FRESH_MS = 15 * 60_000;    // and a stand-out needs a price seen more recently than this
const num = (v) => { const x = Number(v); return v !== '' && v != null && Number.isFinite(x) ? x : null; };
const r = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(d));

export function oddIDs(stats) { return [...stats.flatMap((s) => [`${s}-PLAYER_ID-game-ou-over`, `${s}-PLAYER_ID-game-yn-yes`]), 'points-home-game-ou-over', 'points-away-game-ou-over', 'points-all-game-ou-over'].join(','); }

// One SportsGameOdds event -> { id, start, home, away, players, markets: { stat: { who: [quote] } } }. "Yes" is over 0.5.
export function parseEvent(ev, { books = {}, slug = (x) => x, seenAt = Date.now(), stats }) {
  const H = ev.teams?.home, A = ev.teams?.away; if (!H?.names?.long || !A?.names?.long) return null;
  if (ev.status?.started || ev.status?.live || ev.status?.ended || ev.status?.cancelled) return null;
  const want = new Set(stats), markets = {}, players = {}, odds = ev.odds || {};
  for (const [id, o] of Object.entries(odds)) {
    const [stat, who, period, type, side] = id.split('-'); if (period !== 'game' || !['over', 'yes'].includes(side)) continue;
    const team = who === 'home' || who === 'away' || who === 'all'; if (team ? stat !== 'points' || type !== 'ou' : !want.has(stat)) continue;
    const other = odds[o.opposingOddID]?.byBookmaker || {}, list = [];
    for (const [bm, d] of Object.entries(o.byBookmaker || {})) {
      if (SKIP.has(bm) || d.available === false) continue; const line = type === 'yn' ? 0.5 : num(d.overUnder), over = num(d.odds); if (line == null || over == null) continue;
      const at = Date.parse(d.lastUpdatedAt || '') || null; if (at && seenAt - at > OLD_MS) continue;
      const u = other[bm], paired = u && u.available !== false && (type === 'yn' || num(u.overUnder) === line);
      list.push({ book: books[bm] || slug(bm), line, over, under: paired ? num(u.odds) : null, at });
    }
    if (!list.length) continue; const key = team ? (who === 'all' ? 'game_points' : 'team_points') : stat, slot = ((markets[key] ||= {})[who] ||= []);
    for (const q of list) { const have = slot.find((x) => x.book === q.book); if (!have) slot.push(q); else if (have.under == null && q.under != null && have.line === q.line) Object.assign(have, q); }
    if (!team && !players[who]) { const p = ev.players?.[who]; players[who] = { name: p?.name || who.replace(/_\d+_[A-Z]+$/, '').replace(/_/g, ' '), home: p?.teamID === H.teamID ? 1 : p?.teamID === A.teamID ? 0 : -1, status: p?.status || null }; }
  }
  const nm = (t) => ({ name: t.names.long, abbr: t.names.short || t.names.medium || t.names.long });
  return { id: ev.eventID, start: ev.status?.startsAt || null, home: nm(H), away: nm(A), players, markets, seenAt };
}

const common = (B) => { const c = new Map(); for (const q of B) c.set(q.line, (c.get(q.line) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null; };

// The priced view of one game. K is the league's block of propcurves.json, model the site's own projection for it (or null).
export function priceGame(sport, g, K, model) {
  const rows = [], byWho = {}, thin = {};
  for (const [stat, whos] of Object.entries(g.markets)) {
    const S = K.stats[stat]; if (!S) continue;
    for (const [who, quotes] of Object.entries(whos)) {
      const f = consensus(S.curve, quotes, S.haircut, !!S.pool); if (!f) continue; const live = f.books.filter((b) => !b.off), line = common(live.filter((b) => S.pool || b.sides === f.sides)); if (line == null) continue;
      const s = P.split(S.curve, f.mu, line), row = { stat, who, mu: r(f.mu, 3), n: f.n, sides: f.sides, line, over: r(s.over), push: r(s.push), under: r(s.under), spread: r(f.spread, 3), books: f.books.map((b) => [b.book, b.line, b.over, b.under, r(b.mu, 2), b.vs ? r(b.vs.over) : null, b.vs ? r(b.vs.under) : null, b.off ? 1 : 0, b.at, b.margin == null ? null : r(b.margin, 3)]) };
      rows.push(row); (byWho[who] ||= {})[stat] = f.mu; if (stat === SCORER[sport] && f.books.length < MIN_BOOKS) (thin[who] = true);
    }
  }
  const players = {}; for (const [who, p] of Object.entries(g.players)) if (byWho[who]) players[who] = { ...p, role: P.role(LEAGUE[sport], byWho[who]) };
  return { rows, players, addsUp: addsUp(sport, g, K, byWho, model, thin) };
}

// The players' expectations turned into team points with the relation measured on settled games, next to what the game's own
// market and my model expect. `usual` is one standard deviation of the difference between the first two at the close.
export function addsUp(sport, g, K, byWho, model, thin = {}) {
  const A = K.addsUp || {}, sc = A.scoring, out = { teams: [], total: null, passing: [] };
  const T = P.TOP[LEAGUE[sport]], all = byWho.all?.game_points ?? null, both = (byWho.home?.team_points ?? NaN) + (byWho.away?.team_points ?? NaN);
  // The team markets are nudged so the two add up to the game total, which far more books price.
  const fix = Number.isFinite(both) && all != null ? (all - both) / 2 : 0;
  const team = (h) => { const side = h ? 'home' : 'away', mus = Object.entries(byWho).filter(([w]) => g.players[w]?.home === h).map(([w, m]) => ({ who: w, ...m })), rate = mus.filter((m) => m[SCORER[sport]] != null && !thin[m.who] && !OUT.test(g.players[m.who]?.status || '')), market = byWho[side]?.team_points == null ? null : byWho[side].team_points + fix;
    const mine = model && Number.isFinite(model.total) && Number.isFinite(model.margin) ? (model.total + (h ? 1 : -1) * model.margin) / 2 : null, sum = rate.map((m) => m[SCORER[sport]]).sort((x, y) => y - x).slice(0, T).reduce((x, y) => x + y, 0);
    const enough = !!sc && rate.length >= T;
    const qb = mus.filter((m) => m.passing_yards != null), rec = mus.filter((m) => m.receiving_yards != null && m.passing_yards == null), ps = A.passing;
    if (ps && qb.length === 1 && rec.length >= P.TOP_RECEIVERS) { const recs = rec.map((m) => m.receiving_yards).sort((x, y) => y - x).slice(0, P.TOP_RECEIVERS).reduce((x, y) => x + y, 0); out.passing.push({ home: h, who: qb[0].who, line: r(qb[0].passing_yards, 1), receivers: P.TOP_RECEIVERS, sum: r(recs, 1), implied: r(ps.base + ps.slope * recs, 1), usual: ps.sd }); }
    return { home: h, players: Math.min(T, rate.length), sum: r(sum, 3), implied: enough ? r(sc.base + sc.slope * sum, 2) : null, usual: sc?.sd ?? null, market: r(market, 2), model: r(mine, 2) }; };
  out.teams = [team(0), team(1)]; const [a, h] = out.teams, add = (x, y) => (x == null || y == null ? null : r(x + y, 2));
  out.total = { implied: add(a.implied, h.implied), usual: sc ? r(sc.sdGame, 2) : null, market: r(byWho.all?.game_points ?? null, 2), model: model && Number.isFinite(model.total) ? r(model.total, 2) : null };
  out.pHome = r(model?.pHome ?? null);
  // My model as a book on the game total: its own number and its price there with no margin. It has no spread of results
  // for one team's points, so there it posts a number without a price. `why` says why a game has nothing from it.
  out.mine = model && Number.isFinite(model.total) && model.sdT ? modelBook({ total: model.total, sdT: model.sdT }, 't', ['over', 'under']) : null;
  out.why = model?.why || null;
  return out;
}

export function createProps({ ui, ownerPath = '', sgo, engines, root, bookNames = {}, log = () => {} }) {
  const file = path.join(root, 'lib/propcurves.json'); let K = {}; try { K = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error('props: no fitted curves:', e.message); }
  // The same lean found separately in the other football league is worth saying: neither study saw the other's games.
  for (const [a, b] of [['NFL', 'NCAAF'], ['NCAAF', 'NFL']]) for (const [s, v] of Object.entries(K[a]?.stats || {})) { const o = K[b]?.stats?.[s]; if (v.lean?.holds && !o?.borrowed && o?.lean?.holds && o.lean.side === v.lean.side) v.lean.also = { league: b === 'NFL' ? 'the NFL' : 'college', n: o.lean.n, paid: o.lean.paid }; }
  const st = Object.fromEntries(Object.keys(LEAGUE).map((s) => [s, { games: [], at: 0, viewed: 0, error: null, timer: null, busy: null, priced: new Map() }])); let stopped = false, started = false;
  const enabled = !!sgo?.enabled;

  async function pull(sport) {
    const S = st[sport], k = K[LEAGUE[sport]]; if (!k) return; const stats = Object.keys(k.stats).filter((s) => !s.endsWith('_points')), games = []; let cursor;
    for (let page = 0; page < 12; page++) {
      const j = await sgo.events({ leagueID: LEAGUE[sport], oddsAvailable: 'true', started: 'false', finalized: 'false', startsBefore: new Date(Date.now() + 8 * 86400_000).toISOString(), limit: 6, oddIDs: oddIDs(stats), includeOpposingOddIDs: 'true', ...(cursor ? { cursor } : {}) });
      const seenAt = Date.now(); for (const ev of j.data || []) { const g = parseEvent(ev, { books: sgo.books, slug: sgo.slug, seenAt, stats }); if (g && Object.keys(g.players).length) games.push(g); }
      if (!S.at && games.length) S.games = [...games].sort((a, b) => String(a.start).localeCompare(String(b.start)));   // the first read after a start shows each game as it arrives
      cursor = j.nextCursor; if (!cursor) break;
    }
    games.sort((a, b) => String(a.start).localeCompare(String(b.start))); S.games = games; S.at = Date.now(); S.error = null;
    for (const g of games) { await new Promise((res) => setImmediate(res)); view(sport, g); }   // priced one game per tick, so other requests are answered in between
    for (const id of S.priced.keys()) if (!games.some((g) => g.id === id)) S.priced.delete(id);
  }
  function refresh(sport) { const S = st[sport]; return (S.busy ||= pull(sport).catch((e) => { S.error = e.message; if (!e.paused) log(`props ${sport}: ${e.message}`); }).finally(() => { S.busy = null; })); }
  function schedule(sport) { const S = st[sport]; if (stopped) return; clearTimeout(S.timer); const hot = Date.now() - S.viewed < VIEWED_MS; S.timer = setTimeout(async () => { await refresh(sport); schedule(sport); }, S.error ? 60_000 : hot ? HOT_MS : COLD_MS); S.timer.unref?.(); }
  function start() { if (!enabled || started) return; started = true; Object.keys(LEAGUE).forEach((s, i) => { const t = setTimeout(async () => { await refresh(s); schedule(s); }, 4000 + i * 4000); t.unref?.(); }); }
  function touch(sport) { const S = st[sport], cold = Date.now() - S.viewed > VIEWED_MS; S.viewed = Date.now(); if (started && cold && S.at) { if (Date.now() - S.at > HOT_MS) refresh(sport); schedule(sport); } }

  function modelFor(sport, g) {
    let rows = []; try { rows = engines[sport]?.scan?.() || []; } catch { return null; }
    for (const row of rows) { const m = findGame([{ home: g.home.name, away: g.away.name, homeShort: g.home.abbr, awayShort: g.away.abbr, start: g.start }], { sport, home: row.home, away: row.away, homeShort: row.homeAbbr, awayShort: row.awayAbbr, start: row.start }); if (m) { const mdl = modelOf(sport, row); return mdl ? { pHome: Number.isFinite(mdl.pHome) ? (m.swapped ? 1 - mdl.pHome : mdl.pHome) : null, total: mdl.total ?? null, margin: Number.isFinite(mdl.margin) ? (m.swapped ? -mdl.margin : mdl.margin) : null, sdT: mdl.sdT ?? null } : { why: row.state === 'in' ? 'My model is a pregame number and this game has started.' : modelWhy(sport, row) }; } }
    return { why: sport === 'mlb' ? 'My model does not cover MLB.' : 'My model does not have this game on its schedule.' };
  }
  function view(sport, g) {
    const S = st[sport], have = S.priced.get(g.id), model = modelFor(sport, g), key = `${g.seenAt}:${model?.total ?? ''}:${model?.margin ?? ''}:${model?.pHome ?? ''}:${model?.why ?? ''}`; if (have?.key === key) return have.v;
    const v = priceGame(sport, g, K[LEAGUE[sport]], model); S.priced.set(g.id, { key, v }); return v;
  }
  const names = (books) => Object.fromEntries([...books].map((b) => [b, bookNames[b] || b]));

  function slate(sport) {
    const S = st[sport], k = K[LEAGUE[sport]], now = Date.now(), games = [], books = new Set(), out = [];
    for (const g of S.games) {
      if (Date.parse(g.start) <= now) continue; const v = view(sport, g), prices = v.rows.reduce((n, x) => n + x.books.length, 0);
      games.push({ id: g.id, start: g.start, home: g.home, away: g.away, players: Object.keys(v.players).length, props: v.rows.length, prices, total: v.addsUp.total });
      for (const x of v.rows) { if (!v.players[x.who]) continue; for (const b of x.books) { books.add(b[0]); if (b[7] || x.sides !== 2 || x.n < 4) continue; for (const [i, side] of [[5, 'over'], [6, 'under']]) if (b[i] >= 0.02 && b[i] < 0.5 && !(b[8] && now - b[8] > FRESH_MS)) { const c = P.split(k.stats[x.stat].curve, x.mu, b[1]), p = side === 'over' ? c.over : c.under; if (p < 0.1 || p > 0.9) continue; out.push({ game: g.id, who: x.who, name: v.players[x.who].name, stat: x.stat, side, book: b[0], line: b[1], odds: side === 'over' ? b[2] : b[3], ev: b[i], p: r(p), n: x.n, mu: x.mu }); } } }
    }
    out.sort((a, b) => b.ev - a.ev); const seen = new Set(), standouts = out.filter((o) => { const key = `${o.game}${o.who}${o.stat}`; if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 40);
    return { sport, at: S.at || null, enabled, error: S.error, loading: enabled && !S.at && !S.games.length, partial: enabled && !S.at, games, standouts, names: names(books), study: k ? { games: k.games, from: k.from, to: k.to, stats: k.stats, calibration: k.calibration, gaps: k.gaps, vsBooks: k.vsBooks, moved: k.moved, jointTest: k.jointTest, addsUp: k.addsUp } : null, links: k?.links || {} };
  }
  function one(sport, id) {
    const g = st[sport].games.find((x) => x.id === id); if (!g) return null; const v = view(sport, g), books = new Set(v.rows.flatMap((x) => x.books.map((b) => b[0])));
    return { sport, id, start: g.start, home: g.home, away: g.away, seenAt: g.seenAt, ...v, names: names(books) };
  }

  const files = { 'props.js': 'web/props/props.js', 'props.css': 'web/props/props.css', 'propmath.js': 'lib/propmath.js' };
  async function handle(req, res, ctx) {
    const p = ctx.url.pathname; let m;
    if (p === '/props' || p === '/props/') {
      const [page, ...ss] = await Promise.all([fsp.readFile(path.join(root, 'web/props/index.html'), 'utf8'), ...Object.values(files).map((f) => fsp.stat(path.join(root, f)))]);
      const v = ss.map((x) => Math.round(x.mtimeMs).toString(36)).join(''); return html(req, res, 200, ui.dress(page, 'props', { admin: ctx.owner && ownerPath ? `/owner-${ownerPath}` : '' }).replace(/(\/props\/props\.(?:js|css))"/g, `$1?v=${v}"`).replace('__V__', v)), true;
    }
    if ((m = p.match(/^\/props\/(props\.js|props\.css|propmath\.js)$/))) { send(req, res, 200, await fsp.readFile(path.join(root, files[m[1]]), 'utf8'), m[1].endsWith('.js') ? MIME['.js'] : MIME['.css'], { 'Cache-Control': 'no-cache' }); return true; }
    if ((m = p.match(/^\/api\/props\/([a-z]+)(?:\/([A-Za-z0-9_-]{1,64}))?$/))) {
      if (!LEAGUE[m[1]]) return notFound(req, res), true; touch(m[1]);
      if (!m[2]) return json(req, res, 200, slate(m[1])), true;
      const g = one(m[1], m[2]); return g ? json(req, res, 200, g) : notFound(req, res), true;
    }
    return false;
  }
  const health = () => ({ enabled, sports: Object.fromEntries(Object.entries(st).map(([s, S]) => [s, { games: S.games.length, at: S.at || null, error: S.error }])) });
  const close = () => { stopped = true; for (const S of Object.values(st)) clearTimeout(S.timer); };
  return { handle, start, close, health, slate, one, state: st, touch, curve: (sport, stat) => K[LEAGUE[sport]]?.stats?.[stat]?.curve || null };
}
