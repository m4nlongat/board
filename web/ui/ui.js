// Shared behaviour for every page: the top bar, the theme button and the light effects.
// Prices flash only when a price on screen differs from the last one shown for the same bet: mark it data-px="key"
// data-v="line|odds" and it is watched. Numbers marked data-roll roll to their new value. Nothing here invents motion.
(() => {
  const root = document.documentElement, $ = (q, e = document) => e.querySelector(q);
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), still = () => calm.matches || root.classList.contains('ux-still');   // effects off: the device asks, or the bar's switch
  const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };
  const dec = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);

  /* ---------- lamps come up once per visit ---------- */
  try { if (!sessionStorage.getItem('ui.warm') && !still()) { sessionStorage.setItem('ui.warm', '1'); root.classList.add('ux-warm'); setTimeout(() => root.classList.remove('ux-warm'), 1700); } } catch { /* private mode */ }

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
  const show = (why = '') => { if (!sw) return; const on = !root.classList.contains('ux-still'); sw.setAttribute('aria-pressed', on); sw.title = why || `Light effects: ${on ? 'on' : 'off'}. Click to turn them ${on ? 'off' : 'on'}.`; };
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
        show('Light effects turned themselves off: this device was drawing them slowly. Click to turn them on.');
      };
      requestAnimationFrame(f);
    };
    const start = () => setTimeout(() => { if (!document.hidden && store('ui.fx') !== 'on' && !still()) measure(); }, 900);
    document.addEventListener('visibilitychange', () => { run++; if (!document.hidden) start(); });   // a hidden tab draws no frames: start over when it is back
    if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });
  })();
  if (bar && !$('#xsport')) { const lift = () => bar.classList.toggle('up', scrollY > 6); addEventListener('scroll', lift, { passive: true }); lift(); }
  addEventListener('pagereveal', (e) => { if (still()) e.viewTransition?.skipTransition(); });

  /* ---------- the board of lights ----------
     A field of small lamps sits behind every page, like the bulbs of a scoreboard. They brighten under the pointer, a
     ring of light runs through them from every press, and when a price really changes a spark flies from it to the lamp
     over the tab you are on. Two canvases: the field behind the page, sparks and rings above it. A frame is drawn only
     while something is moving; with effects off the field is a still pattern. */
  const fx = (() => {
    const off = { fire: () => false, wave() {}, ring() {} };
    if (!document.body || !window.CanvasRenderingContext2D) return off;
    const sky = document.createElement('div'); sky.id = 'ux-sky'; sky.innerHTML = '<i></i><i></i><i></i><i></i>';
    const led = document.createElement('canvas'), top = document.createElement('canvas'), base = document.createElement('canvas'); led.id = 'ux-led'; top.id = 'ux-fx';
    for (const c of [sky, led, top]) c.setAttribute('aria-hidden', 'true');
    document.body.prepend(sky, led); document.body.append(top);
    const g = led.getContext('2d'), f = top.getContext('2d'), bg = base.getContext('2d');
    const PITCH = 22, TAU = Math.PI * 2, waves = [], sparks = [], rings = [], ptr = { x: 0, y: 0, on: false };
    let W = 0, H = 0, D = 1, raf = 0, col = {};
    const css = (k, d) => getComputedStyle(root).getPropertyValue(k).trim() || d;
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
    function field() {   // the unlit lamps, drawn once and reused every frame
      bg.clearRect(0, 0, W, H);
      for (let y = PITCH / 2; y < H; y += PITCH) { bg.fillStyle = `rgb(${col.dot}/${(col.a * (1 - .5 * Math.min(1, y / (H * .85)))).toFixed(3)})`; for (let x = PITCH / 2; x < W; x += PITCH) bg.fillRect(x - 1, y - 1, 2, 2); }
    }
    function tone() { col = { dot: css('--ux-dot', '255 255 255'), a: +css('--ux-dot-a', '.07'), gold: css('--ux-spark', '255 196 60'), up: css('--ux-up', '48 209 123'), dn: css('--ux-dn', '255 69 58'), ln: css('--ux-ln', '92 157 255') }; if (W) { field(); kick(); } }
    function size() { D = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; for (const c of [led, top, base]) { c.width = W * D; c.height = H * D; } for (const x of [g, f, bg]) x.setTransform(D, 0, 0, D, 0, 0); field(); kick(); }
    const snap = (v) => Math.floor(v / PITCH) * PITCH + PITCH / 2;
    const dot = (x, y, a, c, r) => { if (a < .03) return; g.fillStyle = `rgb(${c}/${Math.min(1, a).toFixed(3)})`; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
    function frame(now) {
      raf = 0; let live = false; const calmNow = still();
      g.clearRect(0, 0, W, H); g.drawImage(base, 0, 0, W, H); f.clearRect(0, 0, W, H);
      if (calmNow) { waves.length = sparks.length = rings.length = 0; return; }
      if (ptr.on) { const R = 150; for (let y = snap(ptr.y - R); y <= ptr.y + R; y += PITCH) for (let x = snap(ptr.x - R); x <= ptr.x + R; x += PITCH) { const d = Math.hypot(x - ptr.x, y - ptr.y); if (d < R) { const k = (1 - d / R) ** 2; dot(x, y, k * .8, col.gold, 1 + k * 1.3); } } }
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i], t = (now - w.t0) / w.dur; if (t >= 1) { waves.splice(i, 1); continue; } live = true; if (t < 0) continue;
        const r = w.R * (1 - (1 - t) ** 2.2), fade = (1 - t) ** 1.3 * w.a, B = w.band;
        for (let y = Math.max(PITCH / 2, snap(w.y - r - B)); y <= Math.min(H, w.y + r + B); y += PITCH) for (let x = Math.max(PITCH / 2, snap(w.x - r - B)); x <= Math.min(W, w.x + r + B); x += PITCH) { const k = 1 - Math.abs(Math.hypot(x - w.x, y - w.y) - r) / B; if (k > 0) dot(x, y, k * fade, w.c, 1 + k * 1.2); }
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const q = rings[i], t = (now - q.t0) / q.dur; if (t >= 1) { rings.splice(i, 1); continue; } live = true; if (t < 0) continue;
        f.strokeStyle = `rgb(${q.c}/${((1 - t) * q.a).toFixed(3)})`; f.lineWidth = 2 - t; f.beginPath(); f.arc(q.x, q.y, 5 + (q.r - 5) * (1 - (1 - t) ** 3), 0, TAU); f.stroke();
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i], t = (now - s.t0) / s.dur; if (t >= 1) { sparks.splice(i, 1); s.done?.(); continue; } live = true; if (t < 0) continue;
        const e = t * t * (3 - 2 * t);
        for (let k = 13; k >= 0; k--) {   // tail first, bright head last
          const u = Math.max(0, e - k * .02), v = 1 - u, x = v * v * s.x + 2 * v * u * s.cx + u * u * s.x1, y = v * v * s.y + 2 * v * u * s.cy + u * u * s.y1, a = 1 - k / 14;
          f.shadowColor = k ? 'transparent' : `rgb(${s.c})`; f.shadowBlur = k ? 0 : 16; f.fillStyle = k ? `rgb(${s.c}/${(a * .8).toFixed(3)})` : '#fff'; f.beginPath(); f.arc(x, y, .6 + 2.4 * a, 0, TAU); f.fill();
        }
        f.shadowBlur = 0;
      }
      if (live) kick();
    }
    const wave = (x, y, c = col.gold, R = 200, a = .8, dur = 850, band = 30, delay = 0) => { if (still() || waves.length > 16) return; waves.push({ x, y, c, R, a, dur, band, t0: performance.now() + delay }); kick(); };
    const ring = (x, y, c = col.gold, r = 26, a = .6, dur = 520, delay = 0) => { if (still() || rings.length > 40) return; rings.push({ x, y, c, r, a, dur, t0: performance.now() + delay }); kick(); };
    function lamp() { const m = bar && ($('.tbn-m', bar)?.parentElement || $('.tbn-b', bar)); if (!m) return { x: W / 2, y: -24 }; const r = m.getBoundingClientRect(); return { x: r.x + r.width / 2, y: Math.max(-24, r.y + 2) }; }
    // Real changes only: called with the elements whose price just changed. A ring where each happened, a spark from the first few.
    function fire(list) {
      if (still() || document.hidden) return false;
      const seenAt = list.map(([el, dir]) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, c: col[dir] || col.ln, ok: r.width > 0 && r.bottom > 60 && r.top < H && r.right > 0 && r.left < W }; }).filter((p) => p.ok);
      if (!seenAt.length) return false; const L = lamp(), t = performance.now();
      seenAt.slice(0, 14).forEach((p, i) => ring(p.x, p.y, p.c, 30, .75, 640, i * 35));
      seenAt.slice(0, 6).forEach((p, i) => { const dx = L.x - p.x, dy = L.y - p.y, n = Math.hypot(dx, dy) || 1, bend = (i % 2 ? 1 : -1) * Math.min(170, n * .3);
        sparks.push({ x: p.x, y: p.y, x1: L.x, y1: L.y, cx: p.x + dx / 2 - dy / n * bend, cy: p.y + dy / 2 + dx / n * bend, c: p.c, t0: t + 140 + i * 75, dur: 600 + Math.min(520, n * .5), done: i ? null : () => { beat(); wave(L.x, Math.max(0, L.y), col.gold, 170, .7, 800); } }); });
      kick(); return true;
    }
    tone(); size(); addEventListener('resize', size);
    new MutationObserver(tone).observe(root, { attributes: true, attributeFilter: ['data-theme', 'class'] }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', tone);
    if (matchMedia('(hover: hover)').matches) {
      document.addEventListener('pointermove', (e) => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = true; kick(); }, { passive: true });
      root.addEventListener('pointerleave', () => { ptr.on = false; kick(); });
    }
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('a,button,summary,select,label,[role=tab],[role=button],tr[data-gid],li[data-key]')) return; wave(e.clientX, e.clientY, col.gold, 190, .75, 800); ring(e.clientX, e.clientY, col.gold, 24, .45, 440); }, { passive: true });
    // arriving on a page: light runs out across the field from the lamp
    requestAnimationFrame(() => { const L = lamp(); wave(L.x, Math.max(0, L.y), col.gold, Math.hypot(W, H), .55, 1500, 90, 120); });
    return { fire, wave, ring };
  })();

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

  /* ---------- light follows the pointer across cards ---------- */
  if (matchMedia('(hover: hover)').matches) {
    const CARDS = '.game,.card,.gchip,.side,.pf,.op-card,.op-map-panel,.op-metrics>div,.mv,.row,.ref>div,.bchip,.tape a'; let on = null; const TILT = '.gchip,.pf,.op-metrics>div,.side,.bchip';   // small cards lean toward the pointer
    document.addEventListener('pointermove', (e) => {
      const el = e.target.closest?.(CARDS); if (on !== el) { on?.classList.remove('ux-gl', 'ux-tl'); on = el; el?.classList.add('ux-gl'); }
      if (!el) return; const r = el.getBoundingClientRect(), px = (e.clientX - r.x) / r.width, py = (e.clientY - r.y) / r.height; el.style.setProperty('--mx', `${e.clientX - r.x}px`); el.style.setProperty('--my', `${e.clientY - r.y}px`);
      if (el.matches(TILT) && !still()) { const A = Math.min(8, 1100 / r.width); el.classList.add('ux-tl'); el.style.setProperty('--rx', `${((.5 - py) * A).toFixed(2)}deg`); el.style.setProperty('--ry', `${((px - .5) * A).toFixed(2)}deg`); }
    }, { passive: true });
  }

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
