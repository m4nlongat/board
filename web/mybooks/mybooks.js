// My Books: the ladder from /api/mybooks/:sport, filtered to the viewer's books. All the probability work is on the
// server (lib/margin.js); the browser only turns a number's win/push/lose chances and a book's price into EV and
// break-even odds, picks the best of the viewer's books per number, and ranks.
(() => {
  const NV_NAME = { circa: 'Circa', stn: 'STN', boom: 'Boomers', wynn: 'Wynn', sp: 'South Point', wg: 'Westgate', czr: 'Caesars', mgm: 'BetMGM', hardrock: 'Hard Rock' };   // for books with no prices yet, which the server cannot name
  const PRESETS = [
    ['nv', 'Nevada', ['circa', 'stn', 'boom', 'wynn', 'sp', 'wg', 'czr', 'mgm', 'hardrock']],
    ['us', 'US apps', ['dk', 'fd', 'mgm', 'czr', 'bet365', 'fanatics', 'espnbet', 'betrivers', 'hardrock', 'ballybet', 'betparx', 'thescore', 'betr', 'unibet', 'fliff']],
    ['all', 'All books', null],
  ];
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const am = (x) => (x == null ? '—' : x > 0 ? `+${x}` : `${x}`);
  const ln = (x) => (x === 0 ? 'PK' : x > 0 ? `+${x}` : `${x}`);
  const dec = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
  const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
  const evStr = (x) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`;
  const MINE = 'tb_myBooks', VIEW = 'tb_bookView';
  const st = { sport: load('my.sport', 'nfl'), basis: load('my.basis', 'market'), edge: Number(load('my.edge', 0)) || 0, all: !!load('my.all', false), data: null, mine: null };
  const NV = PRESETS[0][2];
  // Same list as the odds board and the classic boards: starring a book there shows up here. Unset means Nevada.
  const readMine = () => { const v = load(MINE, null); const on = load(VIEW, {})?.mineOnly; st.mine = Array.isArray(v) && v.length && on ? v.filter((k) => typeof k === 'string') : (Array.isArray(v) && v.length && v) || NV; };
  const mineSet = () => new Set(st.mine);
  readMine();

  // ---- math on the numbers the server sends (w, p, l = win, push, lose chances of one bet) ----
  const evOf = (c, odds) => (c.w * (dec(odds) - 1) - c.l) * 100;
  function breakEven(c, edge) {
    if (!(c.w > 0)) return null; const d = 1 + (edge / 100 + c.l) / c.w; if (!(d > 1)) return null;
    return d >= 2 - 1e-9 ? Math.round((d - 1) * 100) : -Math.round(100 / (d - 1));
  }
  const basisOf = (x) => x[st.basis];

  // ---- controls ----
  function seg(id, attr, val) { document.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle('on', b.dataset[attr] === val)); }
  function pickUI() {
    const mine = mineSet(); const match = PRESETS.find(([, , k]) => k && k.length === mine.size && k.every((x) => mine.has(x)));
    $('#picklabel').textContent = match ? match[1] : `${mine.size} picked`;
    $('#presets').innerHTML = PRESETS.map(([k, l, keys]) => `<button data-p="${k}" class="${(match && match[0] === k) || (!keys && mine.size === 0) ? 'on' : ''}">${l}</button>`).join('');
    const avail = st.data?.books || [], names = st.data?.names || {};
    $('#booklist').innerHTML = avail.map((b) => `<label><input type="checkbox" data-b="${esc(b)}" ${mine.has(b) ? 'checked' : ''}>${esc(names[b] || b)}</label>`).join('') || '<span class="muted">No books yet</span>';
  }
  function setMine(list) {
    if (list) { save(MINE, list); save(VIEW, { ...(load(VIEW, {}) || {}), mineOnly: true }); } else { save(VIEW, { ...(load(VIEW, {}) || {}), mineOnly: false }); }
    readMine(); if (!list) st.mine = st.data?.books || []; pickUI(); render();
  }
  $('#presets').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const p = PRESETS.find(([k]) => k === b.dataset.p); setMine(p[2]); });
  $('#booklist').addEventListener('change', (e) => { const cb = e.target.closest('input'); if (!cb) return; const s = mineSet(); cb.checked ? s.add(cb.dataset.b) : s.delete(cb.dataset.b); setMine([...s]); });
  $('#pickbtn').addEventListener('click', () => { const p = $('#pickpanel'); p.hidden = !p.hidden; $('#pickbtn').setAttribute('aria-expanded', String(!p.hidden)); });
  document.addEventListener('click', (e) => { if (!e.target.closest('#pick')) { $('#pickpanel').hidden = true; $('#pickbtn').setAttribute('aria-expanded', 'false'); } });
  $('#sports').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.sport = b.dataset.s; save('my.sport', st.sport); st.data = null; seg('sports', 's', st.sport); $('#games').innerHTML = '<p class="empty">Loading prices…</p>'; poll(); });
  $('#basis').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.basis = b.dataset.b; save('my.basis', st.basis); seg('basis', 'b', st.basis); render(); });
  $('#all').checked = st.all;
  $('#all').addEventListener('change', (e) => { st.all = e.target.checked; save('my.all', st.all); render(); });
  $('#edge').value = st.edge;
  $('#edge').addEventListener('input', (e) => { st.edge = Math.max(0, Math.min(20, Number(e.target.value) || 0)); save('my.edge', st.edge); render(); });
  addEventListener('storage', (e) => { if (e.key === MINE || e.key === VIEW) { readMine(); pickUI(); render(); } });

  // ---- one game ----
  const when = (iso) => { if (!iso) return ''; return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) + ' PT'; };
  const team = (g, t) => (t === 'home' ? g.home : g.away);
  const short = (g, t) => (t === 'home' ? g.homeAbbr : g.awayAbbr) || team(g, t).split(' ').pop();

  function ladderRows(g, mine, names) {
    // Every number a book posts is a row. A row's price is the best of the viewer's books at that number; the
    // break-even is shown on every row, including numbers nobody posts.
    const byKey = new Map();
    for (const q of g.quotes) { if (!mine.has(q.book) || !basisOf(q)) continue; const k = `${q.team}|${q.line}`; (byKey.get(k) || byKey.set(k, []).get(k)).push(q); }
    const rows = [];
    for (const cell of g.grid) {
      const c = basisOf(cell); if (!c) continue;
      const qs = (byKey.get(`${cell.team}|${cell.line}`) || []).map((q) => ({ q, ev: evOf(basisOf(q), q.odds) })).sort((a, b) => b.ev - a.ev || dec(b.q.odds) - dec(a.q.odds));
      rows.push({ team: cell.team, line: cell.line, c, be: breakEven(c, st.edge), quotes: qs, best: qs[0] || null });
    }
    // Window: the market's number ±1, plus every number one of my books posts ±0.5, so the edge of viability is visible.
    const own = (t) => (t === g.fav ? -g.spread : g.spread);
    const keep = rows.filter((r) => Math.abs(r.line - own(r.team)) <= 1 || rows.some((o) => o.team === r.team && o.best && Math.abs(o.line - r.line) <= 0.5));
    const ranked = keep.filter((r) => r.best && r.best.ev > st.edge && r.best.ev > 0).sort((a, b) => b.best.ev - a.best.ev);
    ranked.forEach((r, i) => { r.rank = i + 1; });
    const hidden = st.all ? 0 : keep.filter((r) => !r.best && r.line !== own(r.team)).length;
    return { rows: st.all ? keep : keep.filter((r) => r.best || r.line === own(r.team)), ranked, hidden, all: keep };
  }

  function rowHTML(g, r, names) {
    const mkt = r.line === (r.team === g.fav ? -g.spread : g.spread);
    const b = r.best;
    let cells;
    if (b) {
      const also = r.quotes.slice(1, 3).map((x) => `${esc(names[x.q.book] || x.q.book)} ${am(x.q.odds)} (${evStr(x.ev)})`).join(' · ');
      const aging = b.q.fresh && b.q.fresh !== 'FRESH';
      cells = `<td class="bk">${esc(names[b.q.book] || b.q.book)}${aging ? ' <span class="chip warn">aging</span>' : ''}${also ? `<span class="sub">also ${also}</span>` : ''}</td>
        <td class="n"><span data-px="mb|${esc(g.id)}|${r.team}|${esc(b.q.book)}|${r.line}" data-v="${r.line}|${b.q.odds}">${am(b.q.odds)}</span></td><td class="n ${b.ev > 0 ? 'pos' : 'neg'}">${evStr(b.ev)}</td>`;
    } else cells = '<td class="bk">no price at my books</td><td class="n">—</td><td class="n">—</td>';
    const be = r.be == null ? '—' : am(r.be);
    const rank = r.rank ? `<span class="${r.rank === 1 ? 'r1' : 'rk'}">${r.rank}</span>` : b ? 'Skip' : '';
    return `<tr class="${mkt ? 'mkt ' : ''}${b ? (r.rank ? 'take' : 'pass') : 'none'}"><td class="line">${ln(r.line)}${mkt ? '<small>MKT</small>' : ''}</td>${cells}<td class="n" title="At ${esc(String(st.edge))}% edge, the worst price still worth taking on this number">${be}</td><td class="rank">${rank}</td></tr>`;
  }

  function gameHTML(g, mine, names) {
    const hasBasis = st.basis === 'market' || g.model;
    const favName = team(g, g.fav), refBook = g.ref ? (names[g.ref.book] || g.ref.book || 'median') : null;
    const refTxt = g.ref ? `${esc(refBook)} ${esc(short(g, g.fav))} ${ln(-g.spread)} · ${am(g.fav === 'home' ? g.ref.home : g.ref.away)} / ${am(g.fav === 'home' ? g.ref.away : g.ref.home)}` : '';
    let verdict = '', tables = '';
    if (!hasBasis) verdict = `<div class="verdict">${esc(g.modelWhy || 'My model has no projection for this game yet.')} There is nothing to price against, so switch to Market.</div>`;
    else {
      const { rows, ranked, hidden, all } = ladderRows(g, mine, names);
      const top = ranked[0], per100 = (ev) => `$${Math.abs(ev).toFixed(2)}`;
      const priced = all.filter((r) => r.best);
      const near = priced.slice().sort((a, b) => b.best.ev - a.best.ev)[0];
      const bookOf = (r) => esc(names[r.best.q.book] || r.best.q.book);
      if (top) {
        verdict = `<div class="verdict go"><b>Take ${esc(team(g, top.team))} ${ln(top.line)} at ${bookOf(top)}</b>, ${am(top.best.q.odds)}. On average that wins about ${per100(top.best.ev)} per $100 bet. It stays worth taking at ${am(top.be)} or better; at a worse price, skip it.${ranked.length > 1 ? ` ${ranked.length - 1} other number${ranked.length > 2 ? 's' : ''} at your books also clear${ranked.length > 2 ? '' : 's'} ${st.edge}%.` : ''}</div>`;
      } else if (near) {
        verdict = `<div class="verdict">Nothing at your books is worth taking on this game right now. The closest is ${esc(team(g, near.team))} ${ln(near.line)} at ${bookOf(near)}, ${am(near.best.q.odds)}: it loses about ${per100(near.best.ev)} per $100 on average, and would need ${near.be == null ? 'a better line' : `${am(near.be)} or better`}.</div>`;
      } else {
        verdict = '<div class="verdict">None of the books you picked post a spread on this game yet.</div>';
      }
      tables = `<div class="tables">${['home', 'away'].map((t) => {
        const rs = rows.filter((r) => r.team === t).sort((a, b) => a.line - b.line);
        const mp = g.mine?.[t], mrow = mp ? `<tr class="minerow" title="My model as a book: its own number for ${esc(team(g, t))} and its price there with no margin. Nobody can bet it, so it is never ranked."><td class="line">${ln(mp.line)}<small>MINE</small></td><td class="bk">My model<span class="sub">not a book you can bet</span></td><td class="n">${am(mp.odds)}</td><td class="n">—</td><td class="n">—</td><td class="rank"></td></tr>` : '';
        return `<div class="tbl"><h3>${esc(team(g, t))}</h3><table><thead><tr><th>Line</th><th title="The best price among the books you picked">Best book</th><th class="n" title="The price: -110 means bet 110 to win 100">Odds</th><th class="n" title="Average profit or loss per 100 bet if the fair odds are right">EV</th><th class="n" title="The worst price still worth taking at this number">Break-even</th><th class="rank" title="1 is the best price at your books; Skip means not worth taking">Rank</th></tr></thead><tbody>${mrow}${rs.map((r) => rowHTML(g, r, names)).join('')}</tbody></table></div>`;
      }).join('')}</div>${hidden ? `<p class="hid">${hidden} number${hidden === 1 ? '' : 's'} nobody at your books posts ${hidden === 1 ? 'is' : 'are'} hidden. Tick "Show every number" to see what price each would need.</p>` : ''}`;
    }
    const mdl = g.model;
    const projTeam = mdl ? (mdl.projectedHomeMargin >= 0 ? 'home' : 'away') : null;
    const modelTxt = mdl ? `projects ${esc(short(g, projTeam))} by ${Math.abs(mdl.projectedHomeMargin).toFixed(1)} · used at ${Math.round(mdl.weight * 100)}% weight, so ${esc(short(g, g.fav))} covers ${pct(mdl.favCover)} at ${ln(-g.spread)}${mdl.gapToMarket >= 5 ? '<span class="chip warn">' + mdl.gapToMarket.toFixed(1) + ' pts from market</span>' : ''}` : esc(g.modelWhy || 'no projection yet');
    const postTxt = g.mine ? `<br><span>posts ${esc(short(g, g.fav))} ${ln(g.mine[g.fav].line)} ${am(g.mine[g.fav].odds)}, as a book with no margin</span>` : '';
    return `<article class="game" data-id="${esc(g.id)}">
      <div class="gh"><h2>${esc(g.away)} @ ${esc(g.home)}</h2><span class="when">${esc(when(g.start))}</span></div>
      <div class="ref">
        <div><b>Market</b><span>${refTxt}</span><br><span>fair ${am(g.fairFavOdds)} · <span class="num">${esc(short(g, g.fav))} covers ${pct(g.fairFav)}</span>${g.ref?.derived ? '<span class="chip">median of books</span>' : ''}</span></div>
        <div><b>My model <span class="chip warn" title="Walk-forward backtest against closing lines: docs/margin.md">backtest: no edge</span></b><span>${modelTxt}</span>${postTxt}</div>
      </div>
      ${verdict}${tables}
    </article>`;
  }

  function render() {
    const d = st.data; if (!d) return;
    const mine = mineSet(), names = d.names || {};
    const have = new Set(d.books), missing = [...mine].filter((b) => !have.has(b));
    $('#silent').innerHTML = missing.length ? `No prices from ${missing.map((b) => esc(names[b] || NV_NAME[b] || b)).join(', ')} for ${d.sport.toUpperCase()} right now. ${missing.some((b) => ['stn', 'boom', 'wynn', 'sp', 'wg', 'circa'].includes(b)) ? 'No price feed carries Station or Boomer\'s, so they stay empty unless the optional browser bridge is running.' : ''}` : '';
    $('#games').innerHTML = d.games.length ? d.games.map((g) => gameHTML(g, mine, names)).join('') : '<p class="empty">No pregame spreads are posted yet for this sport.</p>';
    $('#note').innerHTML = `Basis: <b>${st.basis === 'model' ? 'my model' : 'market'}</b>. ` + (st.basis === 'market'
      ? 'Fair price is the sharp book\'s (Pinnacle, else Circa) two-way price at its own number with the margin removed, then spread across the other numbers with the favorite\'s margin history.'
      : `My model starts from the market's distribution and moves it toward the projection by the weight the backtest earned${d.proof ? ` (${Math.round(d.proof.weight * 100)}% for ${d.sport.toUpperCase()}: slope ${d.proof.b} [${d.proof.bCI.join(', ')}] over ${d.proof.n.toLocaleString()} games, ${d.proof.seasons.join('-')}; used raw it was ${(d.proof.logLossModel - d.proof.logLossMarket).toFixed(3)} worse than the market in log loss)` : ''}. A weight near zero means the model has not shown it knows more than the closing line, so this basis stays close to Market.`)
      + ` Margin history: ${d.history ? `${d.history.n.toLocaleString()} ${d.sport.toUpperCase()} games, ${d.history.seasons.join('-')}` : 'unavailable'}. Validation notes: docs/margin.md in the repo.`;
    $('#stamp').textContent = `Updated ${new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date(d.at))} PT`;
  }

  async function poll() {
    const sport = st.sport;
    try {
      const r = await fetch(`/api/mybooks/${sport}`, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
      const d = await r.json(); if (sport !== st.sport) return;
      st.data = d; pickUI(); render();
    } catch { $('#stamp').textContent = 'Reconnecting…'; }
  }
  seg('sports', 's', st.sport); seg('basis', 'b', st.basis); pickUI();
  poll(); setInterval(() => { if (!document.hidden) poll(); }, 8000);
})();
