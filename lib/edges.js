// /edges — the public page: every price that clears the sharp reference right now (from the Opportunities engine),
// the moves the models expect, and the published proof behind each model. This file renders the shell and serves
// /api/edges/market, one bet's price at every book; web/edges/ holds the live list, filters and detail panel.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { html, json, serveFile } from './http.js';
import { PUBLISHED } from './proof.js';
import { buildBoard } from './oddsboard.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v, d = 2) => (v == null ? '—' : (v > 0 ? '+' : '') + Number(v).toFixed(d) + '%');
const SPORT_NAME = { nfl: 'NFL', ncaaf: 'NCAAF', mlb: 'MLB', nhl: 'NHL' };

export function createEdges({ opps, engines, ownerPath, bookNames = {}, root, store = null }) {
  const dir = path.join(root, 'web/edges');
  function boards() {
    const out = [];
    for (const k of ['nfl', 'ncaaf', 'mlb', 'nhl']) {
      const e = engines[k]; let games = [];
      try { games = e?.scan?.() || []; } catch { games = []; }
      const pre = games.filter((g) => g.state === 'pre'), live = games.filter((g) => g.state === 'in');
      const books = new Set(); let hasPin = false;
      for (const g of games) for (const b of Object.keys(g.books || {})) { if (b !== 'cons' && b !== 'open') books.add(b); if (b === 'pin' || b === 'circa') hasPin = true; }
      out.push({ sport: k, name: SPORT_NAME[k], games: games.length, pre: pre.length, live: live.length, books: books.size, reference: hasPin, up: !!e });
    }
    return out;
  }
  const names = bookNames;
  // The model speaks of the home team's chance; the page names a team, so the number shown is that team's.
  const teamPct = (home, side) => Math.round((side === 'home' ? home : 1 - home) * 1000) / 10;
  function modelReads() {
    const out = [];
    for (const k of ['nfl', 'ncaaf', 'nhl']) {
      let games = []; try { games = engines[k]?.scan?.() || []; } catch { games = []; }
      for (const g of games) {
        if (k === 'nhl') {
          const v = g.vas; const r = v?.read; if (g.state !== 'pre' || !r || r.status !== 'OK' || !r.move || !['DIAMOND', 'GOLD'].includes(r.tier)) continue;
          const team = r.side === 'home' ? g.home : g.away; let best = null;
          for (const [book, L] of Object.entries(g.books || {})) { if (book === 'cons' || book === 'open') continue; const q = L.integrity?.ml?.[r.side]; if (!q || !Number.isFinite(q.american_odds)) continue; if (!best || q.american_odds > best.odds) best = { odds: q.american_odds, book, bookName: names[book] || book }; }
          const when = g.start || '';
          out.push({ sport: 'NHL', sportKey: 'nhl', kind: 'ml', home: g.home, away: g.away, when, tier: r.tier, move: r.move.logit, open: teamPct(r.move.openHomeProb, r.side), expected: teamPct(r.move.expectedHomeProb, r.side), current: r.move.currentHomeProb != null ? teamPct(r.move.currentHomeProb, r.side) : null, play: `${team} ML`, best, note: r.tier === 'DIAMOND' ? 'Read: predicted move of at least 0.08 logit, the rule that beat the close in the research holdout; this is a refit, scored live from here on.' : 'Lean: predicted move between 0.05 and 0.08 logit.' });
          continue;
        }
        const m = g.model; if (!m || m.status !== 'OK' || g.state !== 'pre') continue;
        if (k === 'ncaaf') {
          if (!m.move || !['STRONG', 'READ'].includes(m.tier)) continue;
          const side = m.move.side; const team = side === 'home' ? g.home : g.away; const cur = m.move.currentSpread ?? m.move.openSpread; const line = side === 'home' ? -cur : cur;
          let best = null; for (const [book, L] of Object.entries(g.books || {})) { if (book === 'cons' || book === 'open') continue; const q = (L.integrity || L.quote_meta)?.s?.[side]; if (!q || Number(q.line_value) !== Number(line) || !Number.isFinite(q.american_odds)) continue; if (!best || q.american_odds > best.odds) best = { odds: q.american_odds, book, bookName: names[book] || book }; }
          const when = g.start || '';
          out.push({ sport: SPORT_NAME[k], sportKey: k, kind: 'spread', home: g.home, away: g.away, when, tier: m.tier, move: m.move.margin, open: m.move.openSpread, expected: m.move.expected, current: cur, play: `${team} ${line > 0 ? '+' : ''}${line}`, best, note: 'Unproven variant A: open-safe read of the spread move; the proven variant needs several books\' openers and is being recorded for the future.' });
          continue;
        }
        if (!m.total || !['PROVEN', 'LEAN'].includes(m.total.tier)) continue;
        const side = m.total.move > 0 ? 'over' : 'under'; const current = m.total.currentTotal ?? g.mkt?.t ?? m.total.openTotal; let best = null;
        for (const [book, L] of Object.entries(g.books || {})) { if (book === 'cons' || book === 'open') continue; const q = (L.integrity || L.quote_meta)?.t?.[side]; if (!q || Number(q.line_value) !== Number(current) || !Number.isFinite(q.american_odds)) continue; if (!best || q.american_odds > best.odds) best = { odds: q.american_odds, book, bookName: names[book] || book }; }
        const when = g.start || '';
        out.push({ sport: SPORT_NAME[k], sportKey: k, home: g.home, away: g.away, when, tier: m.total.tier, move: m.total.move, open: m.total.openTotal, expected: m.total.expected, current, best, note: m.total.tier === 'PROVEN' ? 'Provisional: the rule beat the closing total in the research holdout; this is a refit, scored live from here on.' : 'Lean: below the proven threshold.' });
      }
    }
    return out.sort((a, b) => Math.abs(b.move) - Math.abs(a.move));
  }
  // Unproven NCAAF spread reads are held back from the page; the count stays visible so nothing is hidden silently.
  const isHeld = (r) => r.sportKey === 'ncaaf' && r.kind === 'spread';
  // One bet at every book: the same quotes the Odds board shows, for one game, market and side.
  function market(q) {
    const sport = String(q.get('sport') || ''), id = String(q.get('game') || ''), mk = String(q.get('market') || ''), side = String(q.get('side') || '');
    if (!SPORT_NAME[sport] || !engines[sport]) return null;
    let games = []; try { games = engines[sport].scan?.() || []; } catch { return null; }
    const src = games.find((g) => g && String(g.id) === id), g = src && buildBoard(sport, [src]).games[0], m = g?.markets[mk];
    if (!m || !m.sides.includes(side)) return null;
    const open = store?.get('board_opens', {})?.[`${sport}:${id}`]?.[mk] || null;
    const quotes = Object.entries(m.quotes).filter(([, x]) => x[side]).map(([book, x]) => ({ book, name: names[book] || book, odds: x[side].odds, line: x[side].line, ageMs: x[side].age, aging: x[side].fresh === 'AGING', suspect: !!x[side].suspect }));
    return { at: Date.now(), sport, game: id, market: mk, side, live: g.live, line: mk === 's' && side === 'away' && m.line != null ? -m.line : m.line, quotes, open: open && !g.live ? { at: open.at, line: mk === 's' && side === 'away' && open.line != null ? -open.line : open.line, fair: open.fair?.[side] ?? null } : null, split: g.splits?.[mk]?.[side] || null };
  }
  async function render({ owner }) {
    const snap = opps.snapshot(), now = Date.now();
    const rows = snap.rows.filter((r) => r.expiresAt > now);
    const seed = JSON.stringify({ rows, heldBack: snap.heldBack, serverAt: snap.serverAt, revision: snap.revision, names }).replace(/</g, '\\u003c');
    const [css, js] = await Promise.all(['edges.css', 'edges.js'].map(async (f) => `/edges/${f}?v=${Math.round((await fsp.stat(path.join(dir, f))).mtimeMs).toString(36)}`));
    const allReads = modelReads(), reads = allReads.filter((r) => !isHeld(r)), held = allReads.length - reads.length;
    const sign = (x, d = 1) => (x > 0 ? '+' : '') + Number(x).toFixed(d).replace(/\.0$/, '');
    const readRows = reads.map((r) => {
      const up = r.expected > r.open;
      const ml = r.kind === 'ml', spread = r.kind === 'spread';
      const play = ml || spread ? r.play : `${r.move > 0 ? 'Over' : 'Under'} ${r.current}`;
      const fmt = (x) => (ml ? `${x}% to win` : spread ? `home ${sign(-x)}` : Number(x).toFixed(1).replace(/\.0$/, ''));
      const unit = ml ? Math.round((r.expected - r.open) * 10) / 10 + ' pts' : `${Math.abs(r.move).toFixed(1)} pts`;
      const status = r.tier === 'PROVEN' || r.tier === 'DIAMOND' ? 'Provisional' : r.tier === 'LEAN' || r.tier === 'GOLD' ? 'Lean' : 'Unproven';
      const moved = r.current == null ? '' : r.current === r.open ? 'Not moved yet' : `Now ${fmt(r.current)}`;
      return `<li class="mv"><div class="mv-play"><b>${esc(play)}</b><span>${esc(r.sport)} · ${esc(r.away)} at ${esc(r.home)}</span></div><div class="mv-path"><span class="mono">${esc(fmt(r.open))}</span><i class="${up ? 'up' : 'dn'}" aria-hidden="true"></i><b class="mono">${esc(fmt(r.expected))}</b><small>${esc(unit.replace(/^-/, ''))} ${up ? 'up' : 'down'}${moved ? ' · ' + esc(moved) : ''}</small></div><div class="mv-best">${r.best ? `<b class="mono">${r.best.odds > 0 ? '+' : ''}${r.best.odds}</b><span>${esc(r.best.bookName)}</span>` : '<span>No price at this number</span>'}</div><div class="mv-end"><span class="st" title="${esc(r.note)}">${status}</span><time datetime="${esc(r.when)}"></time></div><a class="mv-go" href="/${r.sportKey}/" aria-label="Open the ${esc(r.sport)} board">›</a></li>`;
    }).join('');
    const boardRows = boards().map((b) => `<tr><th scope="row"><a href="/${b.sport}/">${b.name}</a></th><td>${b.up ? b.games : '—'}</td><td>${b.live || '—'}</td><td>${b.books || '—'}</td><td>${!b.up ? 'Offline' : b.reference ? 'Yes' : 'Not priced yet'}</td></tr>`).join('');
    const proofCards = Object.entries(PUBLISHED).map(([k, s]) => {
      const [name, row] = Object.entries(s.proven)[0];
      const proven = row.p < 0.05 && row.clv_ev_pct > 0 && !/UNPROVEN/.test(name), caveat = /LEAN|provisional|timing caveat/i.test(name) || k === 'nfl';
      const seasons = Object.entries(row.by_season || {}).map(([y, v]) => `${esc(y)} ${pct(v)}`).join(' · ');
      return `<article class="pf"><header><span class="tagk">${SPORT_NAME[k]}</span><span class="st ${proven ? 'ok' : ''}">${proven ? 'Beat the close' : 'Provisional'}</span>${proven && caveat ? '<span class="st">Timing caveat</span>' : ''}</header><h3>${esc(name.replace(/\s*\([^)]*\)\s*$/, ''))}</h3><dl><div><dt>Holdout bets</dt><dd>${row.bets}</dd></div><div><dt>Value vs close</dt><dd class="${row.clv_ev_pct > 0 ? 'g' : ''}">${pct(row.clv_ev_pct)}</dd></div><div><dt>p-value</dt><dd>${row.p < 0.001 ? '&lt;0.001' : row.p.toFixed(3)}</dd></div><div><dt>Beat the close</dt><dd>${Math.round(row.beat_close * 100)}%</dd></div></dl>${seasons ? `<p>By season: ${seasons}</p>` : ''}</article>`;
    }).join('');
    const adminLink = owner && ownerPath ? `<a class="xadm" href="/owner-${ownerPath}" aria-label="Admin Center">Admin</a>` : '';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Edges · THE.BOARD</title><meta name="description" content="Every price across THE.BOARD that beats the sharpest books right now, and what each one is worth."><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#142030">
<script>${THEME_JS}</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400..800&family=Geist+Mono:wght@500;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${css}"></head><body>
<a class="skip" href="#list">Skip to prices</a>
<div id="xsport"><a class="brand" href="/" aria-label="THE.BOARD home"><svg class="xm" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#0B1422"/><path d="M21 21 L33 32 L21 43" fill="none" stroke="#FF453A" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="34" y="38.5" width="15" height="5" rx="2.5" fill="#fff"/></svg><span class="wm">THE<b>.</b>BOARD</span></a><nav class="xseg" aria-label="Sport"><a href="/nfl/">NFL</a><a href="/ncaaf/">NCAAF</a><a href="/mlb/">MLB</a><a href="/nhl/">NHL</a></nav><nav class="xpages" aria-label="Pages"><a href="/board">Odds</a><a href="/edges" aria-current="page">Edges</a><a href="/mybooks">My Books</a><a href="/props">Props</a>${adminLink}</nav><button id="themeBtn" class="xtheme" type="button">Theme</button></div>
<main class="ed">
<header class="bar"><h1>Edges</h1><p class="live" id="live"><i></i><span id="conn">Connecting</span></p>
<dl class="nums"><div><dt>Bets</dt><dd id="n-bets">—</dd></div><div><dt>Best value</dt><dd id="n-best" class="g">—</dd></div><div><dt>Last checked</dt><dd id="n-age">—</dd></div></dl></header>
<div class="tabs" role="tablist" aria-label="Edges"><button role="tab" id="t-prices" data-tab="prices" aria-controls="p-prices" aria-selected="true">Prices</button><button role="tab" id="t-moves" data-tab="moves" aria-controls="p-moves" aria-selected="false" tabindex="-1">Line moves <i>${reads.length}</i></button><button role="tab" id="t-evidence" data-tab="evidence" aria-controls="p-evidence" aria-selected="false" tabindex="-1">Evidence</button></div>

<section id="p-prices" role="tabpanel" aria-labelledby="t-prices">
<div class="tools"><div class="search"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="M13.2 13.2 17 17"/></svg><input id="q" type="search" placeholder="Try nfl tonight $2" aria-label="Search teams, books, sports, days or a minimum value" autocomplete="off" spellcheck="false" enterkeyhint="search"><kbd>/</kbd></div>
<div class="seg" id="f-sport" role="group" aria-label="Sport"></div><div class="seg" id="f-market" role="group" aria-label="Bet type"></div>
<div class="pop" id="books"><button type="button" class="ctl" id="books-btn" aria-expanded="false" aria-controls="books-menu">Books</button><div class="menu" id="books-menu" hidden></div></div></div>
<div class="line2"><div class="quick" id="quick" role="group" aria-label="Quick filters"></div><label class="ctl sel"><span>Sort</span><select id="sort"><option value="value">Best value</option><option value="safe">Highest worst case</option><option value="soon">Starts soonest</option><option value="fresh">Just checked</option></select></label></div>
<div class="status" id="status" aria-live="polite"></div>
<div class="split"><div class="col"><div class="hd" aria-hidden="true"><span>Value per $100</span><span>Bet</span><span>Book</span><span>Price</span><span>Starts</span></div><ul class="list" id="list"></ul><div id="gone"></div>
<p class="keys"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>S</kbd> save <kbd>H</kbd> hide <kbd>O</kbd> open the book <kbd>/</kbd> search</p></div>
<aside class="panel" id="panel" aria-label="Bet details"></aside></div></section>

<section id="p-moves" role="tabpanel" aria-labelledby="t-moves" hidden><p class="intro">Where my models expect a number to go before the game starts. Information, not picks.${held ? ` ${held} unproven NCAAF read${held === 1 ? ' is' : 's are'} held back.` : ''}</p>${reads.length ? `<ul class="mvs">${readRows}</ul>` : '<div class="empty"><b>No moves expected right now.</b><p>They appear when a model expects a number to move far enough to matter.</p></div>'}</section>

<section id="p-evidence" role="tabpanel" aria-labelledby="t-evidence" hidden>
<div class="how"><h2>How a price gets on this page</h2><ol><li><b>Start with the sharp price.</b> Pinnacle takes the biggest bets in the world, so its price is the best guess of the real chance. If Pinnacle has none, Circa is used.</li><li><b>Take out its fee.</b> What is left is the fair price.</li><li><b>Compare every book at the same number.</b> A price at −3 is never judged against −3.5.</li><li><b>Check it twice.</b> When Pinnacle and Circa both price the number, the bet has to beat both, whichever way the fee is removed.</li></ol><p>The dollar figure is what the bet earns on average per $100 over many bets like it. One bet can still lose. Prices move, so the number at the book is the one that counts.</p></div>
<h2>Research behind the models</h2><div class="pfs">${proofCards}</div><p class="intro">These are holdout results from the research write-up: seasons the rules never trained on. The versions running here are refits, scored live from now on.</p>
<h2>What is being watched</h2><div class="tw"><table><thead><tr><th scope="col">Sport</th><th scope="col">Games</th><th scope="col">Live</th><th scope="col">Books</th><th scope="col">Sharp price</th></tr></thead><tbody>${boardRows}</tbody></table></div></section>
</main><div class="scrim" id="scrim" hidden></div><div class="toast" id="toast" role="status" hidden></div>
<script type="application/json" id="seed">${seed}</script>
<script src="${js}"></script>
</body></html>`;
  }
  async function handle(req, res, ctx) {
    const p = ctx.url.pathname;
    if (p === '/edges' || p === '/edges/') return html(req, res, 200, await render({ owner: ctx.owner }), { 'Cache-Control': 'no-store' }), true;
    const f = p.match(/^\/edges\/(edges\.(?:js|css))$/); if (f) return serveFile(req, res, path.join(dir, f[1]), { maxAge: 3600 });
    if (p === '/api/edges/market') { const m = market(ctx.url.searchParams); return json(req, res, m ? 200 : 404, m || { error: 'Not priced' }), true; }
    return false;
  }
  return { handle, render };
}

// Runs before the first paint so the page never flashes the wrong colours. Same keys as the boards.
const THEME_JS = '(function(){var K=["tb.theme","ps.theme","hl.theme","bbl.theme"];function rd(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}function get(){for(var i=0;i<K.length;i++){var v=rd(K[i]);if(v==="auto"||v==="dark"||v==="light")return v}return"auto"}function apply(t){if(t==="auto")delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=t}function set(t){try{K.forEach(function(k){localStorage.setItem(k,JSON.stringify(t))})}catch(e){}apply(t)}window.tbTheme={get:get,set:set,apply:apply};apply(get())})();';
