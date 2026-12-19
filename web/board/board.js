// Odds board client: one SSE stream per sport (/api/board/:sport/stream), rendered as a grid of book prices.
(() => {
  const SPORTS = [['nfl', 'NFL'], ['ncaaf', 'NCAAF'], ['nhl', 'NHL'], ['mlb', 'MLB']];
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const am = (x) => (x == null ? '' : x > 0 ? `+${x}` : `${x}`);
  const ln = (x) => (x == null ? '' : x > 0 ? `+${x}` : x === 0 ? 'PK' : `${x}`);
  const SRC = { an: 'Action Network', '4codds': '4codds bridge' };
  const ago = (ms) => (ms == null ? 'n/a' : ms < 1000 ? 'now' : ms < 60e3 ? `${Math.round(ms / 1000)}s` : ms < 3600e3 ? `${Math.round(ms / 60e3)}m` : `${Math.round(ms / 3600e3)}h`);
  const st = { sport: 'nfl', market: localStorage.getItem('board.m') || 's', sort: localStorage.getItem('board.s') || 'time', q: '', data: null, es: null, gotAt: 0 };

  function readHash() { const h = location.hash.slice(1); if (SPORTS.some(([k]) => k === h)) st.sport = h; }
  function tabs() {
    $('#sports').innerHTML = SPORTS.map(([k, l]) => `<a href="#${k}" class="${k === st.sport ? 'on' : ''}" ${k === st.sport ? 'aria-current="page"' : ''}>${l}${k === st.sport && st.data ? ` <span class="n">${st.data.games.length}</span>` : ''}</a>`).join('');
    for (const b of document.querySelectorAll('#markets button')) b.classList.toggle('on', b.dataset.m === st.market), b.setAttribute('aria-selected', b.dataset.m === st.market);
    for (const b of document.querySelectorAll('#sort button')) b.classList.toggle('on', b.dataset.s === st.sort);
    $('#classic').href = `/${st.sport}/`;
  }
  function connect() {
    st.es?.close(); st.data = null; render(); tabs();
    const es = st.es = new EventSource(`/api/board/${st.sport}/stream`);
    es.addEventListener('board', (e) => { if (es !== st.es) return; st.data = JSON.parse(e.data); st.gotAt = Date.now(); tabs(); render(); });
    es.onerror = () => { if (es === st.es) $('#status').textContent = 'Reconnecting…'; };
  }
  function feeds() {
    const src = (st.data?.sources || []).filter((s) => s.state !== 'off');
    $('#feeds').innerHTML = src.map((s) => `<span class="feed" title="${esc(s.error || s.note || `${s.name}: ${s.state}${s.delaySec ? `, delayed ${s.delaySec}s by the provider` : ''}`)}"><i class="dot ${esc(s.state)}"></i><b>${esc(s.name.replace(' REST', ''))}</b>${s.state === 'error' || s.state === 'paused' ? s.state : s.dataAgeMs != null ? ago(s.dataAgeMs) : s.state}</span>`).join('');
  }
  const cellSides = (m) => (st.market === 't' ? ['over', 'under'] : ['away', 'home']);   // away on top, like the matchup
  function quoteCell(m, q, side, isBest) {
    if (!q) return `<div class="q none">–</div>`;
    const off = st.market !== 'ml' && m.line != null && q.line !== (side === 'away' ? -m.line : m.line);
    const lab = st.market === 't' ? `${side === 'over' ? 'o' : 'u'}${q.line}` : st.market === 's' ? ln(q.line) : '';
    const fresh = (q.fresh || 'unverified').toLowerCase();
    const tip = `${q.suspect ? 'Suspect: far off fair, likely stale or suspended · ' : ''}${SRC[q.src] || q.src || 'feed'} · ${fresh}${q.age != null ? ` · ${ago(q.age)} old` : ''}${q.ev != null ? ` · ${q.ev > 0 ? '+' : ''}${q.ev}% vs fair` : ''}${off ? ' · different number' : ''}`;
    return `<div class="q${isBest ? ' best' : ''}${q.ev > 0 && !q.suspect ? ' pos' : ''}${q.suspect ? ' sus' : ''}${off ? ' off' : ''}" title="${esc(tip)}">${lab ? `<span class="ln">${esc(lab)}</span>` : ''}<span class="od">${am(q.odds)}</span>${q.suspect ? '<span class="ev sus">?</span>' : q.ev > 0 ? `<span class="ev">+${q.ev}%</span>` : ''}<i class="dot ${fresh}"></i></div>`;
  }
  function render() {
    const d = st.data; const grid = $('#grid'); feeds();
    if (!d) { grid.innerHTML = ''; $('#status').textContent = 'Loading prices…'; return; }
    const q = st.q.trim().toLowerCase();
    let games = d.games.filter((g) => !q || `${g.home} ${g.away} ${g.homeAbbr || ''} ${g.awayAbbr || ''}`.toLowerCase().includes(q));
    const mk = (g) => g.markets[st.market];
    const topEv = (g) => { const m = mk(g); return m ? Math.max(-99, ...Object.values(m.best).map((b) => b.ev ?? -99)) : -99; };
    if (st.sort === 'edge') games = [...games].sort((a, b) => topEv(b) - topEv(a));
    const books = d.books.filter((bk) => games.some((g) => mk(g)?.quotes[bk]));
    if (!games.length) { grid.innerHTML = `<tbody><tr><td class="empty">${d.games.length ? 'No games match the filter.' : `No ${esc(d.label)} games with prices right now.`}</td></tr></tbody>`; $('#status').textContent = ''; return; }
    const sides = cellSides();
    const head = `<thead><tr><th class="game">Matchup</th><th class="fair">Fair<span class="sub">no-vig</span></th><th class="bestc">Best<span class="sub">price · book</span></th>${books.map((bk) => `<th><span class="bk">${d.colors?.[bk] ? `<i class="sw" style="background:${esc(d.colors[bk])}"></i>` : ''}${esc(d.names[bk] || bk)}</span></th>`).join('')}</tr></thead>`;
    const fmtWhen = (g) => g.state === 'in' ? '<span class="live">LIVE</span>' : esc(new Date(g.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }));
    const body = games.map((g) => {
      const m = mk(g);
      const names = [[g.away, g.awayAbbr], [g.home, g.homeAbbr]];
      const gameCell = `<td class="game"><div class="g"><div class="when">${fmtWhen(g)}${m?.hold != null ? `<span title="Median book margin at this number">hold ${m.hold}%</span>` : ''}</div>${names.map(([n, a]) => `<span class="t" title="${esc(n)}">${esc(n)}</span><span class="ab">${esc(a || '')}</span>`).join('')}</div></td>`;
      if (!m) return `<tr>${gameCell}<td class="fair"><div class="c"><div class="q none">–</div><div class="q none">–</div></div></td><td class="bestc"><div class="c"><div class="q none">–</div><div class="q none">–</div></div></td>${books.map(() => '<td><div class="c"><div class="q none">–</div><div class="q none">–</div></div></td>').join('')}</tr>`;
      const fairLab = (s) => st.market === 't' ? `${s === 'over' ? 'o' : 'u'}${m.line}` : st.market === 's' ? ln(s === 'away' ? -m.line : m.line) : '';
      const fair = `<td class="fair" title="${esc(m.fairFrom ? `Fair from ${m.fairFrom === 'pin' ? 'Pinnacle' : m.fairFrom === 'circa' ? 'Circa' : m.fairFrom}` : 'Not enough two-way prices for a fair line')}"><div class="c">${sides.map((s) => m.fair ? `<div class="q fairq">${fairLab(s) ? `<span class="ln">${esc(fairLab(s))}</span>` : ''}<span class="od">${am(m.fair[s])}</span></div>` : '<div class="q none">–</div>').join('')}</div></td>`;
      const best = `<td class="bestc" title="${m.bestHold != null ? `Best prices together: ${m.bestHold}% hold` : ''}"><div class="c">${sides.map((s) => { const b = m.best[s]; return b ? `<div class="q bestq${b.ev > 0 ? ' pos' : ''}"><span><span class="od" style="color:var(--best);font-weight:700">${am(b.odds)}</span>${b.ev != null ? ` <span class="ev" style="color:${b.ev > 0 ? 'var(--good)' : 'var(--muted)'}">${b.ev > 0 ? '+' : ''}${b.ev}%</span>` : ''}</span><small>${esc(d.names[b.book] || b.book)}</small></div>` : '<div class="q none">–</div>'; }).join('')}</div></td>`;
      const cells = books.map((bk) => { const Q = m.quotes[bk] || {}; return `<td><div class="c">${sides.map((s) => quoteCell(m, Q[s], s, m.best[s]?.book === bk || (m.best[s] && Q[s] && Q[s].odds === m.best[s].odds && Q[s].line === m.best[s].line))).join('')}</div></td>`; }).join('');
      return `<tr>${gameCell}${fair}${best}${cells}</tr>`;
    }).join('');
    grid.innerHTML = head + `<tbody>${body}</tbody>`;
    $('#status').textContent = `${games.length} games · ${books.length} books · updated ${new Date(d.at).toLocaleTimeString()}`;
  }
  $('#markets').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.market = b.dataset.m; localStorage.setItem('board.m', st.market); tabs(); render(); });
  $('#sort').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.sort = b.dataset.s; localStorage.setItem('board.s', st.sort); tabs(); render(); });
  $('#q').addEventListener('input', (e) => { st.q = e.target.value; render(); });
  addEventListener('hashchange', () => { const before = st.sport; readHash(); if (st.sport !== before) connect(); });
  setInterval(() => { if (st.data && Date.now() - st.gotAt > 40e3) $('#status').textContent = `No update for ${ago(Date.now() - st.gotAt)}; reconnecting…`; }, 5000);
  readHash(); tabs(); connect();
})();
