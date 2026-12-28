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
  // The table sorts by any column. Start time runs earliest first; every other column starts with its biggest value.
  const SORTS = { time: 'Start time', fair: 'Size of the number', lampc: 'How far apart your books are', bestc: 'Best edge', minec: 'Value against my model', movec: 'Biggest move since open', splc: 'Money ahead of tickets' };
  function readSort() { const v = load('board.sort', null) || { edge: { k: 'bestc', d: -1 }, model: { k: 'minec', d: -1 } }[load('board.s', 'time')]; return v && typeof v.k === 'string' && (SORTS[v.k] || v.k.startsWith('bk:')) ? { k: v.k, d: v.d === 1 ? 1 : -1 } : { k: 'time', d: 1 }; }
  function sortBy(k) {
    const s = st.sort; st.sort = k === 'time' ? { k, d: s.k === 'time' ? -s.d : 1 } : s.k !== k ? { k, d: -1 } : s.d === -1 ? { k, d: 1 } : { k: 'time', d: 1 };
    localStorage.setItem('board.sort', JSON.stringify(st.sort)); tabs(); render();
  }
  const st = { sport: 'nfl', market: load('board.m', 's'), sort: readSort(), hide: load('board.cols', []), dense: !!load('board.dense', false), books: null, show: 'all', q: '', data: null, es: null, gotAt: 0, open: null, readOpen: new Set(), focus: null, stake: load('board.stake', 100), base: load('board.base', 'fair') === 'model' ? 'model' : 'fair' };
  const bname = (bk) => st.data?.names[bk] || bk;
  const phone = matchMedia('(max-width: 760px)');

  /* ---------- book filter ---------- */
  // Shared with the classic boards (their "My books"): tb_myBooks is the starred list, tb_bookView.mineOnly the filter.
  // Starring or filtering here shows up on NFL, NCAAF, MLB and NHL, and the other way round.
  const MINE = 'tb_myBooks', VIEW = 'tb_bookView';
  const mine = () => { const v = load(MINE, []); return Array.isArray(v) ? v.filter((k) => typeof k === 'string') : []; };
  function readBooks() {
    if (localStorage.getItem(MINE) == null) { const old = load('board.books', null); if (Array.isArray(old) && old.length) { localStorage.setItem(MINE, JSON.stringify(old)); localStorage.setItem(VIEW, JSON.stringify({ ...load(VIEW, {}), mineOnly: true })); } }
    const m = mine(); st.mine = m; st.books = load(VIEW, {})?.mineOnly && m.length ? m : null;
  }
  readBooks();
  const allowed = (bk) => !st.books || st.books.includes(bk);
  const presetOf = () => (!st.books ? 'all' : PRESETS.find(([, , keys]) => keys && keys.length === st.books.length && keys.every((k) => st.books.includes(k)))?.[0] || 'custom');
  function setBooks(list) {
    const view = load(VIEW, {}) || {};
    if (list) localStorage.setItem(MINE, JSON.stringify(list));
    localStorage.setItem(VIEW, JSON.stringify({ ...view, mineOnly: !!list }));
    readBooks(); pickUI(); render();
  }
  addEventListener('storage', (e) => { if (e.key === MINE || e.key === VIEW) { readBooks(); pickUI(); render(); } });
  function pickUI() {
    const p = presetOf(); const avail = st.data?.books || [];
    $('#picklabel').textContent = p === 'custom' ? `My books (${st.books.length})` : PRESETS.find(([k]) => k === p)[1];
    $('#presets').innerHTML = PRESETS.map(([k, l]) => `<button data-p="${k}" class="${k === p ? 'on' : ''}">${l}</button>`).join('');
    $('#booklist').innerHTML = avail.map((bk) => `<label><input type="checkbox" value="${esc(bk)}" ${allowed(bk) ? 'checked' : ''}>${st.data.colors?.[bk] ? `<i class="sw" style="background:${esc(st.data.colors[bk])}"></i>` : ''}${esc(st.data.names[bk] || bk)}</label>`).join('');
  }
  // Three panels hang under the dock: the book picker, the table's settings and the key. One is open at a time; a click outside or Esc closes it.
  const POPS = [['#pickbtn', '#pickpanel'], ['#colbtn', '#colpanel'], ['#keybtn', '#keypanel']];
  function pop(which) {
    for (const [b, p] of POPS) {
      const el = $(p), on = p === which && el.hidden; el.hidden = !on; $(b).setAttribute('aria-expanded', on);
      if (on && !phone.matches) { const r = $(b).getBoundingClientRect(), d = $('#dock').getBoundingClientRect(); el.style.left = `${Math.max(12, Math.min(r.left - d.left, d.width - el.offsetWidth - 12))}px`; } else el.style.left = '';
    }
  }
  for (const [b, p] of POPS) $(b).addEventListener('click', (e) => { e.stopPropagation(); pop(p); });
  document.addEventListener('click', (e) => { const path = e.composedPath(); if (!POPS.some(([, p]) => path.includes($(p)))) pop(null); });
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
    // Best value against my model, among the viewer's books, at whatever number each book hangs.
    const mbest = {};
    if (m.model && !m.model.far) for (const [bk, Q] of Object.entries(m.quotes)) {
      if (!allowed(bk)) continue;
      for (const sd of m.sides) { const q = Q[sd]; if (!q || q.suspect || q.mev == null || q.mev > 15) continue; if (!mbest[sd] || q.mev > mbest[sd].mev) mbest[sd] = { book: bk, ...q }; }
    }
    return { ...m, best, arb, mbest };
  }
  const sidesShown = () => (st.market === 't' ? ['over', 'under'] : ['away', 'home']);   // away on top, like the matchup
  const sideName = (g, s) => (s === 'home' ? g.home : s === 'away' ? g.away : s === 'over' ? 'Over' : 'Under');
  const sideLine = (m, s, mk = st.market) => (mk === 't' ? `${s === 'over' ? 'o' : 'u'}${m.line}` : mk === 's' ? ln(s === 'away' ? -m.line : m.line) : '');
  function arbTip(g, v) {
    const a = v.arb; if (!a) return '';
    return `${a.confirmed ? 'Arbitrage' : 'Possible arbitrage (a price is not confirmed current)'}: +${a.pct}% guaranteed. ` + v.sides.map((s) => `Stake ${a.stakes[s]}% on ${sideName(g, s)} ${sideLine(v, s) || 'ML'} ${am(v.best[s].odds)} at ${st.data.names[v.best[s].book] || v.best[s].book}`).join('; ');
  }
  const arbBadge = (g, v) => (v?.arb ? `<span class="chip arb${v.arb.confirmed ? '' : ' unconf'}" title="${esc(arbTip(g, v))}">ARB +${v.arb.pct}%</span>` : '');

  /* ---------- model ---------- */
  const qLab = (mk, side, line) => (mk === 't' ? `${side === 'over' ? 'o' : 'u'}${line}` : mk === 's' ? ln(line) : '');
  const modelLine = (v, s, mk = st.market) => (!v.model ? '' : mk === 'ml' ? `${v.model.p[s]}%` : mk === 't' ? `${s === 'over' ? 'o' : 'u'}${v.model.line}` : ln(s === 'away' ? -v.model.line : v.model.line));
  function modelSay(g) {
    const m = g.model; if (!m) return esc(g.modelWhy || 'My model has no number for this game.');
    const lead = m.frozen ? 'My model before the game' : 'My model', tail = m.frozen ? ' It does not know the score, so it is not measured against live prices.' : '';
    if (m.margin == null) return `${lead}: ${esc(m.pHome >= 50 ? g.home : g.away)} wins ${r2(Math.max(m.pHome, 100 - m.pHome))}%.${tail}`;
    const fav = m.margin >= 0 ? g.home : g.away;
    return `${lead}: ${esc(fav)} by ${Math.abs(m.margin).toFixed(1)}${m.total != null ? `, total ${m.total.toFixed(1)}` : ''}. ${esc(m.pHome >= 50 ? g.home : g.away)} wins ${r2(Math.max(m.pHome, 100 - m.pHome))}%.${tail}`;
  }
  // My model as a book: the number it would hang and its price with no margin. It is a column and a row like any book,
  // but nobody can bet it, so it never counts as a best price or an arbitrage leg.
  const GAP_MIN = { pts: 0.5, goals: 0.5, '%': 1 };
  const minePost = (g, s, mk = st.market) => g.model?.post?.[mk]?.[s] || null;
  const gapSay = (v, s) => { const gp = v?.model?.gap; if (!gp || !(Math.abs(gp[s]) >= GAP_MIN[gp.unit])) return ''; const n = Math.abs(gp[s]); return gp.unit === '%' ? `${n} points of win chance ${gp[s] > 0 ? 'above' : 'below'} the market` : `${n} ${gp.unit === 'goals' ? (n === 1 ? 'goal' : 'goals') : n === 1 ? 'point' : 'points'} ${gp[s] > 0 ? 'better than' : 'worse than'} the market's number for this side`; };
  function mineTip(g, v, s, mk = st.market) {
    const p = minePost(g, s, mk); if (!p) return g.modelWhy || 'My model has no number for this game.';
    if (g.model.frozen) return `${modelSay(g).replace(/&amp;/g, '&')} Last number before the game: ${sideName(g, s)} ${qLab(mk, s, p.line) || 'to win'} ${am(p.odds)}.`;
    const gs = gapSay(v, s), rec = v?.model?.record;
    return `My model makes ${sideName(g, s)} ${qLab(mk, s, p.line) || 'to win'} ${am(p.odds)} with no margin (${p.p}%).${gs ? ` That is ${gs}.` : v?.model ? ' About where the market is.' : ''}${v?.model?.far ? ' More than 15 points of win chance from the sharp market, which usually means my model is missing news.' : ''}${rec ? ` ${rec.tested ? 'Tested:' : ''} ${rec.text}` : ''} Not a price you can bet, so it never counts as a best price.`;
  }
  function mineCell(g, v, s, mk = st.market, key = true) {
    const p = minePost(g, s, mk); if (!p) return `<div class="q none mineq" title="${esc(g.modelWhy || 'My model has no number for this game.')}">–</div>`;
    const lab = qLab(mk, s, p.line), gp = v?.model?.gap, gv = gp?.[s];
    const tag = g.model.frozen ? '<span class="ev pre">pre</span>' : v?.model?.far ? '<span class="ev far">far</span>' : gv >= GAP_MIN[gp?.unit] ? `<span class="ev mev">${gp.unit === '%' ? `+${gv}%` : `${gv} ${gp.unit === 'goals' ? 'g' : 'pt'}${gv === 1 || gp.unit === 'goals' ? '' : 's'}`}</span>` : '';
    return `<div class="q mineq${g.model.frozen ? ' frozen' : ''}"${key ? ` data-px="${esc(`${g.id}|${mk}|mine|${s}`)}" data-v="${p.line ?? ''}|${p.odds}"` : ''} title="${esc(mineTip(g, v, s, mk))}">${lab ? `<span class="ln">${esc(lab)}</span>` : ''}<span class="od">${am(p.odds)}</span>${tag}</div>`;
  }
  function modelTip(g, v, s, mk = st.market) {
    if (!v.model) return modelSay(g);
    if (v.model.far) return `${modelSay(g)} My model is more than 15 points of win chance away from the sharp market, which usually means it is missing news (injuries, opt-outs, a bowl roster), so no price is called value.`;
    const b = v.mbest[s];
    return `${modelSay(g)} My model's number ${modelLine(v, s, mk)}; at the market number ${sideName(g, s)} ${sideLine(v, s, mk) || 'ML'} is fair at ${am(v.model.fair[s])} (${v.model.p[s]}%). ` +
      (b ? (b.mev > 0 ? `Best against my model among your books: ${bname(b.book)} ${qLab(mk, s, b.line)} ${am(b.odds)}, +${b.mev}% expected return.` : `No book you picked beats my model on this side (best ${b.mev}%).`) : '');
  }

  // The model's read on one game and market, in words. Strong means one thing: the rule that was tested (a predicted move
  // of the opening number) fired on a real opener and the number is still no worse than it. A price that beats my
  // model's fair odds has no tested record, so however large the gap it is a lean.
  const READ_LEAN = 2, READ_ODD = 8;
  const ruleSay = (g, v) => {
    const r = v.model.rule, u = r.unit, n = (x) => `${Number(x).toFixed(1).replace(/\.0$/, '')}${u}`, name = sideName(g, r.side);
    if (!r.realOpen) return `${name}: my model expects ${n(r.open)} to reach ${n(r.expected)}, but ${n(r.open)} was first recorded ${r.leadHours == null ? 'at an unknown time' : `${r.leadHours} hours before the start`}, so it may not be the opener the rule needs.`;
    return `${name}: my model expects the opener of ${n(r.open)} to reach ${n(r.expected)}. ${r.now == null ? 'No current number yet.' : r.atOpen ? `Now ${n(r.now)}, still no worse than the opener.` : `Now ${n(r.now)}, so it has already moved that way.`}`;
  };
  function readOf(g, v, mk = st.market) {
    if (!v?.model) return null;
    if (v.model.far) return { tier: 'far', label: 'Far off', say: 'My model is far from the sharp market, which usually means it is missing news.' };
    const rule = v.model.rule;
    const strong = rule?.met && rule.realOpen && rule.atOpen;
    if (rule?.met) return { tier: strong ? 'strong' : 'lean', label: strong ? 'Strong' : 'Lean', rule: true, say: ruleSay(g, v) };
    let top = null;
    for (const s of Object.keys(v.mbest || {})) { const b = v.mbest[s]; if (b && b.mev > 0 && (!top || b.mev > top.b.mev)) top = { s, b }; }
    if (!top || top.b.mev < READ_LEAN) return { tier: 'none', label: 'No read', say: 'My model agrees with the market.', top };
    const odd = top.b.mev > READ_ODD;   // this far from the market it is more often missing news than right
    return { tier: 'lean', label: 'Lean', top, odd, say: `${sideName(g, top.s)} ${qLab(mk, top.s, top.b.line) || 'ML'} ${am(top.b.odds)} at ${bname(top.b.book)} is +${top.b.mev}% against my model${odd ? '. Unusually far from the market: check for news.' : ''}` };
  }
  const readOpen = (g) => st.readOpen.has(`${g.id}|${st.market}`);
  const readStrip = (g, v) => { const r = readOf(g, v); if (!r) return ''; const on = readOpen(g); return `<button type="button" class="read ${r.tier}" data-read="${esc(g.id)}" aria-expanded="${on}"><i class="rtag">${r.label}</i><span>${esc(r.say)}</span><b aria-hidden="true">${on ? '▴' : '▾'}</b></button>`; };
  function readDetail(g, v) {
    const r = readOf(g, v); if (!r || !readOpen(g)) return '';
    const sides = sidesShown(), rec = v.model.record;
    const per = sides.map((s) => `<li><b>${esc(sideName(g, s))}</b> my number ${esc(modelLine(v, s))}, fair at the market number ${am(v.model.fair[s])} (${v.model.p[s]}%)${v.mbest?.[s]?.mev > 0 ? `; best against it: ${esc(bname(v.mbest[s].book))} ${esc(qLab(st.market, s, v.mbest[s].line))} ${am(v.mbest[s].odds)}, +${v.mbest[s].mev}%` : ''}</li>`).join('');
    return `<div class="readbox"><p>${modelSay(g)}</p><ul>${per}</ul>${rec ? `<p class="rec ${rec.tested && v.model.rule?.met && v.model.rule.realOpen ? 'ok' : 'no'}"><b>${!rec.tested ? 'Untested.' : v.model.rule?.met && !v.model.rule.realOpen ? 'Tested rule, but without a confirmed opener.' : v.model.rule?.met ? 'Tested rule, met on this game.' : 'Tested rule, not met on this game.'}</b> ${esc(rec.text)}</p>` : ''}<p class="muted small">Strong means the tested rule fired on a real opener and the number is still no worse than it. Lean means the rule fired without that, or a price is +${READ_LEAN}% or more against my model, which has no tested record. It is information, not a pick.</p><p><a href="#" data-opengame="${esc(g.id)}">Every book and a stake calculator ›</a></p></div>`;
  }
  const modelHtml = (g, v, s) => {
    if (!v.model) return '<span class="muted">–</span>';
    const b = v.mbest[s];
    if (v.model.far) return `<span class="ln">${esc(modelLine(v, s))}</span><small class="muted">far from market</small>`;
    return `<span class="ln">${esc(modelLine(v, s))}</span>${b && b.mev > 0 ? `<span class="ev mev">+${b.mev}%</span><small>${esc(bname(b.book))}${st.market !== 'ml' && b.line != null ? ` ${esc(qLab(st.market, s, b.line))}` : ''}</small>` : '<small class="muted">no value</small>'}`;
  };

  /* ---------- line movement ---------- */
  // Chances at two different numbers do not compare, so when the number itself moved, that is the move: a team going
  // from +3 to +7.5 was bet against, whatever its price reads at +7.5. Only at the same number does the price decide.
  function moved(m, s) {
    const mv = m.move, first = m.sides.indexOf(s) === 0, byLine = !!mv.line;
    const v = byLine ? (m.sides[0] === 'over' ? mv.line : -mv.line) * (first ? 1 : -1) : first ? mv.prob : -mv.prob, n = Math.abs(v);
    return { byLine, v, n: byLine ? n : +n.toFixed(1), dir: !byLine && n < 0.3 ? 'flat' : v > 0 ? 'up' : 'down', txt: byLine ? `${n}` : `${n.toFixed(1)}%` };
  }
  function move(m, s) {
    const mv = m.move, o = m.open; if (!mv || !o) return { html: '<span class="mv none">–</span>', tip: 'Not enough history yet' };
    const mk = m.sides[0] === 'over' ? 't' : m.line == null ? 'ml' : 's', x = moved(m, s);
    const openLab = mk === 'ml' ? am(o.fair[s]) : `${mk === 't' ? (s === 'over' ? 'o' : 'u') + o.line : ln(s === 'away' ? -o.line : o.line)}`;
    const tip = `Opened ${new Date(o.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })} at ${openLab}${mk !== 'ml' ? ` ${am(o.fair[s])}` : ''} (fair). ${x.dir === 'flat' ? 'About the same now.' : x.byLine ? `The number has moved ${x.n} ${x.n === 1 ? 'point' : 'points'} ${x.dir === 'up' ? 'toward' : 'away from'} this side.` : `Same number, fair chance ${x.dir} ${x.n} points.`}`;
    return { html: `<span class="mv ${x.dir}">${x.dir === 'flat' ? '•' : `${x.dir === 'up' ? '▲' : '▼'} ${x.txt}`}</span><small>from ${esc(x.byLine || mk === 'ml' ? openLab : am(o.fair[s]))}</small>`, tip };
  }

  /* ---------- data ---------- */
  function readHash() { const h = location.hash.slice(1); if (SPORTS.some(([k]) => k === h)) st.sport = h; }
  let sportShown = '';
  function tabs() {
    // The sports sit in the header as tabs, redrawn only when the sport changes so the underline draws once.
    if (sportShown !== st.sport) { sportShown = st.sport; $('#sports').innerHTML = SPORTS.map(([k, l]) => `<a href="#${k}" class="${k === st.sport ? 'on' : ''}" ${k === st.sport ? 'aria-current="page"' : ''}><span>${l}</span></a>`).join(''); }
    $('#ptitle').textContent = `${SPORTS.find(([k]) => k === st.sport)[1]} odds`;
    for (const b of document.querySelectorAll('#markets button')) b.classList.toggle('on', b.dataset.m === st.market), b.setAttribute('aria-selected', b.dataset.m === st.market);
    for (const b of document.querySelectorAll('#show button')) b.classList.toggle('on', b.dataset.f === st.show), b.setAttribute('aria-pressed', b.dataset.f === st.show);
    for (const b of document.querySelectorAll('#density button')) b.classList.toggle('on', (b.dataset.d === '1') === st.dense), b.setAttribute('aria-pressed', (b.dataset.d === '1') === st.dense);
    { const sel = $('#sortsel'); if (![...sel.options].some((o) => o.value === st.sort.k)) sel.value = ''; else sel.value = st.sort.k; }
    $('#colist').innerHTML = COLS.slice(1).map(([k]) => `<label><input type="checkbox" value="${k}" ${st.hide.includes(k) ? '' : 'checked'}>${COLNAME[k]}</label>`).join('');
    for (const b of document.querySelectorAll('#base button')) b.classList.toggle('on', b.dataset.b === st.base), b.setAttribute('aria-pressed', b.dataset.b === st.base);
  }
  function connect() {
    st.es?.close(); st.data = null; render(); tabs();
    const es = st.es = new EventSource(`/api/board/${st.sport}/stream`);
    es.addEventListener('board', (e) => { if (es !== st.es) return; const first = !st.data; st.data = JSON.parse(e.data); st.gotAt = Date.now(); tabs(); if (first || $('#pickpanel').hidden) pickUI(); render(); });
    es.onerror = () => { if (es === st.es) $('#status').textContent = 'Reconnecting…'; };
  }
  function feeds() {
    const src = (st.data?.sources || []).filter((s) => s.state !== 'off');
    $('#feeds').innerHTML = src.map((s) => `<span class="feed" title="${esc(s.error || s.note || `${s.name}: ${s.state}${s.delaySec ? `, delayed ${s.delaySec}s by the provider` : ''}`)}"><i class="dot ${esc(s.state)}"></i><b>${esc(s.name.replace(' REST', ''))}</b><em>${s.state === 'error' || s.state === 'paused' ? s.state : s.dataAgeMs != null ? ago(s.dataAgeMs) : s.state}</em></span>`).join('');
  }

  /* ---------- the ticker: the biggest fair-price moves since each game opened ---------- */
  function movers() {
    const L = [], per = ['nfl', 'ncaaf'].includes(st.sport) ? 2.8 : 16;   // rough chance per point, only to rank line moves among price moves
    for (const g of st.data?.games || []) { let best = null; for (const [mk, m] of Object.entries(g.markets)) {
      if (g.state === 'in' || !m.move || !m.open || !m.fair) continue;
      const s = m.sides.find((k) => moved(m, k).dir === 'up'); if (!s) continue; const x = moved(m, s), w = x.byLine ? x.n * per : x.n; if (w < 1.4 || w <= (best?.w || 0)) continue;
      const lab = (line, fair) => (x.byLine ? (mk === 't' ? `${line}` : ln(s === 'away' ? -line : line)) : am(fair[s]));
      best = { id: g.id, mk, w, u: x.txt, byLine: x.byLine, n: x.n, t: mk === 't' ? `${g.awayAbbr || g.away} at ${g.homeAbbr || g.home} ${s}` : sideName(g, s), from: lab(m.open.line, m.open.fair), to: lab(m.line, m.fair), k: mk === 'ml' ? 'to win' : mk === 't' ? 'total' : 'spread' };
    } if (best) L.push(best); }
    return L.sort((a, b) => b.w - a.w);
  }
  let tapeSig = '';
  function tape(L) {
    const el = $('#tape'), top = L.slice(0, 18), sig = st.sport + JSON.stringify(top); if (sig === tapeSig) return; tapeSig = sig;
    el.hidden = top.length < 4; if (el.hidden) { el.innerHTML = ''; return; }
    const run = (hide) => `<div class="run"${hide ? ' aria-hidden="true"' : ''}>${top.map((x) => `<a href="#${st.sport}" data-tape="${esc(x.id)}|${x.mk}"${hide ? ' tabindex="-1"' : ''} title="${esc(x.k)}, since open"><b>${esc(x.t)}</b><s>${esc(x.from)}</s><i>${esc(x.to)}</i><u>▲ ${esc(x.u)}</u></a>`).join('')}</div>`;
    el.innerHTML = `<span class="tl">Moved most<small>since open</small></span><div class="win"><div class="reel" style="--n:${top.length}">${run()}${run(true)}</div></div>`;
  }
  $('#tape').addEventListener('click', (e) => { const a = e.target.closest('[data-tape]'); if (!a) return; e.preventDefault(); const [id, mk] = a.dataset.tape.split('|'); openGame(id, mk); });

  /* ---------- render ---------- */
  const isMB = (v, s, bk) => !!(v.mbest?.[s] && v.mbest[s].book === bk && v.mbest[s].mev > 0);
  function quoteCell(m, q, side, isBest, isMBest = false, key = null) {
    if (!q) return `<div class="q none">–</div>`;
    const off = !atNumber(m, q, side);
    const lab = st.market === 't' ? `${side === 'over' ? 'o' : 'u'}${q.line}` : st.market === 's' ? ln(q.line) : '';
    const fresh = (q.fresh || 'unverified').toLowerCase();
    // What the cell's percentage is measured against: the market's fair price, or my model when that is switched on.
    const vsM = st.base === 'model', e = vsM ? (m.model && !m.model.far ? q.mev : null) : q.ev, wild = vsM && e > 15, pos = e > 0 && !q.suspect && !wild;
    const tip = `${wild ? 'More than 15% against my model: a different number or a stale price far more often than value · ' : ''}${q.suspect ? 'Suspect: far off fair, likely stale or suspended · ' : ''}${SRC[q.src] || q.src || 'feed'} · ${fresh}${q.age != null ? ` · ${ago(q.age)} old` : ''}${q.ev != null ? ` · ${q.ev > 0 ? '+' : ''}${q.ev}% vs fair` : ''}${q.mev != null ? ` · ${q.mev > 0 ? '+' : ''}${q.mev}% vs my model` : ''}${isMBest ? ' · best against my model' : ''}${off ? ' · different number' : ''}`;
    // A price that beats the yardstick is tinted, deeper the more it beats it. A current price carries no dot; an aging or unconfirmed one does.
    return `<div class="q${isBest ? ' best' : ''}${isMBest ? ' mbest' : ''}${pos ? (vsM ? ' pos mpos' : ' pos') : ''}${q.suspect ? ' sus' : ''}${off ? ' off' : ''}"${pos ? ` style="--h:${Math.min(30, Math.round(8 + e * 6))}%"` : ''}${key ? ` data-px="${esc(key)}" data-v="${q.line ?? ''}|${q.odds}"` : ''} title="${esc(tip)}">${lab ? `<span class="ln">${esc(lab)}</span>` : ''}<span class="od">${am(q.odds)}</span>${q.suspect || wild ? '<span class="ev sus">?</span>' : e > 0 ? `<span class="ev${vsM ? ' mev' : ''}">+${e}%</span>` : ''}${fresh !== 'fresh' ? `<i class="dot ${fresh}"></i>` : ''}</div>`;
  }
  const when = (g) => (g.state === 'in' ? '<span class="live">LIVE</span>' : esc(new Date(g.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })));
  // Measured against my model the Best column is the price that beats it by most, at whatever number that book hangs.
  const bestHtml = (v, s, g = null) => {
    if (st.base === 'model') { const mb = v.mbest?.[s]; if (!v.model) return `<small>${g?.model?.frozen ? 'pregame number, not measured live' : 'no number from my model'}</small>`; if (v.model.far) return '<small>my model is far off</small>'; return mb ? `${st.market !== 'ml' && mb.line != null ? `<span class="ln">${esc(qLab(st.market, s, mb.line))}</span> ` : ''}<span class="od bestod">${am(mb.odds)}</span> <span class="ev ${mb.mev > 0 ? 'mev' : 'neg'}">${mb.mev > 0 ? '+' : ''}${mb.mev}%</span><small>${esc(st.data.names[mb.book] || mb.book)}</small>` : '–'; }
    const b = v.best[s]; return b ? `<span class="od bestod">${am(b.odds)}</span>${b.ev != null ? ` <span class="ev ${b.ev > 0 ? '' : 'neg'}">${b.ev > 0 ? '+' : ''}${b.ev}%</span>` : ''}<small>${esc(st.data.names[b.book] || b.book)}</small>` : '–'; };

  /* ---------- the market in lamps ---------- */
  // One lamp per book, stacked in a column by its expected return against fair (each column half a percent wide), on
  // the same scale in every row: the dashed line is the fair price, anything right of it beats fair, the blue lamp is
  // the best price among your books and the gold diamond is where my model's fair price sits. Only prices at the
  // market's own number are placed; a tall stack is capped.
  const LAMP = { lo: -8, hi: 4, step: 0.5, px: 4, max: 6, h: 28 };
  const lampAt = (e) => Math.max(0, Math.min(1, (e - LAMP.lo) / (LAMP.hi - LAMP.lo)));
  function lamps(g, v, s, mk = st.market) {
    if (!v?.fair || v.fair[s] == null) return '<div class="q none lmq">–</div>';
    const nb = (LAMP.hi - LAMP.lo) / LAMP.step, cnt = new Array(nb).fill(0), zero = -LAMP.lo / LAMP.step; let n = 0, off = 0;
    const bin = (e) => Math.max(0, Math.min(nb - 1, Math.floor((e - LAMP.lo) / LAMP.step)));
    for (const [bk, Q] of Object.entries(v.quotes)) { const q = Q[s]; if (!allowed(bk) || !q || q.suspect || q.ev == null) continue; if (!atNumber(v, q, s)) { off++; continue; } cnt[bin(q.ev)]++; n++; }
    const b = v.best[s], bb = b?.ev != null ? bin(b.ev) : -1, W = nb * LAMP.px + 4, H = LAMP.h, base = H - 2;
    let dim = '', lit = '', top = '';
    for (let i = 0; i < nb; i++) { const k = Math.min(LAMP.max, cnt[i]), x = 2 + i * LAMP.px; for (let j = 0; j < k; j++) { const d = `M${x} ${base - 3 - j * 4}h3v3h-3z`; if (i === bb && j === k - 1) top = d; else if (i >= zero) lit += d; else dim += d; } }
    const fx = 2 + zero * LAMP.px - 0.5, mf = v.model && !v.model.far ? v.model.fair?.[s] : null;
    const mx = mf != null ? r2(2 + lampAt((dec(mf) / dec(v.fair[s]) - 1) * 100) * nb * LAMP.px) : null;
    const tip = `${n} of your books at ${sideLine(v, s, mk) || 'this price'}${off ? `, ${off} more at another number` : ''}. Each lamp is one book, placed by its return against the fair price ${am(v.fair[s])}: right of the line beats fair.${b ? ` Best: ${bname(b.book)} ${am(b.odds)}${b.ev != null ? ` (${b.ev > 0 ? '+' : ''}${b.ev}%)` : ''}.` : ''}${mx != null ? ` Gold diamond: my model's fair price, ${am(mf)}.` : ''}`;
    return `<div class="q lmq" title="${esc(tip)}"><svg class="lm" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><path class="f" d="M${fx} 1V${H - 1}"/>${dim ? `<path class="a" d="${dim}"/>` : ''}${lit ? `<path class="g" d="${lit}"/>` : ''}${top ? `<path class="b" d="${top}"/>` : ''}${mx != null ? `<path class="d" d="M${mx} 0l3.2 3.2-3.2 3.2-3.2-3.2z"/>` : ''}</svg></div>`;
  }

  /* ---------- signals: four things on this slate worth a look, from the same numbers as the table ---------- */
  const SPOT_MK = { s: 'spread', t: 'total', ml: 'to win' };
  const whenText = (g) => (g.state === 'in' ? 'live now' : new Date(g.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }));
  const vsShort = (g) => `${g.awayAbbr || g.away} at ${g.homeAbbr || g.home}`;
  const pickSay = (g, s, mk, line) => (mk === 't' ? `${vsShort(g)} ${s} ${line}` : `${(s === 'home' ? g.homeAbbr : g.awayAbbr) || sideName(g, s)}${mk === 's' ? ` ${ln(line)}` : ''}`);
  let spotShown = '';
  function spots(rows, arbs, L) {
    const T = [], ofSide = (v, s) => (s === 'away' ? -v.line : v.line);
    if (!rows) for (const k of ['Best price against fair', 'Arbitrage', 'Moved most since open', 'My model\u2019s read']) T.push({ c: 'sk', k, n: '+0.00%', t: 'Loading the slate', u: 'Loading' });
    else {
      // 1. The best price against fair among your books, in any market.
      let e = null; for (const { g, all } of rows) for (const [mk, v] of Object.entries(all)) { if (!v) continue; for (const s of v.sides) { const b = v.best[s]; if (b?.ev > 0 && (!e || b.ev > e.b.ev)) e = { g, v, s, mk, b }; } }
      T.push(e ? { c: 'edge', k: 'Best price against fair', n: `+${e.b.ev}%`, t: `${esc(pickSay(e.g, e.s, e.mk, e.mk === 't' ? e.v.line : ofSide(e.v, e.s)))} <i>${am(e.b.odds)}</i>`, u: `${esc(bname(e.b.book))} · ${SPOT_MK[e.mk]} · ${esc(whenText(e.g))}`, open: `${e.g.id}|${e.mk}`, tip: 'The price among your books with the highest expected return against the fair no-vig price at the same number.' }
        : { c: 'edge off', k: 'Best price against fair', n: '–', t: 'No price among your books beats fair right now.', u: '' });
      // 2. Arbitrage: the best guaranteed return, and how many there are.
      const A = arbs.length ? [...arbs].sort((a, b) => b.v.arb.pct - a.v.arb.pct)[0] : null, here = arbs.filter((a) => a.k === st.market).length;
      T.push(A ? { c: 'arb', id: 'banner', k: 'Arbitrage', badge: `${arbs.length} spot${arbs.length > 1 ? 's' : ''}${here && here < arbs.length ? `, ${here} in ${MKT[st.market]}` : ''}`, n: `+${A.v.arb.pct}%`, t: `${esc(vsShort(A.g))} ${MKT[A.k]}${A.v.arb.confirmed ? '' : ' <i class="sus">unconfirmed</i>'}`, u: A.v.sides.map((s) => `${esc(A.k === 't' ? sideName(A.g, s) : (s === 'home' ? A.g.homeAbbr : A.g.awayAbbr) || sideName(A.g, s))} ${am(A.v.best[s].odds)} ${esc(bname(A.v.best[s].book))}`).join(' + '), open: `${A.g.id}|${A.k}`, tip: arbTip(A.g, A.v) }
        : { c: 'arb off', k: 'Arbitrage', n: '0', t: 'No guaranteed return among your books right now.', u: '' });
      // 3. The number that has moved most since it opened.
      const M = L[0], Mg = M && rows.find((r) => String(r.g.id) === String(M.id))?.g;
      T.push(M ? { c: 'move', k: 'Moved most since open', n: `<small>▲</small>${esc(M.u)}${M.byLine ? ` ${M.n === 1 ? 'pt' : 'pts'}` : ''}`, t: esc(M.t), u: `${esc(M.from)} → ${esc(M.to)} · ${M.k}${Mg ? ` · ${esc(whenText(Mg))}` : ''}`, open: `${M.id}|${M.mk}`, tip: 'The fair price that has moved furthest toward one side since the game first appeared here.' }
        : { c: 'move off', k: 'Moved most since open', n: '–', t: 'No number has moved much since it opened.', u: '' });
      // 4. My model's strongest read: a tested rule first, then the price that beats its fair odds by most (unusually far ones last).
      let R = null; const rank = (r) => (r.tier === 'strong' ? 4 : r.rule ? 3 : r.tier === 'lean' ? (r.odd ? 1 : 2) : 0);
      for (const { g, all } of rows) for (const [mk, v] of Object.entries(all)) { const r = v && readOf(g, v, mk); if (!r) continue; const k = rank(r), w = r.top?.b.mev || 0; if (k && (!R || k > R.k || (k === R.k && w > R.w))) R = { g, mk, r, k, w }; }
      const why = 'Strong means the tested rule fired on a real opener and the number is still no worse than it. Lean means the rule fired without that, or a price is +2% or more against my model, which has no tested record. It is information, not a pick.';
      if (R?.r.rule) T.push({ c: 'mdl say', k: 'My model\u2019s read', badge: R.r.label, n: R.r.label, t: esc(`${vsShort(R.g)} ${R.r.say}`), u: '', open: `${R.g.id}|${R.mk}`, tip: `${vsShort(R.g)} ${SPOT_MK[R.mk]}, ${whenText(R.g)}. ${R.r.say} ${why}` });
      else if (R) T.push({ c: 'mdl', k: 'My model\u2019s read', badge: R.r.odd ? 'Lean, check for news' : 'Lean', n: `+${R.r.top.b.mev}%`, t: `${esc(pickSay(R.g, R.r.top.s, R.mk, R.r.top.b.line))} <i>${am(R.r.top.b.odds)}</i>`, u: `${esc(bname(R.r.top.b.book))} · ${SPOT_MK[R.mk]} · ${esc(whenText(R.g))}`, open: `${R.g.id}|${R.mk}`, tip: `${R.r.say}. ${why}` });
      else { const any = rows.some((r) => r.g.model), g0 = rows.find((r) => r.g.modelWhy)?.g; T.push({ c: 'mdl off', k: 'My model\u2019s read', n: '–', t: esc(any ? 'My model agrees with the market on every game here.' : g0?.modelWhy || 'My model has no number for these games.'), u: '' }); }
    }
    const html = T.map((x) => { const tag = x.open ? 'button' : 'div'; return `<article class="spot ${x.c}"${x.id ? ` id="${x.id}"` : ''} title="${esc(x.tip || (x.open ? '' : x.t))}"><${tag}${x.open ? ` type="button" data-open="${esc(x.open)}"` : ''} class="spot-in"><span class="spot-k">${x.k}${x.badge ? `<em>${esc(x.badge)}</em>` : ''}</span><b class="spot-n">${x.n}</b><span class="spot-t">${x.t}${x.u ? `<small> · ${x.u}</small>` : ''}</span></${tag}></article>`; }).join('');
    if (html !== spotShown) { spotShown = html; $('#spots').innerHTML = html; }
  }
  $('#spots').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (!b) return; const [id, mk] = b.dataset.open.split('|'); openGame(id, mk); });

  /* ---------- render ---------- */
  // Column widths are fixed, so the heading rail above the board (which stays put while the page scrolls) lines up with it.
  const COLS = [['game', 312], ['fair', 84], ['lampc', 112], ['bestc', 112], ['minec', 112], ['movec', 78], ['splc', 96]], BW = 84;
  const shown = {}, put = (q, v) => { if (shown[q] === v) return; shown[q] = v; $(q).textContent = v; };
  const COLNAME = { fair: 'Fair', lampc: 'Market', bestc: 'Best', minec: 'My model', movec: 'Move', splc: 'Public' };
  let headShown = '', orderShown = '';
  function render() {
    const d = st.data; feeds();
    if (!d) { tape([]); spots(null); for (const q of ['#s-games', '#s-books', '#s-prices', '#s-hold']) put(q, '–'); $('#eyebrow').classList.remove('on'); $('#grid').innerHTML = ''; $('#cards').innerHTML = ''; $('#board').classList.add('is-empty'); $('#status').textContent = 'Loading prices…'; return; }
    const L = movers(); tape(L);
    const q = st.q.trim().toLowerCase(), viewed = (g) => ({ g, v: view(g.markets[st.market]), all: Object.fromEntries(Object.entries(g.markets).map(([k, m]) => [k, view(m)])) });
    const every = d.games.map(viewed), rows = every.filter(({ g }) => !q || `${g.home} ${g.away} ${g.homeAbbr || ''} ${g.awayAbbr || ''}`.toLowerCase().includes(q));
    // Arbitrage across every market, for the signal above the table.
    const arbs = every.flatMap(({ g, all }) => Object.entries(all).filter(([, v]) => v?.arb).map(([k, v]) => ({ g, k, v })));
    spots(every, arbs, L);
    // Row filters, each with a live count: a price that beats the yardstick, an arbitrage, a read from my model.
    const vsM = st.base === 'model', FILT = {
      pos: (r) => !!r.v && (vsM ? !!r.v.model && !r.v.model.far && Object.values(r.v.mbest || {}).some((b) => b?.mev > 0) : Object.values(r.v.best).some((b) => b.ev > 0)),
      arb: (r) => !!r.v?.arb,
      read: (r) => { const t = r.v && readOf(r.g, r.v)?.tier; return t === 'strong' || t === 'lean'; },
    };
    for (const k of Object.keys(FILT)) put(`#n-${k}`, String(rows.filter(FILT[k]).length || ''));
    let list = FILT[st.show] ? rows.filter(FILT[st.show]) : rows;
    const topEv = (r) => (r.v ? Math.max(-99, ...Object.values(r.v.best).map((b) => b.ev ?? -99), r.v.arb ? 100 + r.v.arb.pct : -99) : -99);
    const topM = (r) => (r.v?.mbest ? Math.max(-99, ...Object.values(r.v.mbest).map((b) => b.mev)) : -99);
    // What each column sorts by. A game with nothing in that column goes last, whichever way the sort runs.
    const per = ['nfl', 'ncaaf'].includes(st.sport) ? 2.8 : 16, sk = st.sort.k, bkSort = sk.startsWith('bk:') ? sk.slice(3) : null, none = (x) => (x == null || x <= -99 || Number.isNaN(x) ? null : x);
    const KEY = {
      time: (r) => new Date(r.g.start).getTime(),
      fair: (r) => (!r.v ? null : st.market === 's' ? Math.abs(r.v.line) : st.market === 't' ? r.v.line : r.v.fair ? Math.max(...r.v.sides.map((s) => 1 / dec(r.v.fair[s]))) : null),
      lampc: (r) => { if (!r.v) return null; let w = null; for (const s of r.v.sides) { let lo = 99, hi = -99; for (const [bk, Q] of Object.entries(r.v.quotes)) { const x = Q[s]; if (!allowed(bk) || !x || x.suspect || x.ev == null || !atNumber(r.v, x, s)) continue; lo = Math.min(lo, x.ev); hi = Math.max(hi, x.ev); } if (hi > lo) w = Math.max(w ?? 0, hi - lo); } return w; },
      bestc: (r) => none(vsM ? topM(r) : topEv(r)),
      minec: (r) => none(topM(r)),
      movec: (r) => (!r.v?.move || !r.v.open ? null : Math.max(...r.v.sides.map((s) => { const x = moved(r.v, s); return x.byLine ? x.n * per : x.n; }))),
      splc: (r) => { let w = null; for (const s of sidesShown()) { const x = split(r.g, s); if (x && x.tix != null && x.money != null) w = Math.max(w ?? -99, x.money - x.tix); } return w; },
    };
    const keyOf = bkSort ? (r) => { const Q = r.v?.quotes[bkSort]; if (!Q) return null; let w = null; for (const s of r.v.sides) { const x = Q[s], e = x && !x.suspect ? (vsM ? (r.v.model && !r.v.model.far ? x.mev : null) : atNumber(r.v, x, s) ? x.ev : null) : null; if (e != null) w = Math.max(w ?? -99, e); } return w; } : KEY[sk] || KEY.time;
    if (sk !== 'time' || st.sort.d !== 1) { const val = new Map(list.map((r) => [r, keyOf(r)])), t0 = (r) => new Date(r.g.start).getTime(); list = [...list].sort((a, b) => { const x = val.get(a), y = val.get(b); return x == null || y == null ? (x == null) - (y == null) || t0(a) - t0(b) : (x - y) * st.sort.d || t0(a) - t0(b); }); }
    // Your starred books lead, as on the classic board; only books pricing this market get a column.
    const star = new Map((st.mine || []).map((k, i) => [k, i]));
    const books = d.books.filter((bk) => allowed(bk) && list.some((r) => r.v?.quotes[bk])).sort((a, b) => (star.has(a) ? star.get(a) : 1e6) - (star.has(b) ? star.get(b) : 1e6));
    const empty = !list.length ? (d.games.length ? ({ arb: 'No arbitrage among your books in this market right now.', pos: `No price among your books beats ${vsM ? 'my model' : 'fair'} in this market right now.`, read: 'My model has no read in this market right now.' }[rows.length ? st.show : ''] || 'No games match the filter.') : `No ${esc(d.label)} games with prices right now.`) : '';
    // The header's counts: what is on the board for this sport among your books.
    let prices = 0; for (const { g } of every) for (const m of Object.values(g.markets)) for (const [bk, Q] of Object.entries(m.quotes)) if (allowed(bk)) prices += Object.keys(Q).length;
    const holds = every.map((r) => r.v?.hold).filter((x) => x != null).sort((a, b) => a - b), mid = holds.length ? (holds[(holds.length - 1) >> 1] + holds[holds.length >> 1]) / 2 : null;
    put('#s-games', String(d.games.length)); put('#s-books', String(d.books.filter(allowed).length)); put('#s-prices', prices.toLocaleString()); put('#s-hold', mid == null ? '–' : `${mid.toFixed(1)}%`);
    $('#eyebrow').classList.add('on'); $('#status').textContent = `Updated ${new Date(d.at).toLocaleTimeString()}`;
    $('#board').classList.toggle('is-empty', !!empty); $('#board').classList.toggle('dense', st.dense);
    if (phone.matches) { $('#grid').innerHTML = ''; $('#cards').innerHTML = empty ? `<p class="empty">${empty}</p>` : list.map((r) => card(r, books)).join(''); drawer(); return; }
    $('#cards').innerHTML = '';
    if (empty) { $('#grid').style.width = ''; $('#grid').innerHTML = `<tbody><tr><td class="empty">${empty}</td></tr></tbody>`; drawer(); return; }
    const sides = sidesShown();
    const HEAD = [['game', 'Matchup'], ['fair', 'Fair', 'no-vig'], ['lampc', 'Market', 'books around fair', 'Every lamp is one of your books, placed by its return against fair. Right of the line beats fair; the blue lamp is the best price; the gold diamond is my model\u2019s fair price.'], ['bestc', 'Best', st.base === 'model' ? 'against my model' : 'your books'], ['minec', 'My model', 'no margin', 'My model as a book: the number it would hang and its price with no margin. Nobody can bet it, so it never counts as a best price.'], ['movec', 'Move', 'since open'], ['splc', 'Public', 'tickets · money']];
    const cols = COLS.filter(([k]) => k === 'game' || !st.hide.includes(k)), HEADS = cols.map(([k]) => HEAD.find(([c]) => c === k));
    const arrow = (k) => (st.sort.k === k ? `<i class="sx" aria-hidden="true">${st.sort.d === 1 ? '▲' : '▼'}</i>` : ''), sortTip = (k, what) => `Sort by ${what}${st.sort.k === k ? (st.sort.d === 1 ? ', now smallest first' : ', now biggest first') : ''}`;
    const rail = HEADS.map(([c, l, sub, tip], i) => { const k = c === 'game' ? 'time' : c, what = k === 'time' ? `start time${st.sort.k === 'time' ? (st.sort.d === 1 ? ', now earliest first' : ', now latest first') : ''}` : null; return `<button type="button" class="hc ${c}${st.sort.k === k ? ' on' : ''}" data-sort="${k}" aria-pressed="${st.sort.k === k}" style="width:${cols[i][1]}px" title="${esc(`${tip ? `${tip} ` : ''}${what ? `Sort by ${what}` : sortTip(k, SORTS[k].toLowerCase())}.`)}"><span>${l}${arrow(k)}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</button>`; }).join('')
      + books.map((bk) => `<button type="button" class="hc bkh${st.sort.k === `bk:${bk}` ? ' on' : ''}" data-sort="bk:${esc(bk)}" aria-pressed="${st.sort.k === `bk:${bk}`}" style="width:${BW}px${d.colors?.[bk] ? `;--bc:${esc(d.colors[bk])}` : ''}" title="${esc(`${d.names[bk] || bk}${star.has(bk) ? ' (one of my books)' : ''}. ${sortTip(`bk:${bk}`, `this book's edge against ${vsM ? 'my model' : 'fair'}`)}.`)}"><span class="bk">${star.has(bk) ? '<b class="star">★</b>' : ''}${esc(d.names[bk] || bk)}${arrow(`bk:${bk}`)}</span></button>`).join('') + '<div class="hc fill"></div>';
    if (rail !== headShown) { headShown = rail; lit = -1; $('#headrow').innerHTML = rail; }
    const ariaSort = (k) => (st.sort.k === k ? ` aria-sort="${st.sort.d === 1 ? 'ascending' : 'descending'}"` : '');
    const head = `<colgroup>${cols.map(([, w]) => `<col style="width:${w}px">`).join('')}${books.map(() => `<col style="width:${BW}px">`).join('')}<col></colgroup><thead><tr>${HEADS.map(([c, l]) => `<th scope="col"${ariaSort(c === 'game' ? 'time' : c)}>${l}</th>`).join('')}${books.map((bk) => `<th scope="col"${ariaSort(`bk:${bk}`)}>${esc(d.names[bk] || bk)}</th>`).join('')}<th></th></tr></thead>`;
    const blank = '<div class="c"><div class="q none">–</div><div class="q none">–</div></div>', span = cols.length + books.length + 1;
    const splCell = (g) => `<div class="c">${sides.map((s) => `<div class="q splq" title="${esc(splitTip(g, s))}">${splitHtml(g, s)}</div>`).join('')}</div>`;
    // One builder per column, so a hidden column costs nothing.
    const CELL = {
      fair: (g, v) => (!v ? `<td class="fair">${blank}</td>` : `<td class="fair" title="${esc(v.fairFrom ? `Fair from ${v.fairFrom === 'pin' ? 'Pinnacle' : v.fairFrom === 'circa' ? 'Circa' : v.fairFrom}` : 'Not enough two-way prices for a fair line')}"><div class="c">${sides.map((s) => v.fair ? `<div class="q fairq">${sideLine(v, s) ? `<span class="ln">${esc(sideLine(v, s))}</span>` : ''}<span class="od">${am(v.fair[s])}</span></div>` : '<div class="q none">–</div>').join('')}</div></td>`),
      lampc: (g, v) => (!v ? `<td class="lampc">${blank}</td>` : `<td class="lampc"><div class="c">${sides.map((s) => lamps(g, v, s)).join('')}</div></td>`),
      bestc: (g, v) => (!v ? `<td class="bestc">${blank}</td>` : `<td class="bestc${v.arb ? ' arbcell' : ''}" title="${esc(v.arb ? arbTip(g, v) : '')}"><div class="c">${sides.map((s) => `<div class="q bestq${vsM ? (v.mbest?.[s]?.mev > 0 ? ' pos mpos' : '') : v.best[s]?.ev > 0 ? ' pos' : ''}"><span>${bestHtml(v, s, g)}</span></div>`).join('')}</div></td>`),
      minec: (g, v) => `<td class="minec"><div class="c">${sides.map((s) => mineCell(g, v, s)).join('')}</div></td>`,
      movec: (g, v) => (!v ? `<td class="movec">${blank}</td>` : `<td class="movec"><div class="c">${sides.map((s) => { const x = move(v, s); return `<div class="q mvq" title="${esc(x.tip)}">${x.html}</div>`; }).join('')}</div></td>`),
      splc: (g) => `<td class="splc">${splCell(g)}</td>`,
    };
    // In start-time order the table is banded by day, and each row shows only its time.
    const byDay = st.sort.k === 'time', dayOf = (g) => (g.state === 'in' ? 'live' : new Date(g.start).toDateString()), dayN = {};
    if (byDay) for (const { g } of list) dayN[dayOf(g)] = (dayN[dayOf(g)] || 0) + 1;
    const timeOnly = (g) => (g.state === 'in' ? when(g) : esc(new Date(g.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
    const band = (g) => { const k = dayOf(g), n = dayN[k], dt = new Date(g.start); return `<tr class="dayrow"><td colspan="${span}"><span class="dayin"><b>${k === 'live' ? 'Live now' : esc(dt.toLocaleDateString([], { weekday: 'long' }))}</b><span>${k === 'live' ? '' : `${esc(dt.toLocaleDateString([], { month: 'short', day: 'numeric' }))} · `}${n} game${n > 1 ? 's' : ''}</span></span></td></tr>`; };
    let lastDay = null;
    const body = list.map(({ g, v }) => {
      const dayRow = byDay && dayOf(g) !== lastDay ? band(g) : ''; lastDay = dayOf(g);
      const gameCell = `<td class="game"><div class="g"><div class="gt"><span class="when">${byDay ? timeOnly(g) : when(g)}</span>${v?.arb ? arbBadge(g, v) : v?.hold != null ? `<span class="hold" title="Median book margin at this number">hold ${v.hold}%</span>` : ''}</div>${[[g.away, g.awayAbbr], [g.home, g.homeAbbr]].map(([n, a]) => `<div class="tm" title="${esc(n)}">${a ? `<b class="ab">${esc(a)}</b>` : ''}<span class="t">${esc(n)}</span></div>`).join('')}</div></td>`;
      const rowAttr = `data-gid="${esc(g.id)}" tabindex="-1"`, mid = cols.slice(1).map(([k]) => CELL[k](g, v)).join('');
      if (!v) return `${dayRow}<tr ${rowAttr} class="${String(g.id) === st.focus ? 'focus' : ''}">${gameCell}${mid}${books.map(() => `<td class="bkc">${blank}</td>`).join('')}<td class="fill"></td></tr>`;
      const cells = books.map((bk) => { const Q = v.quotes[bk] || {}; return `<td class="bkc"><div class="c">${sides.map((s) => quoteCell(v, Q[s], s, v.best[s] && Q[s] && Q[s].odds === v.best[s].odds && atNumber(v, Q[s], s), isMB(v, s, bk), `${g.id}|${st.market}|${bk}|${s}`)).join('')}</div></td>`; }).join('');
      const rowHtml = `<tr ${rowAttr} class="${v.arb ? 'arbrow' : ''}${String(g.id) === st.focus ? ' focus' : ''}${String(g.id) === st.open?.gid ? ' opened' : ''}">${gameCell}${mid}${cells}<td class="fill"></td></tr>`;
      const strip = readStrip(g, v);
      return dayRow + rowHtml + (strip ? `<tr class="readrow"><td colspan="${span}">${strip}${readDetail(g, v)}</td></tr>` : '');
    }).join('');
    $('#grid').style.width = `${cols.reduce((a, [, w]) => a + w, 0) + books.length * BW}px`;
    // When the order changes (a new sort, a filter, or prices moving under a live sort) each row glides to its new place.
    const order = list.map(({ g }) => g.id).join('|'), glide = orderShown && order !== orderShown && list.length <= 80 && !matchMedia('(prefers-reduced-motion: reduce)').matches && !document.documentElement.classList.contains('ux-still');
    const was = new Map(); if (glide) for (const r of document.querySelectorAll('#grid tbody tr[data-gid]')) was.set(r.dataset.gid, r.getBoundingClientRect().top);
    orderShown = order;
    $('#grid').innerHTML = head + `<tbody>${body}</tbody>`;
    if (glide && was.size) for (const r of document.querySelectorAll('#grid tbody tr[data-gid]')) {
      const a = was.get(r.dataset.gid); if (a == null) continue; const b = r.getBoundingClientRect().top, dy = a - b; if (!dy || (Math.abs(a) > 2400 && Math.abs(b) > 2400)) continue;
      const kf = [{ transform: `translateY(${dy}px)` }, { transform: 'none' }], opt = { duration: 460, easing: 'cubic-bezier(.2,.8,.2,1)' };
      r.animate(kf, opt); if (r.nextElementSibling?.classList.contains('readrow')) r.nextElementSibling.animate(kf, opt);
    }
    panUI(); drawer();
  }

  // Public betting splits (Action Network): share of tickets and of money on each side. Money well ahead of tickets means
  // fewer, bigger bets on that side, which is flagged.
  const SPLIT_GAP = 10;
  function split(g, s, mk = st.market) { const x = g.splits?.[mk]?.[s]; return x && (x.tix != null || x.money != null) ? x : null; }
  function splitTip(g, s, mk = st.market) { const x = split(g, s, mk); if (!x) return 'No public betting splits for this market'; const nm = mk === 't' ? (s === 'over' ? 'Over' : 'Under') : sideName(g, s); return `${nm}: ${x.tix ?? '–'}% of tickets, ${x.money ?? '–'}% of money (Action Network)${x.money - x.tix >= SPLIT_GAP ? '. Money is well ahead of tickets: fewer, bigger bets on this side.' : ''}`; }
  function splitHtml(g, s, mk = st.market) {
    const x = split(g, s, mk); if (!x) return '<span class="none">–</span>';
    const big = x.tix != null && x.money != null && x.money - x.tix >= SPLIT_GAP;
    return `<span class="spt" title="Tickets">${x.tix ?? '–'}%</span><span class="spm${big ? ' big' : ''}" title="Money">${x.money ?? '–'}%</span><i class="sb${big ? ' big' : ''}" style="--m:${Math.max(0, Math.min(100, +x.money || 0))}%"></i>`;
  }

  // Phone: one card per game. Each side gets its fair price, your best price and the move, then the market in lamps
  // and the public split; under them your books, best first.
  function card({ g, v }, books) {
    const sides = sidesShown();
    const head = `<header><span class="when">${when(g)}</span>${v?.hold != null ? `<span class="hold" title="Median book margin at this number">hold ${v.hold}%</span>` : ''}${arbBadge(g, v)}</header>`;
    const attr = `data-gid="${esc(g.id)}" tabindex="-1"`;
    if (!v) return `<article class="card" ${attr}>${head}<p class="muted">${esc(g.away)} at ${esc(g.home)}: no ${MKT[st.market]} yet.</p>${g.model?.post?.[st.market] ? `<div class="bchips"><div class="bchip mine"><span class="bn"><i class="sw"></i>My model</span>${sides.map((s) => mineCell(g, null, s)).join('')}</div></div>` : ''}</article>`;
    const team = (s) => { if (st.market === 't') return `<b>${esc(sideName(g, s))}</b>${s === 'over' ? `<small>${esc(g.away)} at ${esc(g.home)}</small>` : ''}`; const ab = s === 'home' ? g.homeAbbr : g.awayAbbr; return ab ? `<b>${esc(ab)}</b><small>${esc(sideName(g, s))}</small>` : `<b>${esc(sideName(g, s))}</b>`; };
    const line = (s) => { const x = move(v, s); return `<div class="crow"><div class="team">${team(s)}</div><div class="cfair">${v.fair ? `${sideLine(v, s) ? `<span class="ln">${esc(sideLine(v, s))}</span> ` : ''}${am(v.fair[s])}` : '–'}<small>fair</small></div><div class="cbest">${bestHtml(v, s, g)}</div><div class="cmv" title="${esc(x.tip)}">${x.html}</div><div class="cx">${lamps(g, v, s)}${split(g, s) ? `<div class="cspl" title="${esc(splitTip(g, s))}"><small>tickets · money</small>${splitHtml(g, s)}</div>` : ''}</div></div>`; };
    const ranked = books.filter((bk) => v.quotes[bk]).sort((a, b) => { const qa = v.quotes[a][sides[0]], qb = v.quotes[b][sides[0]]; return (qb && atNumber(v, qb, sides[0]) ? dec(qb.odds) : 0) - (qa && atNumber(v, qa, sides[0]) ? dec(qa.odds) : 0); });
    const chips = ranked.map((bk) => `<div class="bchip"><span class="bn">${st.data.colors?.[bk] ? `<i class="sw" style="background:${esc(st.data.colors[bk])}"></i>` : ''}${esc(st.data.names[bk] || bk)}</span>${sides.map((s) => quoteCell(v, v.quotes[bk][s], s, v.best[s] && v.quotes[bk][s] && v.quotes[bk][s].odds === v.best[s].odds && atNumber(v, v.quotes[bk][s], s), isMB(v, s, bk), `${g.id}|${st.market}|${bk}|${s}`)).join('')}</div>`).join('');
    const mrow = `${readStrip(g, v)}${readDetail(g, v)}`;
    const mine = `<div class="bchip mine" title="${esc(g.model ? 'My model as a book: its own number and its price with no margin. Not a price you can bet.' : g.modelWhy || '')}"><span class="bn"><i class="sw"></i>My model</span>${g.model ? sides.map((s) => mineCell(g, v, s)).join('') : `<span class="why">${esc(g.modelWhy || 'No number for this game.')}</span>`}</div>`;
    return `<article class="card${v.arb ? ' arbcard' : ''}${String(g.id) === st.focus ? ' focus' : ''}" ${attr}>${head}${sides.map(line).join('')}${mrow}<div class="bchips">${mine}${chips}</div><div class="cmore">Every book, my model and a stake calculator ›</div></article>`;
  }

  /* ---------- game drawer: every book for one game, the model, movement and a stake calculator ---------- */
  const money = (x) => `$${(Math.round(x * 100) / 100).toFixed(2)}`;
  function openGame(gid, mk = null) {
    const g = st.data?.games.find((x) => String(x.id) === String(gid)); if (!g) return;
    st.open = { gid: String(gid), mk: mk || (g.markets[st.market] ? st.market : Object.keys(g.markets)[0] || st.market) };
    st.focus = String(gid);
    const dr = $('#drawer');
    if (dr.hidden) {
      dr.innerHTML = `<header class="dhead"></header><div class="dbar"><div class="seg small dtabs" role="tablist"></div><label class="stake">Stake $<input id="stake" type="number" min="1" step="1" inputmode="decimal"></label></div><div class="dbody" id="dbody"></div>`;
      $('#stake').value = st.stake; dr.hidden = false; $('#scrim').hidden = !phone.matches; document.body.classList.add('drawer-open');
    }
    render();
  }
  function closeGame() { if (!st.open) return; st.open = null; $('#drawer').hidden = true; $('#scrim').hidden = true; document.body.classList.remove('drawer-open'); render(); }
  function drawer() {
    if (!st.open) return;
    const g = st.data?.games.find((x) => String(x.id) === st.open.gid);
    if (!g) { $('#dbody').innerHTML = '<p class="muted">This game is no longer on the board.</p>'; return; }
    const mk = st.open.mk, v = view(g.markets[mk]), abbr = g.awayAbbr && g.homeAbbr;
    $('.dhead').innerHTML = `<div class="dmatch"><div class="when">${when(g)}${v?.hold != null ? `<span title="Median book margin at this number">hold ${v.hold}%</span>` : ''}${arbBadge(g, v)}</div>
      <h2 id="dtitle"${abbr ? '' : ' class="long"'}>${abbr ? `<b>${esc(g.awayAbbr)}</b><i>at</i><b>${esc(g.homeAbbr)}</b>` : `${esc(g.away)} <i>at</i> ${esc(g.home)}`}</h2>${abbr ? `<p>${esc(g.away)} at ${esc(g.home)}</p>` : ''}</div>
      <a class="full" href="/${st.sport}/#game/${encodeURIComponent(g.id)}">Full analysis ›</a><button class="x" id="dclose" aria-label="Close">×</button>`;
    $('.dtabs').innerHTML = Object.keys(MKT).filter((k) => g.markets[k]).map((k) => `<button data-dm="${k}" class="${k === mk ? 'on' : ''}" role="tab" aria-selected="${k === mk}">${MKT[k][0].toUpperCase() + MKT[k].slice(1)}</button>`).join('');
    if (!v) { $('#dbody').innerHTML = `<p class="dmodel">${modelSay(g)}</p><p class="muted">No ${MKT[mk]} prices yet.</p>`; return; }
    const stake = Math.max(0, +st.stake || 0), sides = mk === 't' ? ['over', 'under'] : ['away', 'home'];
    // My model's own row, pinned above the books: its number and price. It has no return against itself.
    const mineRow = (s) => { const p = minePost(g, s, mk); if (!p) return ''; const gs = g.model.frozen ? 'last number before the game' : v.model?.far ? 'far from the market' : gapSay(v, s) || 'about where the market is'; return `<tr class="mine" title="${esc(mineTip(g, v, s, mk))}"><td><i class="sw"></i>My model <span class="tag mtag">not a book</span></td><td>${esc(qLab(mk, s, p.line)) || 'ML'}</td><td class="od">${am(p.odds)}</td><td colspan="${v.model ? 3 : 2}" class="gapc">${esc(gs)}</td></tr>`; };
    const sideBlock = (s) => {
      const rows = Object.entries(v.quotes).filter(([bk, Q]) => allowed(bk) && Q[s]).map(([bk, Q]) => ({ bk, q: Q[s], at: atNumber(v, Q[s], s) }))
        .sort((a, b) => (v.model ? (b.q.mev ?? -99) - (a.q.mev ?? -99) : (b.at - a.at) || dec(b.q.odds) - dec(a.q.odds)));
      const b = v.best[s], mb = v.mbest?.[s], x = move(v, s);
      const sum = [v.fair ? `fair ${am(v.fair[s])}` : null, v.model ? `model ${esc(modelLine(v, s, mk))}, fair here ${am(v.model.fair[s])}` : null, `<span title="${esc(x.tip)}">move ${x.html.replace(/<\/?small>/g, ' ')}</span>`, split(g, s, mk) ? `<span title="${esc(splitTip(g, s, mk))}">tickets ${split(g, s, mk).tix ?? '–'}% · money ${split(g, s, mk).money ?? '–'}%</span>` : null].filter(Boolean).join(' · ');
      const say = !v.model ? '' : v.model.far ? `<p class="verdict">My model is far from the sharp market here (more than 15 points of win chance), which usually means missing news, so no price is called value.</p>` : mb && mb.mev > 0
        ? `<p class="verdict good"><b>${esc(bname(mb.book))} ${esc(qLab(mk, s, mb.line))} ${am(mb.odds)}</b> is the best price against my model: +${mb.mev}% expected return${b && b.book !== mb.book ? `, ahead of the best raw price (${esc(bname(b.book))} ${am(b.odds)})` : ''}.</p>`
        : `<p class="verdict">None of your books beats my model on ${esc(sideName(g, s))}${mb ? ` (closest: ${esc(bname(mb.book))} ${mb.mev}%)` : ''}.</p>`;
      // The best price among your books as a ticket stub: the price, whose it is, and what the stake wins.
      const stub = b ? `<div class="tixp" title="${esc(`${money(stake)} on ${bname(b.book)} ${am(b.odds)} wins ${money(stake * (dec(b.odds) - 1))}`)}"><b>${am(b.odds)}</b><small>${esc(bname(b.book))}</small><em>${money(stake)} wins ${money(stake * (dec(b.odds) - 1))}</em></div>` : '';
      return `<section class="dside"><div class="tix"><div><h3>${esc(sideName(g, s))}${sideLine(v, s, mk) ? ` <span>${esc(sideLine(v, s, mk))}</span>` : ''}</h3><p class="sum">${sum}</p></div>${stub}</div>${say}
        <table class="dtab"><thead><tr><th>Book</th><th>Line</th><th>Price</th><th>vs fair</th>${v.model ? '<th>vs my model</th>' : ''}<th>Updated</th></tr></thead><tbody>${mineRow(s)}${rows.map(({ bk, q, at }) => {
          const fresh = (q.fresh || 'unverified').toLowerCase(), isB = b && b.book === bk && at, isM = mb && mb.book === bk && mb.mev > 0, evOn = q.ev != null && at;
          return `<tr class="${isB ? 'best' : ''}${isM ? ' mbest' : ''}${q.suspect ? ' sus' : ''}${at ? '' : ' off'}"><td>${st.data.colors?.[bk] ? `<i class="sw" style="background:${esc(st.data.colors[bk])}"></i>` : ''}${esc(bname(bk))}${isM ? ' <span class="tag mtag">best vs my model</span>' : isB ? ' <span class="tag">best price</span>' : ''}</td><td>${esc(qLab(mk, s, q.line)) || 'ML'}</td><td class="od">${am(q.odds)}</td><td class="${q.ev > 0 ? 'pos' : 'neg'}">${evOn ? `<i class="trk"><b style="--x:${Math.round(lampAt(q.ev) * 100)}%"></b></i>${q.ev > 0 ? '+' : ''}${q.ev}%` : '–'}</td>${v.model ? `<td class="${q.mev > 0 ? 'pos' : 'neg'}">${q.mev == null ? '–' : `${q.mev > 0 ? '+' : ''}${q.mev}%`}</td>` : ''}<td><i class="dot ${fresh}"></i>${q.age != null ? ago(q.age) : fresh}</td></tr>`;
        }).join('')}</tbody></table></section>`;
    };
    let arb = '';
    if (v.arb) {
      const a = v.arb, inv = sides.map((s) => 1 / dec(v.best[s].odds)), tot = inv[0] + inv[1];
      arb = `<section class="darb"><h3>Arbitrage +${a.pct}%${a.confirmed ? '' : ' <small>(a price is unconfirmed)</small>'}</h3><p>Split ${money(stake)} so either result pays ${money(stake / tot)}, a ${money(stake / tot - stake)} profit:</p><ul>${sides.map((s, i) => `<li><b>${money((stake * inv[i]) / tot)}</b> on ${esc(sideName(g, s))} ${esc(sideLine(v, s, mk)) || 'ML'} ${am(v.best[s].odds)} at ${esc(bname(v.best[s].book))}</li>`).join('')}</ul></section>`;
    }
    $('#dbody').innerHTML = `<p class="dmodel">${modelSay(g)}${g.model?.version ? ` <span class="muted small">${esc(g.model.version)}</span>` : ''}</p>${arb}${sides.map(sideBlock).join('')}<p class="muted small">Only the books you picked. vs fair = expected return against the Pinnacle no-vig line at the same number, on the same scale as the lamps on the board (the tick is fair); vs model = expected return if my model is right, at each book's own number.</p>`;
  }
  $('#drawer').addEventListener('click', (e) => {
    if (e.target.closest('#dclose')) return closeGame();
    const t = e.target.closest('[data-dm]'); if (t) { st.open.mk = t.dataset.dm; drawer(); }
  });
  $('#drawer').addEventListener('input', (e) => { if (e.target.id === 'stake') { st.stake = e.target.value; localStorage.setItem('board.stake', JSON.stringify(+e.target.value || 100)); drawer(); } });
  $('#scrim').addEventListener('click', closeGame);
  const readClick = (e) => {
    const t = e.target.closest('[data-read]'), o = e.target.closest('[data-opengame]');
    if (o) { e.preventDefault(); openGame(o.dataset.opengame); return true; }
    if (!t) return false;
    const k = `${t.dataset.read}|${st.market}`; st.readOpen.has(k) ? st.readOpen.delete(k) : st.readOpen.add(k); render(); return true;
  };
  const pickRow = (e) => { if (readClick(e)) return; if (e.target.closest('a,button,input,label')) return; const r = e.target.closest('[data-gid]'); if (r) openGame(r.dataset.gid); };
  $('#grid').addEventListener('click', pickRow);
  // The column under the pointer lights its heading in the rail, so a price far down the board still says whose it is.
  let lit = -1; const light = (i) => { if (i === lit) return; lit = i; [...$('#headrow').children].forEach((t, n) => t.classList.toggle('at', n === i)); };
  $('#grid').addEventListener('pointerover', (e) => { const c = e.target.closest('td'); light(c && c.colSpan === 1 && !c.classList.contains('fill') ? c.cellIndex : -1); }); $('#grid').addEventListener('pointerleave', () => light(-1));
  $('#cards').addEventListener('click', pickRow);
  // The board scrolls sideways only; the page scrolls it up and down. The heading rail follows the board, and the
  // arrows, a drag with the mouse or the left and right keys move through the books.
  const wrap = $('#wrap'), rail = $('#headrail');
  function panUI() {
    rail.scrollLeft = wrap.scrollLeft; wrap.classList.toggle('scrolled', wrap.scrollLeft > 0);
    const max = wrap.scrollWidth - wrap.clientWidth, l = $('#panl'), r = $('#panr'); l.hidden = r.hidden = max < 8; l.disabled = wrap.scrollLeft < 8; r.disabled = max - wrap.scrollLeft < 8;
  }
  wrap.addEventListener('scroll', panUI, { passive: true }); addEventListener('resize', panUI);
  const panBy = (dir) => wrap.scrollBy({ left: dir * Math.max(BW * 2, Math.floor(((wrap.clientWidth - COLS[0][1]) * 0.8) / BW) * BW), behavior: 'smooth' });
  $('#panl').addEventListener('click', () => panBy(-1)); $('#panr').addEventListener('click', () => panBy(1));
  let drag = null, dragged = false;
  wrap.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('button,a,input,label') || wrap.scrollWidth <= wrap.clientWidth) return; drag = { x: e.clientX, left: wrap.scrollLeft, id: e.pointerId, on: false }; });
  wrap.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return; const dx = e.clientX - drag.x;
    if (!drag.on) { if (Math.abs(dx) < 6) return; drag.on = true; dragged = true; wrap.setPointerCapture(drag.id); wrap.classList.add('panning'); }
    wrap.scrollLeft = drag.left - dx;
  });
  const dragEnd = (e) => { if (!drag || e.pointerId !== drag.id) return; if (drag.on) { wrap.classList.remove('panning'); setTimeout(() => { dragged = false; }, 0); } drag = null; };
  wrap.addEventListener('pointerup', dragEnd); wrap.addEventListener('pointercancel', dragEnd);
  wrap.addEventListener('click', (e) => { if (dragged) { dragged = false; e.stopPropagation(); e.preventDefault(); } }, true);
  // The dock's height sets where the heading rail sticks.
  { const dock = $('#dock'), set = () => document.documentElement.style.setProperty('--dock-h', `${dock.offsetHeight}px`); set(); if (window.ResizeObserver) new ResizeObserver(set).observe(dock); }
  // Keyboard: up and down move through games (and follow with the panel when it is open), left and right move through the books, Enter opens, Esc closes, / searches.
  document.addEventListener('keydown', (e) => {
    const typing = e.target.matches?.('input, textarea, select');
    if (e.key === 'Escape') { if (typing) e.target.blur(); if (st.open) closeGame(); else pop(null); return; }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') { e.preventDefault(); $('#q').focus(); return; }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !phone.matches) { e.preventDefault(); panBy(e.key === 'ArrowLeft' ? -1 : 1); return; }
    const rows = [...document.querySelectorAll('#grid tbody tr[data-gid], #cards [data-gid]')];
    if (!rows.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'j' || e.key === 'k') {
      e.preventDefault();
      const i = rows.findIndex((r) => r.dataset.gid === st.focus), n = e.key === 'ArrowDown' || e.key === 'j' ? Math.min(rows.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1);
      st.focus = rows[n].dataset.gid; for (const r of rows) r.classList.toggle('focus', r === rows[n]);
      rows[n].scrollIntoView({ block: 'nearest' });
      if (st.open) openGame(st.focus);
    } else if (e.key === 'Enter' && st.focus) { e.preventDefault(); openGame(st.focus); }
  });
  phone.addEventListener('change', () => { if (st.open) $('#scrim').hidden = !phone.matches; });

  $('#markets').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.market = b.dataset.m; localStorage.setItem('board.m', JSON.stringify(st.market)); tabs(); render(); });
  // Sorting lives in the headings: click one to sort by it, again to reverse it, a third time to go back to start time.
  $('#headrow').addEventListener('click', (e) => { const b = e.target.closest('[data-sort]'); if (b) sortBy(b.dataset.sort); });
  $('#sortsel').addEventListener('change', (e) => { const k = e.target.value; if (!k) return; st.sort = { k, d: k === 'time' ? 1 : -1 }; localStorage.setItem('board.sort', JSON.stringify(st.sort)); render(); });
  $('#show').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.show = st.show === b.dataset.f ? 'all' : b.dataset.f; tabs(); render(); });
  $('#colist').addEventListener('change', () => { st.hide = [...document.querySelectorAll('#colist input:not(:checked)')].map((i) => i.value); localStorage.setItem('board.cols', JSON.stringify(st.hide)); render(); });
  $('#density').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.dense = b.dataset.d === '1'; localStorage.setItem('board.dense', JSON.stringify(st.dense)); tabs(); render(); });
  $('#base').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.base = b.dataset.b; localStorage.setItem('board.base', JSON.stringify(st.base)); tabs(); render(); });
  $('#q').addEventListener('input', (e) => { st.q = e.target.value; render(); });
  phone.addEventListener('change', render);
  addEventListener('hashchange', () => { const before = st.sport; readHash(); if (st.sport !== before) { closeGame(); connect(); } });
  setInterval(() => { if (st.data && Date.now() - st.gotAt > 40e3) $('#status').textContent = `No update for ${ago(Date.now() - st.gotAt)}; reconnecting…`; }, 5000);
  readHash(); tabs(); connect();
})();
