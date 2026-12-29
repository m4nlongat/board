// Shared behaviour for every page: the top bar, the theme button and motion.
// Prices flash only when a price on screen differs from the last one shown for the same bet: mark it data-px="key"
// data-v="line|odds" and it is watched. Numbers marked data-roll roll to their new value. Nothing here invents motion.
(() => {
  const root = document.documentElement, $ = (q, e = document) => e.querySelector(q);
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), still = () => calm.matches || root.classList.contains('ux-still');   // effects off: the device asks, or the bar's switch
  const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };
  const dec = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);

  /* ---------- top bar: remember the sport, so tabs keep it ---------- */
  const bar = $('#tbn'), SP = /^(nfl|ncaaf|mlb|nhl)$/;
  function links() {
    const on = bar.dataset.page, h = location.hash.slice(1).split(/[/?&]/)[0];
    const cur = bar.dataset.sport || ((on === 'odds' || on === 'props') && SP.test(h) ? h : null);
    if (cur) store('ui.sport', cur);
    const s = cur || (SP.test(store('ui.sport')) ? store('ui.sport') : null) || 'nfl';
    $('[data-t=board]', bar).href = `/${s}/`; $('.tbn-b', bar).href = `/board#${s}`;
    $('[data-t=performance]', bar).href = `/performance/${s}`;
    $('[data-t=odds]', bar).href = `/board#${s}`; $('[data-t=props]', bar).href = `/props#${s}`;
  }
  /* ---------- More menu: closes on a click outside it and on Escape ---------- */
  const more = bar && $('.tbn-more', bar);
  if (more) {
    document.addEventListener('click', (e) => { if (more.open && !more.contains(e.target)) more.open = false; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && more.open) { more.open = false; $('summary', more).focus(); } });
  }
  /* ---------- classic boards: drop the book columns that have no price in any game on the slate ---------- */
  if (!document.documentElement.classList.contains('ui') && window.MutationObserver) {
    const st = document.head.appendChild(document.createElement('style')); let was = '', due = 0;
    const sweep = () => {
      due = 0; const sel = [];
      for (const cls of ['bt', 'nb-table']) {
        const T = [...document.querySelectorAll(`table.${cls}`)].filter((t) => t.tHead && t.tHead.rows[0]); if (!T.length) continue;
        const H = [...T[0].tHead.rows[0].cells], n = H.length, from = H.findIndex((c) => c.classList.contains('tbx-spl')) + 1;
        const R = T.flatMap((t) => [...t.tBodies].flatMap((b) => [...b.rows]));
        if (!from || !R.length || T.some((t) => t.tHead.rows[0].cells.length !== n) || R.some((r) => r.cells.length !== n)) continue;
        const gone = []; for (let i = from; i < n; i++) if (R.every((r) => !/\d/.test(r.cells[i].textContent))) gone.push(`table.${cls} tr>:nth-child(${i + 1})`);
        if (gone.length < n - from) sel.push(...gone);   // a slate with no prices at all keeps its grid
      }
      const css = sel.length ? sel.join(',') + '{display:none}' : '';
      if (css !== was) st.textContent = was = css;
    };
    new MutationObserver(() => { if (!due) due = requestAnimationFrame(sweep); }).observe(document.body, { childList: true, subtree: true, characterData: true });
    sweep();
  }
  /* ---------- theme ---------- */
  const ICON = {
    auto: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor"/></svg>',
    light: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg>',
    dark: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M13.4 10.2A5.8 5.8 0 0 1 5.8 2.6a5.8 5.8 0 1 0 7.6 7.6z"/></svg>',
  };
  const btn = bar && $('#uiTheme', bar), T = window.tbTheme;
  function paint() {
    const t = T.get(); btn.innerHTML = ICON[t]; btn.title = `Theme: ${t === 'auto' ? 'automatic (follows your device)' : t}. Click to change.`; btn.setAttribute('aria-label', `Theme: ${t === 'auto' ? 'automatic' : t}. Press to change.`);
    const m = $('meta[name=theme-color]'); if (m) m.content = getComputedStyle(root).backgroundColor;
  }
  function turn() {
    const old = $('#xsport #themeBtn'), now = T.get();     // a classic board keeps its own copy of the theme, so press its button
    if (old) old.click(); else T.set(now === 'auto' ? 'dark' : now === 'dark' ? 'light' : 'auto');
  }
  if (bar) {
    links(); addEventListener('hashchange', links);
    if (T) {
      paint(); setTimeout(paint, 400);
      btn.addEventListener('click', () => {
        const r = btn.getBoundingClientRect(); root.style.setProperty('--ix', `${r.x + r.width / 2}px`); root.style.setProperty('--iy', `${r.y + r.height / 2}px`);
        const done = () => setTimeout(paint, 30);
        if (!document.startViewTransition || still()) { turn(); return done(); }
        root.classList.add('ux-vt'); const v = document.startViewTransition(turn); v.finished.finally(() => root.classList.remove('ux-vt')); v.ready.catch(() => {}); done();
      });
      addEventListener('storage', (e) => { if (e.key === 'tb.theme' && !$('#xsport')) { T.apply(T.get()); paint(); } });
    }
  }

  /* ---------- effects switch, and the bar lifting off the page once you scroll ---------- */
  const sw = bar && $('#uiFx', bar);
  const show = (why = '') => { if (!sw) return; const on = !root.classList.contains('ux-still'); sw.setAttribute('aria-pressed', on); sw.title = why || `Motion: ${on ? 'on' : 'off'}. Click to turn it ${on ? 'off' : 'on'}.`; };
  if (sw) { sw.addEventListener('click', () => { const on = root.classList.toggle('ux-still'); store('ui.fx', on ? 'off' : 'on'); show(); }); show(); }
  /* A device that cannot draw the effects smoothly turns them off itself. Once the page has settled, frames are counted for a second and a half
     while the tab is in view; fewer than 20 a second means the lights cost more than they give. It holds for this visit (other tabs start calm),
     and turning the switch on afterwards is the user's word: it is not measured again. */
  (() => {
    if (store('ui.fx') === 'on' || still()) return;
    let run = 0;
    const measure = () => {
      const me = ++run; let n = 0, t0 = 0;
      const f = (t) => {
        if (me !== run || document.hidden || still()) return;
        if (!t0) t0 = t; n++;
        if (t - t0 < 1500) return requestAnimationFrame(f);
        if (n * 1000 / (t - t0) >= 20) return;
        root.classList.add('ux-still'); try { sessionStorage.setItem('ui.fx.slow', '1'); } catch { /* private mode */ }
        show('Motion turned itself off: this device was drawing it slowly. Click to turn it on.');
      };
      requestAnimationFrame(f);
    };
    const start = () => setTimeout(() => { if (!document.hidden && store('ui.fx') !== 'on' && !still()) measure(); }, 900);
    document.addEventListener('visibilitychange', () => { run++; if (!document.hidden) start(); });   // a hidden tab draws no frames: start over when it is back
    if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });
  })();
  if (bar && !$('#xsport')) { const lift = () => bar.classList.toggle('up', scrollY > 6); addEventListener('scroll', lift, { passive: true }); lift(); }
  addEventListener('pagereveal', (e) => { if (still()) e.viewTransition?.skipTransition(); });

  // Pages may ask for a flourish; the site answers with none. A changed price flashes in place and that is all.
  const fx = { fire: () => false, wave() {}, ring() {} };

  /* ---------- rolling digits ---------- */
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  function rollHTML(a, b, down) {
    a = String(a); b = String(b); const n = Math.max(a.length, b.length), A = a.padStart(n), B = b.padStart(n); let h = '', k = 0;
    for (let i = 0; i < n; i++) h += A[i] === B[i] ? `<span>${esc(B[i])}</span>` : `<span class="ux-dg" style="--i:${k++}"><span class="o" aria-hidden="true">${esc(A[i])}</span><span class="n">${esc(B[i])}</span></span>`;
    return `<span class="ux-roll${down ? ' down' : ''}">${h}</span>`;
  }

  /* ---------- price flashes ---------- */
  const LIFE = 2600, seen = new Map(); let beatT = 0;
  function beat() { if (!bar || still() || Date.now() - beatT < 700) return; beatT = Date.now(); bar.classList.remove('beat'); void bar.offsetWidth; bar.classList.add('beat'); }
  function scan(box) {
    const now = Date.now(), hit = []; let moved = 0;
    for (const el of box.querySelectorAll('[data-px]')) {
      if (el.classList.contains('ux-f')) continue;
      const k = el.dataset.px, v = el.dataset.v, tx = $('[data-o]', el) || $('.od', el) || el, to = tx.textContent, s = seen.get(k);
      if (!s) { seen.set(k, { v, tx: to }); continue; }
      if (s.v !== v) {
        const [l0, o0] = s.v.split('|'), [l1, o1] = v.split('|');
        s.dir = l0 !== l1 ? 'ln' : dec(+o1) > dec(+o0) ? 'up' : 'dn'; s.v = v; s.at = now; s.from = s.tx; moved++;
        // The effect is as big as the move. A price that wobbles by a cent gets a quiet tint; a new number, or half a point of chance, gets the full flash and a spark.
        s.big = l0 !== l1 || !(Math.abs(100 / dec(+o1) - 100 / dec(+o0)) < 0.5); if (s.big) hit.push([el, s.dir]);
      }
      s.tx = to; const age = s.at ? now - s.at : LIFE; if (age >= LIFE) continue;
      el.classList.add('ux-f', s.dir); el.classList.toggle('sm', !s.big); el.style.setProperty('--ux-t', `${-age}ms`);
      if (s.from !== to) tx.innerHTML = rollHTML(s.from, to, s.dir === 'dn');
      setTimeout(() => { if (!el.isConnected) return; el.classList.remove('ux-f', 'sm', s.dir); if ($('.ux-roll', tx)) tx.textContent = to; }, LIFE - age);
    }
    if (hit.length && !fx.fire(hit)) beat();   // sparks carry the news to the lamp; off screen, the lamp just brightens
    return moved;
  }
  const watch = (box) => { if (!box) return; let q = false; new MutationObserver(() => { if (q) return; q = true; queueMicrotask(() => { q = false; scan(box); }); }).observe(box, { childList: true, subtree: true }); scan(box); };

  /* ---------- numbers that roll when the page writes a new one ---------- */
  function rolls(el) {
    let last = el.textContent, t = 0; const o = new MutationObserver(() => {
      const v = el.textContent; if (v === last || !v) return; const from = last; last = v; if (still() || document.hidden) return;
      o.disconnect(); clearTimeout(t); const num = (x) => parseFloat(x.replace(/[^\d.-]/g, '')); el.innerHTML = rollHTML(/\d/.test(from) ? from : '', v, num(v) < num(from));
      t = setTimeout(() => { o.disconnect(); el.textContent = last; o.observe(el, OPT); }, 1100); o.observe(el, OPT);
      o.takeRecords();
    }), OPT = { childList: true, characterData: true, subtree: true }; o.observe(el, OPT);
  }

  /* ---------- first arrival: rows step in, bars grow ---------- */
  const EASE = 'cubic-bezier(.2,.8,.2,1)';
  function enter(items) {
    if (still()) return;
    items.slice(0, 16).forEach((el, i) => {
      el.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: i * 28, easing: EASE, fill: 'backwards' });
      for (const b of el.querySelectorAll('.v i, .strip .rng')) b.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: 700, delay: 140 + i * 28, easing: EASE, fill: 'backwards' });
    });
  }
  function arrive(box, q) { if (!box) return; const go = () => { const l = [...box.querySelectorAll(q)]; if (l.length) { o.disconnect(); enter(l); } }; const o = new MutationObserver(go); o.observe(box, { childList: true, subtree: true }); go(); }

  /* ---------- the pill in a segmented control slides ---------- */
  const ON = '.on,[aria-pressed=true],[aria-selected=true]';
  document.addEventListener('click', (e) => {
    const seg = e.target.closest?.('.seg'); if (!seg || still() || !root.classList.contains('ui')) return; const a = $(ON, seg)?.getBoundingClientRect(); if (!a) return;
    requestAnimationFrame(() => { const n = $(ON, seg); if (!n) return; const b = n.getBoundingClientRect(); if (Math.abs(a.x - b.x) < 1 || !b.width) return; n.animate([{ transform: `translateX(${a.x - b.x}px) scaleX(${a.width / b.width})`, transformOrigin: '0 50%' }, { transform: 'none', transformOrigin: '0 50%' }], { duration: 300, easing: EASE, pseudoElement: '::before' }); });
  }, true);

  /* ---------- a curve draws itself when a new player opens ---------- */
  function draw(svg) {
    if (still() || !svg) return;
    for (const p of svg.querySelectorAll('path.line')) { const n = p.getTotalLength(); p.animate([{ strokeDasharray: `${n} ${n}`, strokeDashoffset: n }, { strokeDasharray: `${n} ${n}`, strokeDashoffset: 0 }], { duration: 760, easing: 'cubic-bezier(.4,0,.2,1)' }); }
    for (const p of svg.querySelectorAll('.area,.hot')) p.animate([{ opacity: 0 }, { opacity: 0, offset: .35 }, { opacity: 1 }], { duration: 900 });
  }

  // The captured boards mark a changed price themselves (class "tick"); give those the same ring and spark.
  if ($('#xsport')) new MutationObserver((ms) => { const hit = []; for (const m of ms) if (m.target.classList.contains('tick') && !/\btick\b/.test(m.oldValue || '')) hit.push([m.target, m.target.classList.contains('best') ? 'up' : 'ln']); if (hit.length && !fx.fire(hit)) beat(); }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });

  window.UI = { watch, scan, rollHTML, draw, enter, fx };
  if (root.classList.contains('ui')) {
    for (const q of ['#grid', '#cards', '#dbody', '#list', '#sheet', '#detail', '#games', '#op-list']) { const b = $(q); if (b) watch(b); }
    arrive($('#grid'), 'tbody tr[data-gid]'); arrive($('#cards'), '.card'); arrive($('#list'), 'li[data-key]'); arrive($('#games'), '.game,.gchip'); arrive($('#sheet'), '.pr,.so'); arrive($('#op-list'), '.op-card'); arrive($('.acct #content'), '.card');
  }
  document.querySelectorAll('[data-roll]').forEach(rolls);
})();
