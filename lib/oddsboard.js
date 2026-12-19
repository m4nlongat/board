// The odds board: every game of a sport with every book's price side by side, the fair (no-vig) price, the best price
// per side and each price's edge against fair. Serves /board (the page), /api/board/:sport (snapshot) and
// /api/board/:sport/stream (SSE `board` events whenever a price changes, plus a heartbeat every 15 s).
// Built only from what the sport engines already hold (engine.scan()), so it shows exactly the prices the rest of the
// site uses, with their real source and freshness.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { json, serveFile, notFound } from './http.js';
import { SseHub } from './sse.js';

const SPORTS = ['nfl', 'ncaaf', 'nhl', 'mlb'];
const LABEL = { nfl: 'NFL', ncaaf: 'NCAAF', nhl: 'NHL', mlb: 'MLB' };
const MARKETS = [['ml', ['ml'], ['home', 'away']], ['s', ['s', 'rl'], ['home', 'away']], ['t', ['t'], ['over', 'under']]];
const SHARP = ['pin', 'circa'];
const SKIP = new Set(['cons', 'open']);
const PUSH_MS = 2000, BEAT_MS = 15_000;
// Past this edge a price is almost always stale, suspended or a different market: shown, flagged, never ranked best.
const SUSPECT_EV = 15;

export const implied = (a) => (a == null || !Number.isFinite(a) || Math.abs(a) < 100 ? null : a > 0 ? 100 / (a + 100) : -a / (-a + 100));
export const decimal = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
const toAmerican = (p) => (!(p > 0 && p < 1) ? null : p > 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p));
const median = (v) => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const quotesOf = (L) => L?.integrity || L?.quote_meta || null;
const usable = (q) => !!q && Number.isFinite(q.american_odds) && Math.abs(q.american_odds) >= 100 && q.freshness !== 'STALE' && q.freshness !== 'SUSPENDED';

// One game -> { ml|s|t: { line, fair:{side:american}, fairFrom, hold, best:{side:{book,odds,line}}, quotes:{book:{side:{odds,line,ev,fresh,src,age}}} } }
export function gameMarkets(books, now = Date.now()) {
  const out = {};
  for (const [mkt, keys, sides] of MARKETS) {
    const per = {};     // book -> { side: quote }
    for (const [bk, L] of Object.entries(books || {})) {
      if (SKIP.has(bk)) continue; const Q = quotesOf(L); if (!Q) continue;
      const M = keys.map((k) => Q[k]).find(Boolean); if (!M) continue;
      const row = {};
      for (const sd of sides) { const q = M[sd]; if (!usable(q)) continue; row[sd] = q; }
      if (Object.keys(row).length) per[bk] = row;
    }
    if (!Object.keys(per).length) continue;
    // The market's number: the sharp book's, else the most common one (spread on the home side, total on the over).
    const lineOf = (row) => (mkt === 'ml' ? null : Number((row[sides[0]] || {}).line_value ?? (mkt === 's' && row[sides[1]] ? -row[sides[1]].line_value : row[sides[1]]?.line_value)));
    let line = null, fairFrom = null;
    if (mkt !== 'ml') {
      const sharp = SHARP.find((b) => per[b] && sides.every((s) => per[b][s]));
      if (sharp) line = lineOf(per[sharp]);
      else { const n = {}; for (const row of Object.values(per)) { const l = lineOf(row); if (Number.isFinite(l)) n[l] = (n[l] || 0) + 1; } const top = Object.entries(n).sort((a, b) => b[1] - a[1] || Math.abs(a[0]) - Math.abs(b[0]))[0]; line = top ? Number(top[0]) : null; }
    }
    const atLine = (bk) => mkt === 'ml' || lineOf(per[bk]) === line;
    const twoWay = (bk) => sides.every((s) => per[bk][s]);
    const novig = (bk) => { const p = sides.map((s) => implied(per[bk][s].american_odds)); const t = p[0] + p[1]; return t > 0 ? p.map((x) => x / t) : null; };
    // Fair: Pinnacle (or Circa) no-vig at the number; otherwise the median no-vig across every two-way book at it.
    let fair = null;
    const sharp = SHARP.find((b) => per[b] && twoWay(b) && atLine(b));
    if (sharp) { fair = novig(sharp); fairFrom = sharp; }
    else { const ps = Object.keys(per).filter((b) => twoWay(b) && atLine(b)).map(novig).filter(Boolean); if (ps.length >= 2) { const h = median(ps.map((p) => p[0])); fair = [h, 1 - h]; fairFrom = `median of ${ps.length}`; } }
    const quotes = {}, best = {}, holds = [];
    for (const [bk, row] of Object.entries(per)) {
      quotes[bk] = {};
      for (const sd of sides) {
        const q = row[sd]; if (!q) continue;
        const ln = mkt === 'ml' ? null : Number(q.line_value);
        const obs = Date.parse(q.source_observed_at || '') || null;
        const i = sides.indexOf(sd);
        const ev = fair && (mkt === 'ml' || ln === (sd === 'away' ? -line : line)) ? r2((fair[i] * decimal(q.american_odds) - 1) * 100) : null;
        const suspect = ev != null && ev > SUSPECT_EV;
        quotes[bk][sd] = { odds: q.american_odds, line: ln, ev, fresh: q.freshness || null, src: q.source || null, age: obs ? Math.max(0, now - obs) : null, ...(suspect ? { suspect: true } : {}) };
        // Best price: at the market number, the highest payout; off-number and suspect quotes are shown but not ranked.
        if (!suspect && atLine(bk) && (!best[sd] || decimal(q.american_odds) > decimal(best[sd].odds))) best[sd] = { book: bk, odds: q.american_odds, line: ln, ev };
      }
      if (twoWay(bk) && atLine(bk)) holds.push(implied(row[sides[0]].american_odds) + implied(row[sides[1]].american_odds) - 1);
    }
    const bestHold = sides.every((s) => best[s]) ? r2((implied(best[sides[0]].odds) + implied(best[sides[1]].odds) - 1) * 100) : null;
    out[mkt] = { sides, line, fairFrom, fair: fair ? Object.fromEntries(sides.map((s, i) => [s, toAmerican(fair[i])])) : null, best, bestHold, arb: arbOf(sides, best, (bk, sd) => per[bk]?.[sd]), hold: holds.length ? r2(median(holds) * 100) : null, quotes };
  }
  return out;
}

// Arbitrage: the best prices on both sides at the same number pay more than they cost together (hold below zero).
// Returns the guaranteed return and the stake split, and whether both prices are confirmed current (FRESH).
export function arbOf(sides, best, quoteOf = () => null) {
  if (!sides.every((s) => best[s])) return null;
  const inv = sides.map((s) => 1 / decimal(best[s].odds)), tot = inv[0] + inv[1];
  if (!(tot < 1)) return null;
  return { pct: r2((1 / tot - 1) * 100), stakes: Object.fromEntries(sides.map((s, i) => [s, r2((inv[i] / tot) * 100)])), books: Object.fromEntries(sides.map((s) => [s, best[s].book])), confirmed: sides.every((s) => (quoteOf(best[s].book, s)?.freshness || 'FRESH') === 'FRESH') };
}

// Line movement: the first market this server saw for a game (persisted, so it survives restarts) against now.
// line = how far the number moved (home spread / total), prob = how far the fair chance of the first side moved, in points.
export function applyOpens(sport, rows, opens, now = Date.now()) {
  let dirty = false;
  for (const g of rows) {
    const k = `${sport}:${g.id}`; const e = opens[k] ||= (dirty = true, { at: now, start: g.start });
    for (const [mkt, m] of Object.entries(g.markets)) {
      if (!m.fair || g.state === 'in') { if (e[mkt]) m.open = e[mkt]; continue; }   // live prices never become the opener
      if (!e[mkt]) { e[mkt] = { at: now, line: m.line, fair: m.fair }; dirty = true; }
      m.open = e[mkt];
    }
    for (const m of Object.values(g.markets)) {
      if (!m.open || !m.fair) continue;
      const s0 = m.sides[0], p = (a) => implied(a) / (implied(m.fair[m.sides[0]]) + implied(m.fair[m.sides[1]]));
      const pOpen = implied(m.open.fair[s0]) / (implied(m.open.fair[m.sides[0]]) + implied(m.open.fair[m.sides[1]]));
      m.move = { line: m.line != null && m.open.line != null ? r2(m.line - m.open.line) : null, prob: r2((p(m.fair[s0]) - pOpen) * 100) };
    }
  }
  for (const [k, e] of Object.entries(opens)) if (k.startsWith(`${sport}:`) && e.start && Date.parse(e.start) < now - 3 * 86400e3) { delete opens[k]; dirty = true; }
  return dirty;
}

export function buildBoard(sport, games, now = Date.now()) {
  const counts = {};
  const rows = (games || []).filter((g) => g && g.state !== 'post').map((g) => {
    const liveBooks = g.state === 'in' && g.live && Object.keys(g.live).length ? g.live : null;
    const markets = gameMarkets(liveBooks || g.books, now);
    for (const m of Object.values(markets)) for (const bk of Object.keys(m.quotes)) counts[bk] = (counts[bk] || 0) + 1;
    const edge = Math.max(-Infinity, ...Object.values(markets).flatMap((m) => Object.values(m.best).map((b) => b.ev ?? -Infinity)));
    return { id: String(g.id), start: g.start || null, state: g.state || 'pre', live: !!liveBooks, home: g.home, away: g.away, homeAbbr: g.homeAbbr || null, awayAbbr: g.awayAbbr || null, markets, topEdge: Number.isFinite(edge) ? edge : null };
  }).sort((a, b) => (a.state === 'in' ? 0 : 1) - (b.state === 'in' ? 0 : 1) || String(a.start).localeCompare(String(b.start)));
  const books = Object.keys(counts).sort((a, b) => (SHARP.indexOf(b) >= 0) - (SHARP.indexOf(a) >= 0) || SHARP.indexOf(a) - SHARP.indexOf(b) || counts[b] - counts[a] || a.localeCompare(b));
  return { sport, label: LABEL[sport] || sport.toUpperCase(), at: now, books, games: rows };
}

export async function createOddsBoard({ root, engines, sourcesHealth, store = null }) {
  const opens = store ? store.get('board_opens', {}) : {};
  const names = {}, colors = {}, poked = {};
  for (const f of ['football', 'mlb', 'nhl']) {
    try { for (const b of JSON.parse(await fsp.readFile(path.join(root, `lib/catalog/${f}-books.json`), 'utf8'))) { names[b.key] ||= b.short && b.short.length > 3 ? b.short : b.name || b.short; if (b.color) colors[b.key] ||= b.color; } } catch {}
  }
  Object.assign(names, { espnbet: names.espnbet || 'ESPN BET', kalshi: names.kalshi || 'Kalshi', polymarket: names.polymarket || 'Polymarket' });
  const dir = path.join(root, 'web/board');
  const hubs = Object.fromEntries(SPORTS.map((s) => [s, new SseHub()]));
  const last = {};
  const snap = (sport) => {
    let games = []; try { games = engines[sport]?.scan?.() || []; } catch (err) { console.error(`board ${sport}:`, err.message); }
    const b = buildBoard(sport, games);
    if (applyOpens(sport, b.games, opens) && store) store.save('board_opens', 5000);
    return { ...b, names: Object.fromEntries(b.books.map((k) => [k, names[k] || k])), colors: Object.fromEntries(b.books.filter((k) => colors[k]).map((k) => [k, colors[k]])), sources: sourcesHealth().map(({ id, name, state, paused, dataAgeMs, delaySec, events, error, note }) => ({ id, name, state: paused ? 'paused' : state, dataAgeMs, delaySec, events, error, note })) };
  };
  const sig = (b) => JSON.stringify(b.games.map((g) => [g.id, g.state, g.markets]), (k, v) => (k === 'age' ? undefined : v));
  const timer = setInterval(() => {
    for (const s of SPORTS) {
      const hub = hubs[s]; if (!hub.size) continue;
      const b = snap(s); const k = sig(b);
      if (k !== last[s]?.k || Date.now() - last[s].at > BEAT_MS) { last[s] = { k, at: Date.now() }; hub.broadcast('board', b); }
    }
  }, PUSH_MS); timer.unref?.();
  async function handle(req, res) {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/board' || p === '/board/') {
      // Version the script and stylesheet by their modification time, so a deploy never pairs new HTML with cached old JS.
      const [html, ...st] = await Promise.all([fsp.readFile(path.join(dir, 'index.html'), 'utf8'), ...['board.js', 'board.css'].map((f) => fsp.stat(path.join(dir, f)))]);
      const v = st.map((x) => Math.round(x.mtimeMs).toString(36)).join('');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : html.replace(/(\/board\/board\.(?:js|css))"/g, `$1?v=${v}"`));
      return true;
    }
    let m;
    if ((m = p.match(/^\/board\/(board\.(?:js|css))$/))) return serveFile(req, res, path.join(dir, m[1]), { maxAge: 3600 }), true;
    if ((m = p.match(/^\/api\/board\/([a-z]+)(\/stream)?$/))) {
      if (!SPORTS.includes(m[1]) || !engines[m[1]]) return notFound(req, res), true;
      if (Date.now() - (poked[m[1]] || 0) > 30_000) { poked[m[1]] = Date.now(); Promise.resolve().then(() => engines[m[1]].poke?.()).catch(() => {}); }   // keep the engine polling while someone watches
      if (m[2]) { const c = hubs[m[1]].add(req, res); hubs[m[1]].sendTo(c, 'board', snap(m[1])); return true; }
      return json(req, res, 200, snap(m[1])), true;
    }
    return false;
  }
  return { handle, close: () => clearInterval(timer), clientCount: () => SPORTS.reduce((n, s) => n + hubs[s].size, 0) };
}
