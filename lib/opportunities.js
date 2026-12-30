// Opportunities: every sport's current prices scanned against the sharp references (Pinnacle, else Circa; both when both
// price the number).
// Serves /api/opportunities (snapshot), /api/opportunities/stream (SSE `opportunities` events: snapshot, then deltas),
// /api/opportunities/go (handoff to the book's site) and /api/opportunities/ack (render receipts -> delivery metrics).
// Row shape follows original/frontend/root/_board/opportunities.js `validRow` + `card`.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { json, redirect, readBody } from './http.js';
import { SseHub } from './sse.js';
import { comparable, BEFORE_COMMISSION } from './bookrules.js';
import { fair as devig, evPct, DEFAULT_METHOD } from './devig.js';
import { modelOf, modelQuote, modelWhy } from './oddsboard.js';

const WINDOW_MS = 90_000;         // liveness only, never shown: a row drops if the scan stops confirming it for this long
const SCAN_MS = 5_000;
const REFRESH_MS = 30_000;        // re-send unchanged rows this often so the expiry window keeps rolling
const POKE_MS = 45_000;           // connected opportunity viewers make each sport engine re-poll this often
// Edges under 1% kept +0.34% [-0.05, +0.73] at the close on the held-out half of this season's history and lost 4.22% on
// results (docs/clv.md), so they are not shown.
export const MIN_EV = 1, MAX_EV = 15;
// A price only qualifies when it is above zero under every way of removing the reference's margin (see lib/devig.js):
// where the methods disagree (long moneyline prices), the gap is a modelling choice, not an edge.
const BAND = ['multiplicative', 'power', 'shin', 'odds-ratio'];
const REF_BOOKS = ['pin', 'circa'];
// Handoff targets for books the catalogs list without a site (the original used regional deep links; these open the book's front door).
const SITE_FALLBACK = { dk: 'https://sportsbook.draftkings.com/', fd: 'https://sportsbook.fanduel.com/', bet365: 'https://www.bet365.com/', betrivers: 'https://www.betrivers.com/', unibet: 'https://www.unibet.com/', hardrock: 'https://app.hardrock.bet/', fanatics: 'https://sportsbook.fanatics.com/', ballybet: 'https://www.ballybet.com/', betparx: 'https://www.betparx.com/', boom: 'https://www.boomerssportsbook.com/', wynn: 'https://www.wynnbet.com/', pin: 'https://www.pinnacle.com/' };
export const MARKETS = [['ml', 'ml', ['home', 'away']], ['s', 's', ['home', 'away']], ['rl', 's', ['home', 'away']], ['t', 't', ['over', 'under']]];

const implied = (a) => (a == null || !Number.isFinite(a) || Math.abs(a) < 100 ? null : a > 0 ? 100 / (a + 100) : -a / (-a + 100));
const decimal = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
const sha = (s) => crypto.createHash('sha1').update(s).digest('base64url');
const quantile = (arr, p) => { if (!arr.length) return null; const v = [...arr].sort((a, b) => a - b); return Math.round(v[Math.min(v.length - 1, Math.floor(p * v.length))]); };
export const quotesOf = (L) => L?.integrity || L?.quote_meta || null;
export const usable = (q) => !!q && Number.isFinite(q.american_odds) && Math.abs(q.american_odds) >= 100 && (q.freshness === 'FRESH' || q.freshness === 'AGING');

// Remembers each book's last price per market, to tell a late price from a settled disagreement. When the reference moved
// toward a side at the same number and the book has not changed since, the book is late; that is worth saying on the card.
export function noteMove(moves, key, line, odds, now) {
  const cur = moves.get(key);
  if (!cur) { const e = { line, odds, movedAt: null, dir: null, seen: now }; moves.set(key, e); return e; }
  cur.seen = now;
  if (cur.line !== line || cur.odds[0] !== odds[0] || cur.odds[1] !== odds[1]) {
    const share = (o) => implied(o[0]) / (implied(o[0]) + implied(o[1]));
    Object.assign(cur, { dir: cur.line === line ? Math.sign(share(odds) - share(cur.odds)) : null, line, odds, movedAt: now });
  }
  return cur;
}
const CONFIRM_MS = 10 * 60_000, CONFIRM_LIVE_MS = 90_000;   // a price the feed has not re-confirmed at the book for longer is not offered
const LAG_MS = 60 * 60_000;

// Every price in one game that beats the sharp reference. Pinnacle is the reference for a market when it prices it,
// otherwise Circa. When both price the same number the bet has to clear both: Pinnacle and Circa disagreeing on a number
// is a disagreement about the game, not a mistake at the third book. Those are counted in ctx.held, not listed.
export function scanBooks(sport, g, books, live, out, ctx = {}) {
  const { names = {}, sites = {}, now = Date.now(), moves = new Map() } = ctx;
  const r2 = (x) => Math.round(x * 100) / 100;
  const current = (L, mkt) => !(L?.confirmed?.[mkt] && now - L.confirmed[mkt] > (live ? CONFIRM_LIVE_MS : CONFIRM_MS));
  // My model prices every bet it covers, as a book of its own. It is a pregame number, so it says nothing on a live price.
  const mdl = live ? null : modelOf(sport, g), noModel = live ? 'My model is a pregame number. It does not know the score, so it does not price a live bet.' : mdl ? null : modelWhy(sport, g);
  for (const [rawMkt, mkt, sides] of MARKETS) {
    const lineOf = (q) => (mkt === 'ml' ? null : Number(q.line_value));
    const track = (book, Q) => (sides.every((s) => usable(Q[s])) ? noteMove(moves, `${sport}:${g.id}:${mkt}:${book}:${live ? 1 : 0}`, lineOf(Q[sides[0]]), sides.map((s) => Q[s].american_odds), now) : null);
    const refs = [];
    for (const book of REF_BOOKS) {
      const Q = quotesOf(books[book])?.[rawMkt]; if (!Q || !sides.every((s) => usable(Q[s])) || !current(books[book], mkt)) continue;
      const pair = sides.map((s) => Q[s].american_odds), by = BAND.map((m) => devig(pair, m)).filter(Boolean), main = devig(pair, DEFAULT_METHOD);
      if (main) refs.push({ book, Q, by, main, move: track(book, Q) });
    }
    if (!refs.length) continue;
    for (const [book, L] of Object.entries(books)) {
      if (book === refs[0].book || book === 'cons' || book === 'open' || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(book) || !comparable(sport, book, mkt)) continue;
      const Q = quotesOf(L)?.[rawMkt]; if (!Q || !current(L, mkt)) continue;
      const own = track(book, Q);
      sides.forEach((side, si) => {
        const q = Q[side]; if (!usable(q)) return;
        const line = lineOf(q); if (mkt !== 'ml' && !Number.isFinite(line)) return;
        // Same number only: a price at -3 is never judged against a price at -3.5.
        const against = refs.filter((r) => r.book !== book && lineOf(r.Q[side]) === line).map((r) => {
          const evs = r.by.map((f) => evPct(f.p[si], q.american_odds));
          return { book: r.book, odds: r.Q[side].american_odds, p: r.main.p[si], ev: evPct(r.main.p[si], q.american_odds), low: Math.min(...evs), high: Math.max(...evs) };
        });
        const m = against[0]; if (!m || m.book !== refs[0].book) return;
        if (!(m.ev >= MIN_EV && m.ev <= MAX_EV && m.low > 0)) return;   // positive only under some ways of removing the fee: not an edge
        if (against.some((x) => !(x.low > 0))) { if (ctx.held != null) ctx.held++; return; }
        const team = side === 'home' ? g.home : side === 'away' ? g.away : null;
        const label = mkt === 'ml' ? `${team} ML` : mkt === 's' ? `${team} ${line > 0 ? '+' : ''}${line}` : `${side === 'over' ? 'Over' : 'Under'} ${line}`;
        const observed = L.confirmed?.[mkt] || (q.source_observed_at ? Date.parse(q.source_observed_at) : null);
        const delivered = Date.parse(q.provider_received_at || q.received_at || '') || now;
        const rm = refs[0].move, toward = rm?.dir === (si === 0 ? 1 : -1);
        const refMovedAt = toward && own && rm.movedAt && now - rm.movedAt < LAG_MS && !(own.movedAt >= rm.movedAt) ? rm.movedAt : null;
        const mine = modelQuote(mdl, mkt, side, line, q.american_odds, m.p);
        out.push({
          id: `${sport}-${g.id}-${mkt}-${side}-${book}${live ? '-live' : ''}`.replace(/[^a-zA-Z0-9_-]/g, ''),
          version: sha(`${q.american_odds}|${line}|${against.map((x) => `${x.book}${x.odds}:${r2(x.ev)}`).join('|')}|${observed || delivered}|${refMovedAt || ''}|${DEFAULT_METHOD}|${mine ? `${mine.fair}:${mine.ev}:${mine.own?.line}:${mine.own?.odds}` : ''}`).slice(0, 16), sport, book, bookName: names[book] || book,
          market: mkt, side, label, odds: q.american_odds, line, probability: Math.round(m.p * 1e4) / 1e4, evPct: r2(m.ev), evLow: r2(m.low), evHigh: r2(m.high), method: DEFAULT_METHOD, live, eligible: true,
          references: against.map((x) => ({ book: x.book, odds: x.odds, line, evPct: r2(x.ev), evLow: r2(x.low) })), refMovedAt, beforeCommission: BEFORE_COMMISSION.has(book),
          model: mine, modelWhy: mine ? null : noModel || (mdl.margin == null && !mdl.goals ? 'My model gives a win chance in this sport, so it prices the moneyline only.' : mdl.goals && mkt === 's' ? 'My model prices the 1.5 puck line only.' : 'My model has no number for this bet.'),
          home: g.home, away: g.away, homeLogo: g.homeLogo || null, awayLogo: g.awayLogo || null, start: g.start || null, gameId: String(g.id), observedAt: observed, deliveredAt: delivered,
          provider: q.source || q.src || 'an', handoff: !!sites[book], _pair: `${sport}-${g.id}-${mkt}-${line == null ? '' : Math.abs(line)}${live ? '-live' : ''}`, _side: side,
        });
      });
    }
  }
}

export async function createOpportunities({ engines, activity }) {
  const names = {}, sites = {};
  for (const f of ['football', 'mlb', 'nhl']) {
    try { for (const b of JSON.parse(await fsp.readFile(new URL(`./catalog/${f}-books.json`, import.meta.url), 'utf8'))) { names[b.key] ||= b.name; if (b.site) sites[b.key] ||= b.site; } }
    catch (err) { console.error(`opportunities: catalog ${f}:`, err.message); }
  }
  for (const [k, u] of Object.entries(SITE_FALLBACK)) sites[k] ||= u;
  const hub = new SseHub();
  let rows = new Map();            // id -> row (public fields only)
  let revision = 0, lastSent = 0, held = 0, serverAt = Date.now();
  const acks = new Map();          // token -> issuedAt
  const samples = [];              // { at, receipt, render }
  const moves = new Map();         // sport:game:market:book:live -> its last price and when it changed
  const lastPoke = {}, inflight = {};
  let keptFor = null;              // what edges like this one kept at the close (lib/receipts.js)

  // Both sides of one number clearing the bar at different books is a disagreement between books, not a lean: the card says so.
  function markTwoWay(list) {
    const groups = new Map(); for (const r of list) (groups.get(r._pair) || groups.set(r._pair, []).get(r._pair)).push(r);
    for (const g of groups.values()) {
      const sides = [...new Set(g.map((r) => r._side))]; if (sides.length < 2) continue;
      for (const r of g) {
        const o = g.filter((x) => x._side !== r._side).sort((a, b) => b.evPct - a.evPct)[0]; if (!o) continue;
        const both = (1 / (1 / decimal(r.odds) + 1 / decimal(o.odds)) - 1) * 100;
        r.twoWay = { id: o.id, label: o.label, book: o.book, bookName: o.bookName, odds: o.odds, evPct: o.evPct, bothPct: Math.max(0, Math.round(both * 100) / 100) };
      }
    }
    for (const r of list) { delete r._pair; delete r._side; }
    return list;
  }
  function scan() {
    serverAt = Date.now();
    const found = [], ctx = { names, sites, now: serverAt, held: 0, moves };
    for (const [sport, eng] of Object.entries(engines)) {
      if (typeof eng.scan !== 'function') continue;
      let games = []; try { games = eng.scan() || []; } catch (err) { console.error(`opportunities: ${sport} scan:`, err.message); }
      for (const g of games) {
        if (!g || g.state === 'post') continue;
        if (g.state === 'in') { if (g.live && Object.keys(g.live).length) scanBooks(sport, g, g.live, true, found, ctx); }
        else scanBooks(sport, g, g.books || {}, false, found, ctx);
      }
    }
    markTwoWay(found); held = ctx.held;
    if (keptFor) for (const r of found) { try { r.kept = keptFor(r); } catch { r.kept = null; } }
    for (const [k, m] of moves) if (serverAt - m.seen > LAG_MS) moves.delete(k);
    const next = new Map(found.sort((a, b) => b.evPct - a.evPct || a.id.localeCompare(b.id)).slice(0, 400).map((r) => [r.id, { ...r, expiresAt: serverAt + WINDOW_MS }]));
    const changed = [...next.values()].filter((r) => rows.get(r.id)?.version !== r.version);
    const removed = [...rows.keys()].filter((id) => !next.has(id));
    rows = next;
    if (!hub.size) return;
    if (changed.length || removed.length) send({ type: 'delta', rows: changed, removed });
    else if (serverAt - lastSent >= REFRESH_MS && rows.size) send({ type: 'delta', rows: [...rows.values()], removed: [] });
  }
  function token() { const t = sha(`${revision}:${serverAt}:${Math.random()}`).slice(0, 12); acks.set(t, Date.now()); if (acks.size > 512) acks.delete(acks.keys().next().value); return t; }
  function metrics() {
    const since = Date.now() - 3600e3; while (samples.length && samples[0].at < since) samples.shift();
    const rec = samples.map((s) => s.receipt).filter(Number.isFinite), ren = samples.map((s) => s.render).filter(Number.isFinite);
    return { sampleCount: samples.length, windowMinutes: 60, receiptToAckMs: { p50: quantile(rec, 0.5), p95: quantile(rec, 0.95) }, renderMs: { p50: quantile(ren, 0.5), p95: quantile(ren, 0.95) }, clockKind: 'OPPORTUNITY_ENGINE_RECEIPT', description: 'Opportunity-engine receipt to rendered acknowledge' };
  }
  const packet = (extra) => ({ revision, serverAt: Date.now(), receivedAt: serverAt, trace: null, disagreements: 0, heldBack: held, ack: token(), metrics: metrics(), ...extra });
  const snapshot = () => packet({ type: 'snapshot', rows: [...rows.values()] });
  function send(delta) { revision++; lastSent = serverAt; hub.broadcast('opportunities', packet(delta)); }
  // Viewers of this page keep the sport engines polling even when nobody sits on a board.
  function poke() {
    if (!hub.size) return; const now = Date.now();
    for (const [sport, eng] of Object.entries(engines)) {
      if (typeof eng.poke !== 'function' || inflight[sport] || now - (lastPoke[sport] || 0) < POKE_MS) continue;
      lastPoke[sport] = now; inflight[sport] = Promise.resolve().then(() => eng.poke()).catch((err) => console.error(`opportunities: ${sport} poke:`, err.message)).finally(() => { inflight[sport] = null; });
    }
  }
  const timer = setInterval(() => { poke(); scan(); }, SCAN_MS); timer.unref?.();
  setTimeout(scan, 1500).unref?.();

  async function handle(req, res, ctx) {
    const p = ctx.url.pathname, q = ctx.url.searchParams;
    if (p === '/api/opportunities') return json(req, res, 200, snapshot()), true;
    if (p === '/api/opportunities/stream') { revision++; const client = hub.add(req, res); hub.sendTo(client, 'opportunities', snapshot()); poke(); return true; }
    if (p === '/api/opportunities/go') {
      const id = String(q.get('id') || ''), v = String(q.get('v') || ''), r = rows.get(id);
      const ok = !!r && r.version === v && r.expiresAt > Date.now() && r.handoff && sites[r.book];
      activity?.log(req, { k: 'handoff', text: ok ? `Opened ${r.bookName} for ${r.label} (${r.sport.toUpperCase()}, ${r.odds > 0 ? '+' : ''}${r.odds})` : `Expired opportunity link${r ? ` for ${r.label}` : ''}` });
      return redirect(res, ok ? sites[r.book] : r ? `/${r.sport}/` : '/opportunities', 302), true;
    }
    if (p === '/api/opportunities/ack') {
      if (req.method !== 'POST') return json(req, res, 405, { error: 'POST only' }), true;
      const b = await readBody(req, 4096).catch(() => ({})); const issued = acks.get(String(b.ack || ''));
      if (issued) { acks.delete(String(b.ack)); samples.push({ at: Date.now(), receipt: Date.now() - issued, render: Number.isFinite(Number(b.renderMs)) ? Number(b.renderMs) : null }); if (samples.length > 5000) samples.shift(); }
      return json(req, res, 200, { ok: true, counted: !!issued }), true;
    }
    return json(req, res, 404, { error: 'Not found' }), true;
  }
  const health = () => ({ rows: rows.size, clients: hub.size, revision, lastScanAt: serverAt, samples: samples.length });
  return { handle, snapshot, health, rows: () => [...rows.values()], setKept: (f) => { keptFor = f; }, clientCount: () => hub.size, close: () => { clearInterval(timer); hub.close(); } };
}
