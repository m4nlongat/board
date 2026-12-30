// ==UserScript==
// @name         THE.BOARD 4codds bridge
// @namespace    the-board
// @version      1.0
// @description  Relays 4codds live odds (Phoenix websocket + REST board) to THE.BOARD's ingest endpoint. Cloudflare blocks the server from fetching 4codds, so your browser is the bridge. Keep a 4codds.com tab open.
// @match        https://4codds.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==
(function () {
  'use strict';
  // ---- CONFIG: each board to feed, with that board's INGEST_TOKEN variable. Remove a line to stop feeding it. ----
  const TARGETS = [
    { url: 'https://board-production-967419ce.up.railway.app/api/ingest/4codds', token: 'REPLACE_WITH_BOARD_INGEST_TOKEN' },
    { url: 'https://the-board-production-c37f.up.railway.app/api/ingest/4codds', token: 'REPLACE_WITH_THE_BOARD_INGEST_TOKEN' },
  ].filter((t) => !/^REPLACE_/.test(t.token));
  const SPORTS = { 'football/NFL': 'nfl', 'football/NCAAF': 'ncaaf', 'baseball/MLB': 'mlb', 'hockey/NHL': 'nhl' };
  const POST_MS = 500;      // how often to flush changes to the board
  const BOARD_MS = 2500;    // REST board poll per sport (roster + sports you aren't viewing)

  const BOOK_MAP = { SHARPBOOKC: 'circa', STN: 'stn', BOOMERS: 'boom', HARDROCK: 'hardrock', PINNACLE: 'pin', BETMGM: 'mgm', CAESARS: 'czr', DRAFTKINGS: 'dk', FANDUEL: 'fd', BET365: 'bet365', BETRIVERS: 'betrivers', UNIBET: 'unibet', BOVADA: 'bovada', BETONLINE: 'betonline', SHARPBOOKB: 'bookmaker', LOWVIG: 'lowvig', FANATICS: 'fanatics', NOVIG: 'novig', THESCORE: 'thescore' };
  // Per sport: roster of gameId -> {home,away,start,league}, and gameId -> books{bookKey:{ml,s,so,t,to}} built from cells.
  const state = {}; for (const s of Object.values(SPORTS)) state[s] = { roster: new Map(), books: new Map(), dirty: false, at: 0 };
  const sportOfView = (view) => SPORTS[view] || null;
  const emptyLine = () => ({ ml: [null, null], s: null, so: [null, null], t: null, to: [null, null] });

  function putCell(sport, gid, cell) {
    const [market, side, lineVal, , best] = cell;
    if (!Array.isArray(best) || typeof best[0] !== 'string') return;
    const key = BOOK_MAP[best[0]] || (/^[A-Za-z0-9_]{2,32}$/.test(best[0]) ? best[0] : null); const odds = best[1]; if (!key || !Number.isFinite(odds)) return;
    const g = state[sport].books.get(gid) || {}; const b = g[key] || (g[key] = emptyLine());
    if (market === 'ml') b.ml[side === 'home' ? 0 : 1] = odds;
    else if (market === 'sp') { if (side === 'home') b.s = lineVal; b.so[side === 'home' ? 0 : 1] = odds; }
    else if (market === 'tot') { b.t = lineVal; b.to[side === 'over' ? 0 : 1] = odds; }
    // Always-complete "4casters" column = the best available price per side across all books.
    const c4 = g['4c'] || (g['4c'] = emptyLine());
    if (market === 'ml') c4.ml[side === 'home' ? 0 : 1] = odds;
    else if (market === 'sp') { if (side === 'home') c4.s = lineVal; c4.so[side === 'home' ? 0 : 1] = odds; }
    else if (market === 'tot') { c4.t = lineVal; c4.to[side === 'over' ? 0 : 1] = odds; }
    g.__at = Date.now(); state[sport].books.set(gid, g); state[sport].dirty = true;
  }

  // ---- 1) Tap the page's Phoenix websocket for subsecond cell deltas (no tokens needed) ----
  const NativeWS = window.WebSocket;
  let currentView = null;
  window.WebSocket = function (url, protocols) {
    const ws = protocols ? new NativeWS(url, protocols) : new NativeWS(url);
    if (/\/socket\/websocket/.test(String(url))) {
      ws.addEventListener('message', (ev) => {
        try {
          const f = JSON.parse(ev.data); // ["joinRef","ref",topic,event,payload]
          const event = f[3], payload = f[4];
          if (event === 'phx_reply' && payload?.response?.sub?.view) currentView = payload.response.sub.view;
          if (event === 'phx_join' || (f[3] === 'phx_join')) { /* join echoes */ }
          if (event === 'view' && payload?.ids) { /* roster handled via REST */ }
          if (event === 'cells' && payload?.g && Array.isArray(payload.c)) {
            const sport = sportOfView(currentView) || guessSport(payload.g);
            if (sport) for (const c of payload.c) putCell(sport, payload.g, c);
          }
        } catch (e) { /* ignore non-JSON */ }
      });
      // learn the view from the join we send
      const origSend = ws.send.bind(ws);
      ws.send = (data) => { try { const f = JSON.parse(data); if (f[3] === 'phx_join' && f[4]?.sub?.view) currentView = f[4].sub.view; } catch (e) {} return origSend(data); };
    }
    return ws;
  };
  window.WebSocket.prototype = NativeWS.prototype;
  function guessSport(gid) { for (const [sp, st] of Object.entries(state)) if (st.books.has(gid) || st.roster.has(gid)) return sp; return null; }

  // ---- 2) REST board poll: roster (team names) + full best-per-cell for every sport ----
  async function pollBoard(view, sport) {
    try {
      const r = await fetch('/api/v2/live/board/' + view, { headers: { accept: 'application/json' }, credentials: 'include' });
      if (!r.ok) return; const d = await r.json();
      for (const g of d.games || []) {
        if (!g.home || !g.away) continue;
        state[sport].roster.set(g.id, { home: { name: g.home.name, short: g.home.short }, away: { name: g.away.name, short: g.away.short }, start: g.start });
        for (const c of g.cells || []) putCell(sport, g.id, c);
      }
      state[sport].at = Date.now();
    } catch (e) { /* network hiccup */ }
  }

  // ---- 3) Flush changed games to the board ----
  async function flush() {
    for (const [sport, st] of Object.entries(state)) {
      if (!st.dirty) continue; st.dirty = false;
      const games = [];
      for (const [gid, books] of st.books) {
        const meta = st.roster.get(gid); if (!meta) continue;
        const at = books.__at || Date.now();
        const clean = {}; for (const [k, v] of Object.entries(books)) if (k !== '__at') clean[k] = v;
        if (!Object.keys(clean).length) continue;
        games.push({ id: gid, home: meta.home, away: meta.away, start: meta.start, at, books: clean });
      }
      if (!games.length) continue;
      try { const body = JSON.stringify({ sport, at: Date.now(), games }); await Promise.all(TARGETS.map((t) => fetch(t.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ingest-token': t.token }, body }).catch(() => {}))); }
      catch (e) { /* retry next cycle */ }
    }
  }

  let i = 0;
  setInterval(() => { const views = Object.keys(SPORTS); const v = views[i++ % views.length]; pollBoard(v, SPORTS[v]); }, BOARD_MS / Object.keys(SPORTS).length);
  setInterval(flush, POST_MS);
  console.log('[THE.BOARD bridge] running. Relaying 4codds ->', TARGETS.map((t) => t.url).join(', '));
})();
