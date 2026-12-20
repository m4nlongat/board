// Opportunities: every sport's current prices scanned against the sharp reference (Pinnacle, else Circa).
// Serves /api/opportunities (snapshot), /api/opportunities/stream (SSE `opportunities` events: snapshot, then deltas),
// /api/opportunities/go (handoff to the book's site) and /api/opportunities/ack (render receipts -> delivery metrics).
// Row shape follows original/frontend/root/_board/opportunities.js `validRow` + `card`.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { json, redirect, readBody } from './http.js';
import { SseHub } from './sse.js';
import { fair as devig, evPct, DEFAULT_METHOD, METHOD_NAMES } from './devig.js';

const WINDOW_MS = 90_000;         // liveness only, never shown: a row drops if the scan stops confirming it for this long
const SCAN_MS = 5_000;
const REFRESH_MS = 30_000;        // re-send unchanged rows this often so the expiry window keeps rolling
const POKE_MS = 45_000;           // connected opportunity viewers make each sport engine re-poll this often
const MIN_EV = 0.5, MAX_EV = 15;  // the page's own bounds (validRow)
// A price only qualifies when it is above zero under every way of removing the reference's margin (see lib/devig.js):
// where the methods disagree (long moneyline prices), the gap is a modelling choice, not an edge.
const BAND = ['multiplicative', 'power', 'shin', 'odds-ratio'];
const REF_BOOKS = ['pin', 'circa'];
// Handoff targets for books the catalogs list without a site (the original used regional deep links; these open the book's front door).
const SITE_FALLBACK = { dk: 'https://sportsbook.draftkings.com/', fd: 'https://sportsbook.fanduel.com/', bet365: 'https://www.bet365.com/', betrivers: 'https://www.betrivers.com/', unibet: 'https://www.unibet.com/', hardrock: 'https://app.hardrock.bet/', fanatics: 'https://sportsbook.fanatics.com/', ballybet: 'https://www.ballybet.com/', betparx: 'https://www.betparx.com/', boom: 'https://www.boomerssportsbook.com/', wynn: 'https://www.wynnbet.com/', pin: 'https://www.pinnacle.com/' };
const MARKETS = [['ml', 'ml', ['home', 'away']], ['s', 's', ['home', 'away']], ['rl', 's', ['home', 'away']], ['t', 't', ['over', 'under']]];

const implied = (a) => (a == null || !Number.isFinite(a) || Math.abs(a) < 100 ? null : a > 0 ? 100 / (a + 100) : -a / (-a + 100));
const decimal = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
const sha = (s) => crypto.createHash('sha1').update(s).digest('base64url');
const quantile = (arr, p) => { if (!arr.length) return null; const v = [...arr].sort((a, b) => a - b); return Math.round(v[Math.min(v.length - 1, Math.floor(p * v.length))]); };
const quotesOf = (L) => L?.integrity || L?.quote_meta || null;
const usable = (q) => !!q && Number.isFinite(q.american_odds) && Math.abs(q.american_odds) >= 100 && (q.freshness === 'FRESH' || q.freshness === 'AGING');

export async function createOpportunities({ engines, activity }) {
  const names = {}, sites = {};
  for (const f of ['football', 'mlb', 'nhl']) {
    try { for (const b of JSON.parse(await fsp.readFile(new URL(`./catalog/${f}-books.json`, import.meta.url), 'utf8'))) { names[b.key] ||= b.name; if (b.site) sites[b.key] ||= b.site; } }
    catch (err) { console.error(`opportunities: catalog ${f}:`, err.message); }
  }
  for (const [k, u] of Object.entries(SITE_FALLBACK)) sites[k] ||= u;
  const hub = new SseHub();
  let rows = new Map();            // id -> row (public fields only)
  let revision = 0, lastSent = 0, serverAt = Date.now();
  const acks = new Map();          // token -> issuedAt
  const samples = [];              // { at, receipt, render }
  const lastPoke = {}, inflight = {};

  function scanBooks(sport, g, books, live, out) {
    const refKey = REF_BOOKS.find((k) => quotesOf(books[k])); if (!refKey) return;
    const refQ = quotesOf(books[refKey]);
    for (const [rawMkt, mkt, sides] of MARKETS) {
      const r = refQ[rawMkt]; if (!r || !sides.every((s) => usable(r[s]))) continue;
      const pair = sides.map((s) => r[s].american_odds);
      const fairBy = Object.fromEntries(BAND.map((m) => [m, devig(pair, m)]));
      const main = fairBy[DEFAULT_METHOD]; if (!main) continue;
      for (const [book, L] of Object.entries(books)) {
        if (book === refKey || book === 'cons' || book === 'open' || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(book)) continue;
        const Q = quotesOf(L)?.[rawMkt]; if (!Q) continue;
        for (const side of sides) {
          const q = Q[side]; if (!usable(q)) continue;
          const line = mkt === 'ml' ? null : Number(q.line_value);
          if (mkt !== 'ml' && (!Number.isFinite(line) || Number(r[side].line_value) !== line)) continue; // same number only
          const si = sides.indexOf(side), p = main.p[si], ev = evPct(p, q.american_odds);
          if (!(ev >= MIN_EV && ev <= MAX_EV)) continue;
          const evs = BAND.map((m) => (fairBy[m] ? evPct(fairBy[m].p[si], q.american_odds) : null)).filter((x) => x != null);
          const evLow = Math.min(...evs), evHigh = Math.max(...evs);
          if (!(evLow > 0)) continue;   // positive only under some methods: not an edge
          const team = side === 'home' ? g.home : side === 'away' ? g.away : null;
          const label = mkt === 'ml' ? `${team} ML` : mkt === 's' ? `${team} ${line > 0 ? '+' : ''}${line}` : `${side === 'over' ? 'Over' : 'Under'} ${line}`;
          const observed = q.source_observed_at ? Date.parse(q.source_observed_at) : null;
          const delivered = Date.parse(q.provider_received_at || q.received_at || '') || serverAt;
          const id = `${sport}-${g.id}-${mkt}-${side}-${book}${live ? '-live' : ''}`.replace(/[^a-zA-Z0-9_-]/g, '');
          out.push({
            id, version: sha(`${q.american_odds}|${line}|${r[side].american_odds}|${observed || delivered}|${DEFAULT_METHOD}`).slice(0, 16), sport, book, bookName: names[book] || book,
            market: mkt, label, odds: q.american_odds, line, probability: Math.round(p * 1e4) / 1e4, evPct: Math.round(ev * 100) / 100, evLow: Math.round(evLow * 100) / 100, evHigh: Math.round(evHigh * 100) / 100, method: DEFAULT_METHOD, live, eligible: true,
            references: [{ book: refKey, odds: r[side].american_odds, line: mkt === 'ml' ? null : Number(r[side].line_value) }],
            home: g.home, away: g.away, start: g.start || null, gameId: String(g.id), observedAt: observed, deliveredAt: delivered,
            provider: q.source || q.src || 'an', handoff: !!sites[book], _pair: `${sport}-${g.id}-${mkt}-${line == null ? '' : Math.abs(line)}${live ? '-live' : ''}`, _side: side,
          });
        }
      }
    }
  }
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
    const found = [];
    for (const [sport, eng] of Object.entries(engines)) {
      if (typeof eng.scan !== 'function') continue;
      let games = []; try { games = eng.scan() || []; } catch (err) { console.error(`opportunities: ${sport} scan:`, err.message); }
      for (const g of games) {
        if (!g || g.state === 'post') continue;
        if (g.state === 'in') { if (g.live && Object.keys(g.live).length) scanBooks(sport, g, g.live, true, found); }
        else scanBooks(sport, g, g.books || {}, false, found);
      }
    }
    markTwoWay(found);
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
  const packet = (extra) => ({ revision, serverAt: Date.now(), receivedAt: serverAt, trace: null, disagreements: 0, ack: token(), metrics: metrics(), ...extra });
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
  return { handle, snapshot, health, clientCount: () => hub.size, close: () => { clearInterval(timer); hub.close(); } };
}
