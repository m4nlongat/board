// In-page 4codds relay, injected by bridge.mjs into a real Brave tab on 4codds.com.
// Taps the page's Phoenix websocket (100ms ticks) + polls the REST board, normalises, and POSTs to THE.BOARD.
(function () {
  'use strict';
  if (window.__TB_BRIDGE__) return; window.__TB_BRIDGE__ = true;
  const TARGETS = __INGEST_TARGETS__;   // [{ url, token }]: one board or several, each with its own INGEST_TOKEN
  const SPORTS = { 'football/NFL': 'nfl', 'football/NCAAF': 'ncaaf', 'baseball/MLB': 'mlb', 'hockey/NHL': 'nhl' };
  const POST_MS = 500, BOARD_MS = 2500;
  const BOOK_MAP = { SHARPBOOKC: 'circa', STN: 'stn', BOOMERS: 'boom', HARDROCK: 'hardrock', PINNACLE: 'pin', BETMGM: 'mgm', CAESARS: 'czr', DRAFTKINGS: 'dk', FANDUEL: 'fd', BET365: 'bet365', BETRIVERS: 'betrivers', UNIBET: 'unibet', BOVADA: 'bovada', BETONLINE: 'betonline', SHARPBOOKB: 'bookmaker', LOWVIG: 'lowvig', FANATICS: 'fanatics', NOVIG: 'novig', THESCORE: 'thescore' };
  // Every book is sent: one this list does not name goes under its own 4codds code and the site finds its place.
  const bookOf = (c) => BOOK_MAP[c] || (/^[A-Za-z0-9_]{2,32}$/.test(c) ? c : null);
  const state = {}; for (const s of Object.values(SPORTS)) state[s] = { roster: new Map(), books: new Map(), dirty: false };
  const emptyLine = () => ({ ml: [null, null], s: null, so: [null, null], t: null, to: [null, null] });
  const sportOfView = (v) => SPORTS[v] || null;
  function putCell(sport, gid, cell) {
    const [market, side, lineVal, , best] = cell;
    if (!Array.isArray(best) || typeof best[0] !== 'string') return;
    const key = bookOf(best[0]), odds = best[1]; if (!Number.isFinite(odds)) return;
    const g = state[sport].books.get(gid) || {};
    const set = (bk) => { const b = g[bk] || (g[bk] = emptyLine()); if (market === 'ml') b.ml[side === 'home' ? 0 : 1] = odds; else if (market === 'sp') { if (side === 'home') b.s = lineVal; b.so[side === 'home' ? 0 : 1] = odds; } else if (market === 'tot') { b.t = lineVal; b.to[side === 'over' ? 0 : 1] = odds; } };
    if (key) set(key); set('4c');
    g.__at = window.__TB_LAST__ = Date.now(); state[sport].books.set(gid, g); state[sport].dirty = true;
  }
  const NativeWS = window.WebSocket; let currentView = null;
  window.WebSocket = function (url, protocols) {
    const ws = protocols ? new NativeWS(url, protocols) : new NativeWS(url);
    if (/\/socket\/websocket/.test(String(url))) {
      ws.addEventListener('message', (ev) => { try { const f = JSON.parse(ev.data); if (f[3] === 'cells' && f[4] && f[4].g && Array.isArray(f[4].c)) { const sport = sportOfView(currentView) || guess(f[4].g); if (sport) for (const c of f[4].c) putCell(sport, f[4].g, c); } } catch (e) {} });
      const os = ws.send.bind(ws); ws.send = (d) => { try { const f = JSON.parse(d); if (f[3] === 'phx_join' && f[4] && f[4].sub && f[4].sub.view) currentView = f[4].sub.view; } catch (e) {} return os(d); };
    }
    return ws;
  };
  window.WebSocket.prototype = NativeWS.prototype;
  function guess(gid) { for (const [sp, st] of Object.entries(state)) if (st.books.has(gid) || st.roster.has(gid)) return sp; return null; }
  async function pollBoard(view, sport) {
    try { const r = await fetch('/api/v2/live/board/' + view, { headers: { accept: 'application/json' }, credentials: 'include' }); if (!r.ok) return; const d = await r.json();
      for (const g of d.games || []) { if (!g.home || !g.away) continue; state[sport].roster.set(g.id, { home: { name: g.home.name, short: g.home.short }, away: { name: g.away.name, short: g.away.short }, start: g.start, main: g.main || {} }); for (const c of g.cells || []) putCell(sport, g.id, c); } } catch (e) {}
  }
  async function flush() {
    for (const [sport, st] of Object.entries(state)) { if (!st.dirty) continue; st.dirty = false; const games = [];
      for (const [gid, books] of st.books) { const meta = st.roster.get(gid); if (!meta) continue; const clean = {}; for (const [k, v] of Object.entries(books)) if (k !== '__at') clean[k] = v; if (!Object.keys(clean).length) continue; games.push({ id: gid, home: meta.home, away: meta.away, start: meta.start, at: books.__at || Date.now(), books: clean }); }
      if (!games.length) continue;
      const body = JSON.stringify({ sport, at: Date.now(), games });
      await Promise.all(TARGETS.map((t) => fetch(t.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ingest-token': t.token }, body })
        .then((r) => { sent[t.url] = r.ok ? { ok: true, at: Date.now(), n: (sent[t.url]?.n || 0) + games.length } : { ok: false, at: Date.now(), why: 'refused (' + r.status + ')' }; })
        .catch(() => { sent[t.url] = { ok: false, at: Date.now(), why: 'unreachable' }; }))); }
    badge();
  }
  // A small status pill on the 4codds page, so it is clear the relay runs and whether each board accepts it.
  const sent = {}; window.__TB_SENT__ = sent;   // read by the bridge agent's watchdog
  function badge() {
    let el = document.getElementById('tb-bridge'); if (!el) { el = document.createElement('div'); el.id = 'tb-bridge'; el.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;font:600 12px/1.35 system-ui,sans-serif;background:#0B0D12;color:#F2F5FA;border:1px solid rgba(255,255,255,.15);border-radius:10px;padding:8px 10px;box-shadow:0 6px 24px rgba(0,0,0,.35);max-width:320px'; document.body.appendChild(el); }
    const rows = TARGETS.map((t) => { const s = sent[t.url], host = t.url.replace(/^https?:\/\//, '').split('/')[0].split('.')[0];
      return '<div>' + (s ? (s.ok ? '<span style="color:#30D17B">●</span> ' + host + ': sending · ' + new Date(s.at).toLocaleTimeString() : '<span style="color:#FF453A">●</span> ' + host + ': ' + s.why) : '<span style="color:#F5B83D">●</span> ' + host + ': waiting for prices') + '</div>'; }).join('');
    el.innerHTML = '<div style="opacity:.7;margin-bottom:2px">THE.BOARD bridge</div>' + rows;
  }
  // --- history enrichment: fills each book's own column (both sides), which best-per-cell can't ---
  const ENRICH_MS = 1200;
  function setBook(sport, gid, code, market, side, lineVal, odds) {
    const key = bookOf(code); if (!key || !Number.isFinite(odds)) return;
    const g = state[sport].books.get(gid) || {}; const b = g[key] || (g[key] = emptyLine());
    if (market === 'ml') b.ml[side === 'home' ? 0 : 1] = odds;
    else if (market === 'sp') { if (side === 'home') b.s = lineVal; b.so[side === 'home' ? 0 : 1] = odds; }
    else if (market === 'tot') { b.t = lineVal; b.to[side === 'over' ? 0 : 1] = odds; }
    g.__at = window.__TB_LAST__ = Date.now(); state[sport].books.set(gid, g); state[sport].dirty = true;
  }
  async function history(gid, market, line) {
    const q = line != null ? '?market=' + market + '&line=' + line : '?market=' + market;
    try { const r = await fetch('/api/v2/live/game/' + gid + '/history' + q, { headers: { accept: 'application/json' }, credentials: 'include' }); if (!r.ok) return null; return await r.json(); } catch (e) { return null; }
  }
  const enrichQ = []; let enrichI = 0;
  function refreshQueue() { enrichQ.length = 0; for (const [sport, st] of Object.entries(state)) for (const [gid, meta] of st.roster) enrichQ.push({ sport, gid, main: meta.main || {} }); }
  async function enrichOne() {
    if (!enrichQ.length) refreshQueue(); if (!enrichQ.length) return;
    const { sport, gid, main } = enrichQ[enrichI++ % enrichQ.length];
    for (const [market, line] of [['ml', null], ['sp', main.sp], ['tot', main.tot]]) {
      if (market !== 'ml' && line == null) continue;
      const d = await history(gid, market, line); if (!d || !Array.isArray(d.series)) continue;
      for (const ser of d.series) { const bks = ser.books || {}; for (const code of Object.keys(bks)) { const pts = bks[code]; const last = pts && pts[pts.length - 1]; if (!last || last[1] == null) continue; setBook(sport, gid, code, ser.market || market, ser.side, ser.line != null ? ser.line : line, last[1]); } }
    }
  }
  let i = 0; const views = Object.keys(SPORTS);
  setInterval(() => { const v = views[i++ % views.length]; pollBoard(v, SPORTS[v]); }, Math.round(BOARD_MS / views.length));
  setInterval(() => { enrichOne().catch(() => {}); }, ENRICH_MS);
  setInterval(flush, POST_MS);
  badge();
  console.log('[THE.BOARD bridge] in-page relay running ->', TARGETS.map((t) => t.url).join(', '));
})();
