// Odds board client: one SSE stream per sport (/api/board/:sport/stream), rendered as a table on wide screens and as
// cards on phones. Best price, edge and arbitrage are recomputed here over the books the viewer picked, so "best"
// means best among the books they can actually bet at. The fair line always comes from the server (Pinnacle no-vig).
(() => {
  const SPORTS = [['nfl', 'NFL'], ['ncaaf', 'NCAAF'], ['nhl', 'NHL'], ['mlb', 'MLB']];
  const PRESETS = [
    ['all', 'All books', null],
    ['us', 'US apps', ['dk', 'fd', 'mgm', 'czr', 'bet365', 'fanatics', 'espnbet', 'betrivers', 'hardrock', 'ballybet', 'betparx', 'thescore', 'betr', 'unibet', 'fliff']],
    ['nv', 'Nevada', ['circa', 'stn', 'boom', 'wynn', 'sp', 'wg', 'czr', 'mgm', 'hardrock']],
    ['ex', 'Exchanges', ['novig', 'prophetx', 'kalshi', 'polymarket', '4c']],
    ['off', 'Offshore', ['pin', 'bovada', 'betonline', 'mybookie', 'betus', 'lowvig', 'bookmaker']],
  ];
  const SRC = { an: 'Action Network', '4codds': '4codds bridge' };
  const MKT = { s: 'spread', t: 'total', ml: 'moneyline' };
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const am = (x) => (x == null ? '' : x > 0 ? `+${x}` : `${x}`);
  const ln = (x) => (x == null ? '' : x > 0 ? `+${x}` : x === 0 ? 'PK' : `${x}`);
  const dec = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
  const r2 = (x) => Math.round(x * 100) / 100;
  const ago = (ms) => (ms == null ? 'n/a' : ms < 1000 ? 'now' : ms < 60e3 ? `${Math.round(ms / 1000)}s` : ms < 3600e3 ? `${Math.round(ms / 60e3)}m` : `${Math.round(ms / 3600e3)}h`);
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const st = { sport: 'nfl', market: load('board.m', 's'), sort: load('board.s', 'time'), books: load('board.books', null), arbOnly: false, q: '', data: null, es: null, gotAt: 0 };
  const phone = matchMedia('(max-width: 760px)');

  /* ---------- book filter ---------- */
  const allowed = (bk) => !st.books || st.books.includes(bk);
  const presetOf = () => (!st.books ? 'all' : PRESETS.find(([, , keys]) => keys && keys.length === st.books.length && keys.every((k) => st.books.includes(k)))?.[0] || 'custom');
  function setBooks(list) { st.books = list; localStorage.setItem('board.books', JSON.stringify(list)); pickUI(); render(); }
  function pickUI() {
    const p = presetOf(); const avail = st.data?.books || [];
    $('#picklabel').textContent = p === 'custom' ? `${st.books.length} picked` : PRESETS.find(([k]) => k === p)[1];
    $('#presets').innerHTML = PRESETS.map(([k, l]) => `<button data-p="${k}" class="${k === p ? 'on' : ''}">${l}</button>`).join('');
    $('#booklist').innerHTML = avail.map((bk) => `<label><input type="checkbox" value="${esc(bk)}" ${allowed(bk) ? 'checked' : ''}>${st.data.colors?.[bk] ? `<i class="sw" style="background:${esc(st.data.colors[bk])}"></i>` : ''}${esc(st.data.names[bk] || bk)}</label>`).join('');
  }
  $('#pickbtn').addEventListener('click', (e) => { e.stopPropagation(); const pn = $('#pickpanel'); pn.hidden = !pn.hidden; $('#pickbtn').setAttribute('aria-expanded', !pn.hidden); });
  document.addEventListener('click', (e) => { if (!$('#pick').contains(e.target)) { $('#pickpanel').hidden = true; $('#pickbtn').setAttribute('aria-expanded', 'false'); } });
  $('#presets').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; setBooks(PRESETS.find(([k]) => k === b.dataset.p)[2]); });
  $('#booklist').addEventListener('change', () => { const on = [...document.querySelectorAll('#booklist input:checked')].map((i) => i.value); setBooks(on.length === (st.data?.books || []).length ? null : on); });

  /* ---------- per-viewer best price and arbitrage ---------- */
  const atNumber = (m, q, sd) => m.line == null || q.line === (sd === 'away' ? -m.line : m.line);
  function view(m) {
    if (!m) return null;
    const best = {};
    for (const [bk, Q] of Object.entries(m.quotes)) {
      if (!allowed(bk)) continue;
      for (const sd of m.sides) { const q = Q[sd]; if (!q || q.suspect || !atNumber(m, q, sd)) continue; if (!best[sd] || dec(q.odds) > dec(best[sd].odds)) best[sd] = { book: bk, ...q }; }
    }
    let arb = null;
    if (m.sides.every((s) => best[s])) {
      const inv = m.sides.map((s) => 1 / dec(best[s].odds)), tot = inv[0] + inv[1];
      if (tot < 1) arb = { pct: r2((1 / tot - 1) * 100), stakes: Object.fromEntries(m.sides.map((s, i) => [s, r2((inv[i] / tot) * 100)])), confirmed: m.sides.every((s) => best[s].fresh === 'FRESH') };
    }
    return { ...m, best, arb };
  }
  const sidesShown = () => (st.market === 't' ? ['over', 'under'] : ['away', 'home']);   // away on top, like the matchup
  const sideName = (g, s) => (s === 'home' ? g.home : s === 'away' ? g.away : s === 'over' ? 'Over' : 'Under');
  const sideLine = (m, s) => (st.market === 't' ? `${s === 'over' ? 'o' : 'u'}${m.line}` : st.market === 's' ? ln(s === 'away' ? -m.line : m.line) : '');
  function arbTip(g, v) {
    const a = v.arb; if (!a) return '';
    return `${a.confirmed ? 'Arbitrage' : 'Possible arbitrage (a price is not confirmed current)'}: +${a.pct}% guaranteed. ` + v.sides.map((s) => `Stake ${a.stakes[s]}% on ${sideName(g, s)} ${sideLine(v, s) || 'ML'} ${am(v.best[s].odds)} at ${st.data.names[v.best[s].book] || v.best[s].book}`).join('; ');
  }
  const arbBadge = (g, v) => (v?.arb ? `<span class="chip arb${v.arb.confirmed ? '' : ' unconf'}" title="${esc(arbTip(g, v))}">ARB +${v.arb.pct}%</span>` : '');

  /* ---------- line movement ---------- */
  function move(m, s) {
    const mv = m.move, o = m.open; if (!mv || !o) return { html: '<span class="mv none">–</span>', tip: 'Not enough history yet' };
    const i = m.sides.indexOf(s), pts = i === 0 ? mv.prob : -mv.prob;
    const openLab = st.market === 'ml' ? am(o.fair[s]) : `${st.market === 't' ? (s === 'over' ? 'o' : 'u') + o.line : ln(s === 'away' ? -o.line : o.line)}`;
    const dir = Math.abs(pts) < 0.3 && !mv.line ? 'flat' : pts > 0 ? 'up' : 'down';
    const tip = `Opened ${new Date(o.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })} at ${openLab}${st.market !== 'ml' ? ` ${am(o.fair[s])}` : ''} (fair). Fair chance ${pts >= 0 ? 'up' : 'down'} ${Math.abs(pts)} pts since.`;
    return { html: `<span class="mv ${dir}">${dir === 'flat' ? '•' : dir === 'up' ? '▲' : '▼'} ${Math.abs(pts).toFixed(1)}</span><small>from ${esc(openLab)}</small>`, tip };
  }

  /* ---------- data ---------- */
  function readHash() { const h = location.hash.slice(1); if (SPORTS.some(([k]) => k === h)) st.sport = h; }
  function tabs() {
    $('#sports').innerHTML = SPORTS.map(([k, l]) => `<a href="#${k}" class="${k === st.sport ? 'on' : ''}" ${k === st.sport ? 'aria-current="page"' : ''}>${l}${k === st.sport && st.data ? ` <span class="n">${st.data.games.length}</span>` : ''}</a>`).join('');
    for (const b of document.querySelectorAll('#markets button')) b.classList.toggle('on', b.dataset.m === st.market), b.setAttribute('aria-selected', b.dataset.m === st.market);
    for (const b of document.querySelectorAll('#sort button')) b.classList.toggle('on', b.dataset.s === st.sort);
    $('#arbonly').classList.toggle('on', st.arbOnly); $('#arbonly').setAttribute('aria-pressed', st.arbOnly);
    $('#classic').href = `/${st.sport}/`;
  }
  function connect() {
    st.es?.close(); st.data = null; render(); tabs();
    const es = st.es = new EventSource(`/api/board/${st.sport}/stream`);
    es.addEventListener('board', (e) => { if (es !== st.es) return; const first = !st.data; st.data = JSON.parse(e.data); st.gotAt = Date.now(); tabs(); if (first || $('#pickpanel').hidden) pickUI(); render(); });
    es.onerror = () => { if (es === st.es) $('#status').textContent = 'Reconnecting…'; };
  }
  function feeds() {
    const src = (st.data?.sources || []).filter((s) => s.state !== 'off');
    $('#feeds').innerHTML = src.map((s) => `<span class="feed" title="${esc(s.error || s.note || `${s.name}: ${s.state}${s.delaySec ? `, delayed ${s.delaySec}s by the provider` : ''}`)}"><i class="dot ${esc(s.state)}"></i><b>${esc(s.name.replace(' REST', ''))}</b>${s.state === 'error' || s.state === 'paused' ? s.state : s.dataAgeMs != null ? ago(s.dataAgeMs) : s.state}</span>`).join('');
  }

  /* ---------- render ---------- */
  function quoteCell(m, q, side, isBest) {
    if (!q) return `<div class="q none">–</div>`;
    const off = !atNumber(m, q, side);
    const lab = st.market === 't' ? `${side === 'over' ? 'o' : 'u'}${q.line}` : st.market === 's' ? ln(q.line) : '';
    const fresh = (q.fresh || 'unverified').toLowerCase();
    const tip = `${q.suspect ? 'Suspect: far off fair, likely stale or suspended · ' : ''}${SRC[q.src] || q.src || 'feed'} · ${fresh}${q.age != null ? ` · ${ago(q.age)} old` : ''}${q.ev != null ? ` · ${q.ev > 0 ? '+' : ''}${q.ev}% vs fair` : ''}${off ? ' · different number' : ''}`;
    return `<div class="q${isBest ? ' best' : ''}${q.ev > 0 && !q.suspect ? ' pos' : ''}${q.suspect ? ' sus' : ''}${off ? ' off' : ''}" title="${esc(tip)}">${lab ? `<span class="ln">${esc(lab)}</span>` : ''}<span class="od">${am(q.odds)}</span>${q.suspect ? '<span class="ev sus">?</span>' : q.ev > 0 ? `<span class="ev">+${q.ev}%</span>` : ''}<i class="dot ${fresh}"></i></div>`;
  }
  const when = (g) => (g.state === 'in' ? '<span class="live">LIVE</span>' : esc(new Date(g.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })));
  const bestHtml = (v, s) => { const b = v.best[s]; return b ? `<span class="od bestod">${am(b.odds)}</span>${b.ev != null ? ` <span class="ev ${b.ev > 0 ? '' : 'neg'}">${b.ev > 0 ? '+' : ''}${b.ev}%</span>` : ''}<small>${esc(st.data.names[b.book] || b.book)}</small>` : '–'; };

  function render() {
    const d = st.data; feeds();
    if (!d) { $('#grid').innerHTML = ''; $('#cards').innerHTML = ''; $('#banner').hidden = true; $('#status').textContent = 'Loading prices…'; return; }
    const q = st.q.trim().toLowerCase();
    const rows = d.games.filter((g) => !q || `${g.home} ${g.away} ${g.homeAbbr || ''} ${g.awayAbbr || ''}`.toLowerCase().includes(q)).map((g) => ({ g, v: view(g.markets[st.market]), all: Object.fromEntries(Object.entries(g.markets).map(([k, m]) => [k, view(m)])) }));
    // Arbitrage across every market, for the banner and the toggle count.
    const arbs = rows.flatMap(({ g, all }) => Object.entries(all).filter(([, v]) => v?.arb).map(([k, v]) => ({ g, k, v })));
    $('#arbn').textContent = arbs.filter((a) => a.k === st.market).length || '';
    const elsewhere = arbs.filter((a) => a.k !== st.market).length;
    $('#banner').hidden = !arbs.length;
    if (arbs.length) { const best = arbs.sort((a, b) => b.v.arb.pct - a.v.arb.pct)[0]; $('#banner').innerHTML = `<b>${arbs.length} arbitrage spot${arbs.length > 1 ? 's' : ''}</b> among your books${elsewhere ? ` (${elsewhere} in other markets)` : ''}. Best: ${esc(best.g.away)} at ${esc(best.g.home)} ${MKT[best.k]}, +${best.v.arb.pct}%${best.v.arb.confirmed ? '' : ' (a price is unconfirmed)'}. <u>${st.arbOnly ? 'Show all games' : 'Show only arbs'}</u>`; }
    let list = st.arbOnly ? rows.filter((r) => r.v?.arb) : rows;
    const topEv = (r) => (r.v ? Math.max(-99, ...Object.values(r.v.best).map((b) => b.ev ?? -99), r.v.arb ? 100 + r.v.arb.pct : -99) : -99);
    if (st.sort === 'edge') list = [...list].sort((a, b) => topEv(b) - topEv(a));
    const books = d.books.filter((bk) => allowed(bk) && list.some((r) => r.v?.quotes[bk]));
    const empty = !list.length ? (d.games.length ? (st.arbOnly ? 'No arbitrage among your books in this market right now.' : 'No games match the filter.') : `No ${esc(d.label)} games with prices right now.`) : '';
    $('#status').textContent = empty ? '' : `${list.length} games · ${books.length} books · updated ${new Date(d.at).toLocaleTimeString()}`;
    if (phone.matches) { $('#grid').innerHTML = ''; $('#cards').innerHTML = empty ? `<p class="empty">${empty}</p>` : list.map((r) => card(r, books)).join(''); return; }
    $('#cards').innerHTML = '';
    if (empty) { $('#grid').innerHTML = `<tbody><tr><td class="empty">${empty}</td></tr></tbody>`; return; }
    const sides = sidesShown();
    const head = `<thead><tr><th class="game">Matchup</th><th class="fair">Fair<span class="sub">no-vig</span></th><th class="bestc">Best<span class="sub">your books</span></th><th class="movec">Move<span class="sub">since open</span></th>${books.map((bk) => `<th><span class="bk">${d.colors?.[bk] ? `<i class="sw" style="background:${esc(d.colors[bk])}"></i>` : ''}${esc(d.names[bk] || bk)}</span></th>`).join('')}</tr></thead>`;
    const blank = '<div class="c"><div class="q none">–</div><div class="q none">–</div></div>';
    const body = list.map(({ g, v }) => {
      const names = [[g.away, g.awayAbbr], [g.home, g.homeAbbr]];
      const gameCell = `<td class="game"><div class="g"><div class="when">${when(g)}${v?.hold != null ? `<span title="Median book margin at this number">hold ${v.hold}%</span>` : ''}${arbBadge(g, v)}</div>${names.map(([n, a]) => `<span class="t" title="${esc(n)}">${esc(n)}</span><span class="ab">${esc(a || '')}</span>`).join('')}</div></td>`;
      if (!v) return `<tr>${gameCell}<td class="fair">${blank}</td><td class="bestc">${blank}</td><td class="movec">${blank}</td>${books.map(() => `<td>${blank}</td>`).join('')}</tr>`;
      const fair = `<td class="fair" title="${esc(v.fairFrom ? `Fair from ${v.fairFrom === 'pin' ? 'Pinnacle' : v.fairFrom === 'circa' ? 'Circa' : v.fairFrom}` : 'Not enough two-way prices for a fair line')}"><div class="c">${sides.map((s) => v.fair ? `<div class="q fairq">${sideLine(v, s) ? `<span class="ln">${esc(sideLine(v, s))}</span>` : ''}<span class="od">${am(v.fair[s])}</span></div>` : '<div class="q none">–</div>').join('')}</div></td>`;
      const best = `<td class="bestc${v.arb ? ' arbcell' : ''}" title="${esc(v.arb ? arbTip(g, v) : '')}"><div class="c">${sides.map((s) => `<div class="q bestq${v.best[s]?.ev > 0 ? ' pos' : ''}"><span>${bestHtml(v, s)}</span></div>`).join('')}</div></td>`;
      const mv = `<td class="movec"><div class="c">${sides.map((s) => { const x = move(v, s); return `<div class="q mvq" title="${esc(x.tip)}">${x.html}</div>`; }).join('')}</div></td>`;
      const cells = books.map((bk) => { const Q = v.quotes[bk] || {}; return `<td><div class="c">${sides.map((s) => quoteCell(v, Q[s], s, v.best[s] && Q[s] && Q[s].odds === v.best[s].odds && atNumber(v, Q[s], s))).join('')}</div></td>`; }).join('');
      return `<tr class="${v.arb ? 'arbrow' : ''}">${gameCell}${fair}${best}${mv}${cells}</tr>`;
    }).join('');
    $('#grid').innerHTML = head + `<tbody>${body}</tbody>`;
  }

  // Phone: one card per game. Each side gets its fair price, your best price and the move; then your books, best first.
  function card({ g, v }, books) {
    const sides = sidesShown();
    const head = `<header><span class="when">${when(g)}</span>${v?.hold != null ? `<span class="muted">hold ${v.hold}%</span>` : ''}${arbBadge(g, v)}</header>`;
    if (!v) return `<article class="card">${head}<p class="muted">${esc(g.away)} at ${esc(g.home)}: no ${MKT[st.market]} yet.</p></article>`;
    const line = (s) => { const x = move(v, s); return `<div class="crow"><div class="team"><b>${esc(st.market === 't' ? sideName(g, s) : sideName(g, s))}</b>${st.market === 't' && s === 'over' ? `<small>${esc(g.away)} at ${esc(g.home)}</small>` : ''}</div><div class="cfair">${v.fair ? `${sideLine(v, s) ? `<span class="ln">${esc(sideLine(v, s))}</span> ` : ''}${am(v.fair[s])}` : '–'}<small>fair</small></div><div class="cbest">${bestHtml(v, s)}</div><div class="cmv" title="${esc(x.tip)}">${x.html}</div></div>`; };
    const ranked = books.filter((bk) => v.quotes[bk]).sort((a, b) => { const qa = v.quotes[a][sides[0]], qb = v.quotes[b][sides[0]]; return (qb && atNumber(v, qb, sides[0]) ? dec(qb.odds) : 0) - (qa && atNumber(v, qa, sides[0]) ? dec(qa.odds) : 0); });
    const chips = ranked.map((bk) => `<div class="bchip"><span class="bn">${st.data.colors?.[bk] ? `<i class="sw" style="background:${esc(st.data.colors[bk])}"></i>` : ''}${esc(st.data.names[bk] || bk)}</span>${sides.map((s) => quoteCell(v, v.quotes[bk][s], s, v.best[s] && v.quotes[bk][s] && v.quotes[bk][s].odds === v.best[s].odds && atNumber(v, v.quotes[bk][s], s))).join('')}</div>`).join('');
    return `<article class="card${v.arb ? ' arbcard' : ''}">${head}${sides.map(line).join('')}<div class="bchips">${chips}</div></article>`;
  }

  $('#markets').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.market = b.dataset.m; localStorage.setItem('board.m', JSON.stringify(st.market)); tabs(); render(); });
  $('#sort').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.sort = b.dataset.s; localStorage.setItem('board.s', JSON.stringify(st.sort)); tabs(); render(); });
  const toggleArbs = () => { st.arbOnly = !st.arbOnly; tabs(); render(); };
  $('#arbonly').addEventListener('click', toggleArbs);
  $('#banner').addEventListener('click', toggleArbs);
  $('#q').addEventListener('input', (e) => { st.q = e.target.value; render(); });
  phone.addEventListener('change', render);
  addEventListener('hashchange', () => { const before = st.sport; readHash(); if (st.sport !== before) connect(); });
  setInterval(() => { if (st.data && Date.now() - st.gotAt > 40e3) $('#status').textContent = `No update for ${ago(Date.now() - st.gotAt)}; reconnecting…`; }, 5000);
  readHash(); tabs(); connect();
})();
