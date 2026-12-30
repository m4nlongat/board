// The bet slip and the small parts every page shares: the book badge, the strip of recent results and the price button.
// A page only renders `data-slip` on a price; this file does the rest. The slip is kept on this device, asks every book
// for its price on each bet in it, and saves bets to the Bets page. It never places a bet at a book.
(() => {
  'use strict';
  const BOOKS = window.TB_BOOKS || {}, root = document.documentElement;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: the slip lasts for this visit */ } };
  const phone = matchMedia('(max-width:760px)');
  const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches || root.classList.contains('ux-still');

  /* ---------- numbers ---------- */
  const dec = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
  const american = (d) => (d >= 2 ? Math.round((d - 1) * 100) : -Math.round(100 / (d - 1)));
  const am = (a) => (a == null || !Number.isFinite(a) ? '\u2013' : a > 0 ? `+${a}` : `\u2212${Math.abs(a)}`);
  const usd = (v) => `$${v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  const evPct = (p, odds) => (p > 0 && p < 1 ? (p * dec(odds) - 1) * 100 : null);

  /* ---------- shared parts ---------- */
  const bookName = (bk, name) => name || BOOKS[bk]?.n || bk;
  function initials(bk, name) {
    const b = BOOKS[bk]; if (b?.i) return b.i;
    const w = bookName(bk, name).replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean);
    return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)).toUpperCase();
  }
  const ink = (hex) => { const n = parseInt(hex.slice(1), 16), l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; return l > 0.62 ? '#0A0B0F' : '#fff'; };
  function badge(bk, name) {
    const c = BOOKS[bk]?.c || '#4A5160', t = initials(bk, name);
    return `<i class="bdg${t.length > 2 ? ' l' : ''}" style="--b:${c};--bi:${ink(c)}" title="${esc(bookName(bk, name))}" aria-hidden="true">${esc(t)}</i>`;
  }
  // Results come newest first; a game the feed has no number for is skipped, never counted as a miss.
  function rate(vals, line, side, n = 10) {
    const v = (vals || []).filter((x) => x != null).slice(0, n), r = v.map((x) => (x === line ? 0 : (x > line) === (side !== 'under') ? 1 : -1));
    return { n: r.length, hit: r.filter((x) => x > 0).length, push: r.filter((x) => x === 0).length, r };
  }
  function strip(vals, line, side, n = 10) {
    const s = rate(vals, line, side, n); if (!s.n) return '';
    return `<span class="hs" role="img" aria-label="Hit ${s.hit} of the last ${s.n} games">${[...s.r].reverse().map((x) => `<i class="${x > 0 ? 'w' : x < 0 ? 'l' : 'p'}"></i>`).join('')}</span>`;
  }

  /* ---------- what is in the slip ---------- */
  const KEY = 'tb.slip', keyOf = (b) => [b.sport, b.gid, b.mkt, b.side, b.who || '', b.stat || ''].join('|');
  const saneNum = (x) => (Number.isFinite(x) ? x : null);
  const clean = (b) => (b && b.sport && b.gid != null && b.mkt && b.side && Number.isFinite(b.odds) ? { sport: b.sport, gid: String(b.gid), mkt: b.mkt, side: b.side, line: saneNum(b.line), odds: b.odds, book: b.book, bookName: b.bookName || null, label: String(b.label || '').slice(0, 80), matchup: String(b.matchup || '').slice(0, 60), start: b.start || null, who: b.who || null, stat: b.stat || null, name: b.name || null, p: b.p > 0 && b.p < 1 ? b.p : null, pAt: b.pAt || Date.now(), stake: b.stake ?? null } : null);
  let doc = load(KEY, {}); if (!Array.isArray(doc.items)) doc = { items: [], mode: 'single' };
  doc.items = doc.items.map(clean).filter(Boolean);
  const books = new Map();   // key -> every book's price at the bet's number, best first; null while loading
  const keep = () => { save(KEY, { items: doc.items, mode: doc.mode, pstake: doc.pstake, pbook: doc.pbook }); dispatchEvent(new CustomEvent('tb:slip')); };
  const lastStake = () => { const n = Number(load('tb.stake', 25)); return n > 0 ? n : 25; };
  const find = (b) => doc.items.find((x) => keyOf(x) === keyOf(b));
  const same = (a, b) => a && b && keyOf(a) === keyOf(b) && a.book === b.book && a.line === (saneNum(b.line));
  const upcoming = (b) => !b.start || Date.parse(b.start) > Date.now();

  function toggle(raw, from) {
    const b = clean(raw); if (!b) return; const had = find(b);
    if (same(had, b)) return remove(keyOf(b));
    if (had) { Object.assign(had, b, { stake: had.stake }); books.delete(keyOf(b)); }
    else { b.stake = lastStake(); doc.items.push(b); if (doc.items.length > 12) doc.items.shift(); }
    navigator.vibrate?.(8); keep(); fly(from, b); draw(); refresh([find(b)]);
  }
  function remove(k) {
    const i = doc.items.findIndex((x) => keyOf(x) === k); if (i < 0) return; const [gone] = doc.items.splice(i, 1);
    keep(); draw(); say(`Removed ${gone.label}`, () => { doc.items.splice(i, 0, gone); keep(); draw(); });
  }

  /* ---------- prices from every book ---------- */
  async function quotesFor(b) {
    if (b.mkt === 'prop') {
      const j = await get(`/api/props/${b.sport}/${encodeURIComponent(b.gid)}`), r = j?.rows?.find((x) => x.who === b.who && x.stat === b.stat); if (!r) return [];
      return r.books.filter((x) => x[1] === b.line && !x[7]).map((x) => ({ book: x[0], name: j.names?.[x[0]], odds: b.side === 'over' ? x[2] : x[3] })).filter((q) => q.odds != null);
    }
    const j = await get(`/api/edges/market?${new URLSearchParams({ sport: b.sport, game: b.gid, market: b.mkt, side: b.side })}`);
    return (j?.quotes || []).filter((q) => !q.suspect && (b.mkt === 'ml' || q.line === b.line)).map((q) => ({ book: q.book, name: q.name, odds: q.odds }));
  }
  const flying = new Map();
  function get(url) { if (!flying.has(url)) flying.set(url, fetch(url).then((r) => (r.ok ? r.json() : r.status === 404 ? null : Promise.reject(r.status))).finally(() => setTimeout(() => flying.delete(url), 1500))); return flying.get(url); }
  async function refresh(list = doc.items) {
    await Promise.all(list.filter(Boolean).map(async (b) => {
      let q; try { q = await quotesFor(b); } catch { return; }
      if (!doc.items.includes(b)) return;
      q = q.sort((a, c) => dec(c.odds) - dec(a.odds)); books.set(keyOf(b), q);
      const mine = q.find((x) => x.book === b.book); b.gone = !mine;
      if (mine && mine.odds !== b.odds) { b.was = b.odds; b.odds = mine.odds; }
    }));
    keep(); draw();
  }

  /* ---------- the parlay ---------- */
  function parlay() {
    const L = doc.items; if (L.length < 2) return { why: 'Add another bet to make a parlay.' };
    if (new Set(L.map((b) => b.sport)).size > 1) return { why: 'These are from different sports. Bets are saved one sport at a time, so track them as singles.' };
    if (new Set(L.map((b) => b.gid)).size < L.length) return { why: 'Two of these are from the same game. Each book sets its own same-game price, so multiplying would be wrong.' };
    // A parlay goes in at one book: only books that price every leg at these numbers count.
    const per = L.map((b) => books.get(keyOf(b))); if (per.some((q) => !q)) return { loading: true, odds: null, books: [] };
    const all = per[0].map((q) => q.book).filter((bk) => per.every((Q) => Q.some((q) => q.book === bk)))
      .map((bk) => { const d = per.reduce((a, Q) => a * dec(Q.find((q) => q.book === bk).odds), 1); return { book: bk, name: per[0].find((q) => q.book === bk).name, d, odds: american(d) }; }).sort((a, b) => b.d - a.d);
    if (!all.length) return { why: 'No single book has all of these at these numbers. Change a line, or track them as singles.' };
    const pick = all.find((x) => x.book === doc.pbook) || all[0], ps = L.map(fairOf);
    return { books: all, pick, ev: ps.every(Boolean) ? (ps.reduce((a, p) => a * p, 1) * pick.d - 1) * 100 : null };
  }
  // The fair chance came from the page the price was tapped on. After 20 minutes it is too old to call an edge.
  const fairOf = (b) => (b.p && Date.now() - b.pAt < 20 * 60e3 ? b.p : null);

  /* ---------- the pieces on screen ---------- */
  const X = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  const el = document.createElement('div'); el.id = 'slipRoot';
  el.innerHTML = `<button type="button" id="slipPill" hidden aria-controls="slip" aria-expanded="false"><b class="sl-n">0</b><span class="sl-pt">Bet slip</span><span class="sl-pw"></span></button>
<div id="slipScrim"></div>
<section id="slip" role="dialog" aria-label="Bet slip" inert>
<header class="sl-h"><i class="sl-grab" aria-hidden="true"></i><h2>Bet slip</h2><div class="sl-mode" role="group" aria-label="Bet type"><button type="button" data-mode="single">Singles</button><button type="button" data-mode="parlay">Parlay</button></div><button type="button" class="sl-x" data-sl="close" aria-label="Close bet slip">${X}</button></header>
<div class="sl-list"></div><div class="sl-par"></div>
<footer class="sl-f"><p class="sl-tot"></p><button type="button" class="sl-go" data-sl="track"></button><p class="sl-fine">Saves to your Bets page. Place it at the book yourself.</p></footer></section>
<div id="slipToast" role="status" hidden></div>`;
  const $ = (s) => el.querySelector(s), pill = $('#slipPill'), sheet = $('#slip'), list = $('.sl-list'), scrim = $('#slipScrim'), toastEl = $('#slipToast');
  let open = false, busy = false, note = '';
  const set = (n, h) => { if (n && n._h !== h) { n._h = h; n.innerHTML = h; return true; } return false; };
  const MK = { s: 'Spread', t: 'Total', ml: 'Moneyline' }, SP = { nfl: 'NFL', ncaaf: 'NCAAF', nhl: 'NHL', mlb: 'MLB' };
  const when = (b) => { const t = Date.parse(b.start || ''); if (!Number.isFinite(t)) return ''; return t < Date.now() ? 'started' : new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); };
  const evTag = (v) => (v == null ? '' : `<em class="${v > 0 ? 'up' : 'dn'}" title="Average return if the fair price is right">${v > 0 ? '+' : '\u2212'}${Math.abs(v).toFixed(1)}%</em>`);
  const tile = (q, on, top, attr) => `<button type="button" class="sl-bk${on ? ' on' : ''}${top ? ' top' : ''}" ${attr}="${esc(q.book)}" aria-pressed="${on}" aria-label="${esc(bookName(q.book, q.name))} ${am(q.odds)}${top ? ', best price' : ''}">${badge(q.book, q.name)}<b>${am(q.odds)}</b></button>`;
  const CHIPS = [10, 25, 50, 100], stakeRow = (v) => `<label class="sl-st"><span>$</span><input inputmode="decimal" maxlength="7" value="${v ?? ''}" placeholder="0" aria-label="Stake"></label><div class="sl-ch">${CHIPS.map((c) => `<button type="button" data-amt="${c}">$${c}</button>`).join('')}</div><p class="sl-win"></p>`;

  function card(b) {
    const k = keyOf(b), n = document.createElement('article'); n.className = 'sl-c'; n.dataset.k = k;
    n.innerHTML = `<div class="sl-top"></div><div class="sl-bks" role="group" aria-label="Book"></div><div class="sl-row">${stakeRow(b.stake)}</div>`; return n;
  }
  function paint(n, b) {
    const q = books.get(keyOf(b)), best = q?.[0], less = best && !b.gone && best.book !== b.book && dec(best.odds) > dec(b.odds) ? best : null, url = BOOKS[b.book]?.u;
    set(n.querySelector('.sl-top'), `<div class="sl-l"><b>${esc(b.label)}</b><small>${esc([b.mkt === 'prop' ? SP[b.sport] : `${SP[b.sport]} ${MK[b.mkt] || ''}`, b.matchup, when(b)].filter(Boolean).join(' \u00b7 '))}</small></div><div class="sl-pr"><b>${am(b.odds)}</b>${evTag(evPct(fairOf(b), b.odds))}</div><button type="button" class="sl-rm" data-rm aria-label="Remove ${esc(b.label)}">${X}</button><p class="sl-at">${badge(b.book, b.bookName)}<span>${esc(bookName(b.book, b.bookName))}</span>${b.gone ? '<i class="sl-warn">no longer has this number</i>' : b.was != null && b.was !== b.odds ? `<i>was ${am(b.was)}</i>` : ''}${less ? `<button type="button" class="sl-up" data-bk="${esc(less.book)}">${am(less.odds)} at ${esc(bookName(less.book, less.name))}</button>` : url ? `<a href="${esc(url)}" target="_blank" rel="noopener">Open book</a>` : ''}</p>`);
    set(n.querySelector('.sl-bks'), !q ? '<span class="sl-sk"></span><span class="sl-sk"></span><span class="sl-sk"></span><span class="sl-sk"></span>' : q.length > 1 ? q.slice(0, 14).map((x) => tile(x, x.book === b.book, x.odds === best.odds, 'data-bk')).join('') : '');
    n.classList.toggle('gone', !!b.gone); n.classList.toggle('late', !upcoming(b));
  }
  const winOf = (stake, odds) => (stake > 0 ? stake * (dec(odds) - 1) : 0);
  function nums() {   // everything that follows a stake, without touching the field being typed in
    const par = doc.mode === 'parlay' ? parlay() : null; let risk = 0, win = 0, n = 0;
    for (const c of list.children) { const b = doc.items.find((x) => keyOf(x) === c.dataset.k); if (!b) continue; const w = winOf(b.stake, b.odds); set(c.querySelector('.sl-win'), b.stake > 0 ? `to win <b>${usd(w)}</b>` : 'no stake'); for (const x of c.querySelectorAll('[data-amt]')) x.classList.toggle('on', +x.dataset.amt === b.stake); if (!par && b.stake > 0) { risk += b.stake; win += w; n++; } }
    if (par?.pick) { const s = doc.pstake; const w = winOf(s, par.pick.odds); set($('.sl-par .sl-win'), s > 0 ? `to win <b>${usd(w)}</b>` : 'no stake'); for (const x of el.querySelectorAll('.sl-par [data-amt]')) x.classList.toggle('on', +x.dataset.amt === s); if (s > 0) { risk = s; win = w; n = 1; } }
    set($('.sl-tot'), note ? `<span class="sl-err">${esc(note)}</span>` : n ? `<span>Risk <b>${usd(risk)}</b></span><span>To win <b class="up">${usd(win)}</b></span>` : '');
    const go = $('.sl-go'); go.disabled = busy || !n; set(go, busy ? 'Saving\u2026' : par ? (par.pick ? `Track ${doc.items.length}-leg parlay` : 'Track parlay') : `Track ${n || ''} ${n === 1 ? 'bet' : 'bets'}`);
    set($('.sl-pw'), n ? `${usd(risk)} to win ${usd(win)}` : '');
  }
  function drawParlay() {
    const box = $('.sl-par'); if (doc.mode !== 'parlay' || !doc.items.length) { box.hidden = true; return; } box.hidden = false; const P = parlay();
    if (!box.querySelector('.sl-row')) box.innerHTML = `<div class="sl-ptop"></div><div class="sl-bks" role="group" aria-label="Book for the parlay"></div><div class="sl-row">${stakeRow(doc.pstake ?? lastStake())}</div>`;
    if (doc.pstake == null) doc.pstake = lastStake();
    set(box.querySelector('.sl-ptop'), P.why ? `<p>${esc(P.why)}</p>` : P.loading ? '<p>Asking every book\u2026</p>' : `<div class="sl-l"><b>${doc.items.length}-leg parlay</b><small>${esc(bookName(P.pick.book, P.pick.name))}${P.books[0].book === P.pick.book ? ', best of ' : ', one of '}${P.books.length} book${P.books.length > 1 ? 's' : ''} with every leg</small></div><div class="sl-pr"><b>${am(P.pick.odds)}</b>${evTag(P.ev)}</div>`);
    set(box.querySelector('.sl-bks'), P.books ? P.books.slice(0, 14).map((x, i) => tile(x, x.book === P.pick.book, i === 0, 'data-pbk')).join('') : '');
    box.querySelector('.sl-row').hidden = !P.pick;
  }
  let shownN = 0;
  function draw() {
    const n = doc.items.length, had = new Map([...list.children].map((c) => [c.dataset.k, c])); let prev = null;
    list.querySelector('.sl-none')?.remove();
    for (const b of doc.items) { const k = keyOf(b); let c = had.get(k); had.delete(k); const fresh = !c; if (fresh) c = card(b); paint(c, b); const at = prev ? prev.nextSibling : list.firstChild; if (c !== at) list.insertBefore(c, at); if (fresh && open && !still()) c.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }); prev = c; }
    for (const c of had.values()) c.remove();
    if (!n) list.innerHTML = '<div class="sl-none"><b>Your slip is empty</b><p>Tap any price on Odds, Edges or Props. Every book\u2019s price for that bet lands here.</p><a href="/bets#add">Already placed it? Add it from a picture</a></div>';
    sheet.classList.toggle('par', doc.mode === 'parlay'); for (const m of el.querySelectorAll('[data-mode]')) m.setAttribute('aria-pressed', String(m.dataset.mode === doc.mode));
    $('.sl-mode').hidden = n < 2; $('.sl-f').hidden = !n; drawParlay(); nums();
    set(pill.querySelector('.sl-n'), String(n)); pill.hidden = !n || (open && !phone.matches);
    root.classList.toggle('has-slip', n > 0);
    if (n > shownN && !still()) pill.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' }); shownN = n;
    sync();
  }
  // Light up every price on the page that is in the slip, and take the page's newer fair chance when it has one.
  function sync(scope = document) {
    for (const n of scope.querySelectorAll('[data-slip]')) { let b; try { b = JSON.parse(n.dataset.slip); } catch { continue; } const it = doc.items.length ? find(b) : null, on = same(it, b); if (n.getAttribute('aria-pressed') !== String(on)) n.setAttribute('aria-pressed', String(on)); if (it && b.p > 0 && it.line === saneNum(b.line)) { it.p = b.p; it.pAt = Date.now(); } }
  }
  let queued = false; const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; sync(); }); };

  /* ---------- open, close, drag ---------- */
  let back = null, timer = 0;
  function show(on, from) {
    if (on === open) return; open = on; el.classList.toggle('open', on); root.classList.toggle('sl-open', on && phone.matches); sheet.inert = !on; sheet.style.transform = ''; pill.setAttribute('aria-expanded', String(on));
    sheet.setAttribute('aria-modal', String(phone.matches)); note = ''; draw();
    if (on) { back = from || document.activeElement; refresh(); loop(); if (phone.matches) $('[data-sl=close]').focus({ preventScroll: true }); } else { clearTimeout(timer); back?.isConnected && back.focus?.({ preventScroll: true }); }
  }
  function loop() { clearTimeout(timer); timer = setTimeout(async () => { if (open && !document.hidden) await refresh(); if (open) loop(); }, 20_000); }
  let drag = null;
  $('.sl-h').addEventListener('pointerdown', (e) => { if (!phone.matches || e.target.closest('button')) return; drag = { y: e.clientY, t: e.timeStamp, d: 0 }; e.currentTarget.setPointerCapture(e.pointerId); sheet.classList.add('drag'); });
  $('.sl-h').addEventListener('pointermove', (e) => { if (!drag) return; drag.d = Math.max(0, e.clientY - drag.y); sheet.style.transform = `translateY(${drag.d}px)`; scrim.style.opacity = String(Math.max(0, 1 - drag.d / 420)); });
  const drop = (e) => { if (!drag) return; const v = drag.d / Math.max(1, e.timeStamp - drag.t), shut = drag.d > 110 || (drag.d > 24 && v > 0.6); drag = null; sheet.classList.remove('drag'); sheet.style.transform = ''; scrim.style.opacity = ''; if (shut) show(false); };
  for (const n of ['pointerup', 'pointercancel']) $('.sl-h').addEventListener(n, drop);

  // A tapped price travels to the pill, so it is clear where it went.
  function fly(from, b) {
    if (!from || still() || open || !from.getBoundingClientRect) return; const a = from.getBoundingClientRect(); pill.hidden = false; const z = pill.getBoundingClientRect(); if (!a.width || !z.width) return;
    const g = document.createElement('span'); g.className = 'sl-fly'; g.textContent = am(b.odds); el.append(g); const w = g.offsetWidth, h = g.offsetHeight, x0 = a.left + a.width / 2 - w / 2, y0 = a.top + a.height / 2 - h / 2, x1 = z.left + 22 - w / 2, y1 = z.top + z.height / 2 - h / 2;
    g.animate([{ transform: `translate(${x0}px,${y0}px) scale(1)`, opacity: 1 }, { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 26 + Math.abs(y1 - y0) * 0.35}px) scale(1.06)`, opacity: 1, offset: 0.45 }, { transform: `translate(${x1}px,${y1}px) scale(.45)`, opacity: 0.2 }], { duration: 420, easing: 'cubic-bezier(.4,.1,.3,1)' }).finished.finally(() => g.remove());
  }
  let toastT = 0, undo = null;
  function say(text, back2, link) { undo = back2 || null; toastEl.innerHTML = `<span>${esc(text)}</span>${back2 ? '<button type="button" data-sl="undo">Undo</button>' : ''}${link || ''}`; toastEl.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, 5000); }

  /* ---------- saving ---------- */
  const leg = (b, book, odds) => ({ gid: b.gid, mkt: b.mkt, side: b.side, line: b.line, odds, book, label: b.label, matchup: b.matchup, start: b.start, ...(b.p > 0 && b.p < 1 ? { p: b.p } : {}), ...(b.mkt === 'prop' ? { who: b.who, stat: b.stat, name: b.name } : {}) });
  const post = (sport, body) => fetch(`/${sport}/api/bets`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not save that bet.'); });
  async function track() {
    if (busy) return; busy = true; note = ''; nums(); let done = 0, last = 0;
    try {
      if (doc.mode === 'parlay') { const P = parlay(); if (!P.pick || !(doc.pstake > 0)) return; await post(doc.items[0].sport, { stake: doc.pstake, odds: P.pick.odds, book: P.pick.book, legs: doc.items.map((b) => leg(b, P.pick.book, books.get(keyOf(b)).find((q) => q.book === P.pick.book).odds)) }); last = doc.pstake; done = 1; doc.items = []; doc.mode = 'single'; }
      else for (const b of doc.items.filter((x) => x.stake > 0)) { await post(b.sport, { stake: b.stake, odds: b.odds, book: b.book, legs: [leg(b, b.book, b.odds)] }); last = b.stake; done++; doc.items = doc.items.filter((x) => x !== b); }
    } catch (err) { note = err.message === 'Failed to fetch' ? 'No connection. Nothing was lost; try again.' : err.message; }
    finally { busy = false; if (last) save('tb.stake', last); keep(); }
    if (done) { navigator.vibrate?.([8, 40, 12]); if (!doc.items.length) show(false); say(done === 1 ? 'Bet tracked' : `${done} bets tracked`, null, '<a href="/bets">See your bets</a>'); dispatchEvent(new CustomEvent('tb:tracked')); }
    draw();
  }

  /* ---------- events ---------- */
  const amount = (s) => { const v = Number(String(s).replace(/[^0-9.]/g, '')); return v > 0 ? Math.min(1e6, Math.round(v * 100) / 100) : null; };
  const itemOf = (n) => doc.items.find((x) => keyOf(x) === n.closest('.sl-c')?.dataset.k);
  document.addEventListener('click', (e) => {
    const n = e.target.closest?.('[data-slip]'); if (!n) return; e.preventDefault(); e.stopPropagation(); let b; try { b = JSON.parse(n.dataset.slip); } catch { return; } toggle(b, n);
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); show(false); } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-slip]:not(button)')) { e.preventDefault(); e.stopPropagation(); e.target.click(); } }, true);
  el.addEventListener('click', (e) => {
    const t = e.target, d = t.closest('button'); if (t === scrim) return show(false); if (!d) return;
    if (d === pill) return show(true, pill); if (d.dataset.sl === 'close') return show(false); if (d.dataset.sl === 'track') return track();
    if (d.dataset.sl === 'undo') { undo?.(); undo = null; toastEl.hidden = true; return; }
    if (d.dataset.mode) { doc.mode = d.dataset.mode; note = ''; keep(); return draw(); }
    if (d.dataset.pbk) { doc.pbook = d.dataset.pbk; keep(); return draw(); }
    if ('rm' in d.dataset) return remove(d.closest('.sl-c').dataset.k);
    if (d.dataset.bk) { const b = itemOf(d), q = books.get(keyOf(b))?.find((x) => x.book === d.dataset.bk); if (q) { Object.assign(b, { book: q.book, bookName: q.name || null, odds: q.odds, gone: false }); delete b.was; navigator.vibrate?.(6); keep(); draw(); } return; }
    if (d.dataset.amt) { const v = +d.dataset.amt, b = itemOf(d); if (b) b.stake = v; else doc.pstake = v; d.closest('.sl-row').querySelector('input').value = v; save('tb.stake', v); keep(); nums(); }
  });
  el.addEventListener('input', (e) => { const v = amount(e.target.value), b = itemOf(e.target); if (b) b.stake = v; else doc.pstake = v ?? 0; keep(); nums(); });
  addEventListener('storage', (e) => { if (e.key === KEY) { const v = load(KEY, {}); doc = { mode: 'single', ...v, items: (v.items || []).map(clean).filter(Boolean) }; draw(); } });
  phone.addEventListener?.('change', () => { if (open) show(false); });

  function start() {
    document.body.append(el); draw();
    new MutationObserver((L) => { if (L.some((m) => !el.contains(m.target))) later(); }).observe(document.body, { childList: true, subtree: true });
  }
  window.TB = { badge, strip, rate, bookName, am, dec, evPct, usd, esc, attr: (b) => `data-slip="${esc(JSON.stringify(b))}"`, slip: { toggle, has: (b) => same(find(b), b), open: () => show(true), items: () => doc.items } };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
