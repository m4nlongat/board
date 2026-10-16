/* /_board/linesboard.js */
'use strict';
/* THE.BOARD shared, loaded by all four boards: LinesBoard, the "Openers and closes" panel of a game sheet.

   One row per book. A dumbbell chart shows where each book OPENED (hollow ring, neutral) and where it is NOW or
   CLOSED (filled amber; a diamond once the close is frozen at kickoff), on one shared axis, so a steam move across
   the market reads at a glance. Summary tiles give the market's median open, now/close and the biggest mover. The
   same numbers sit in a table under the chart (the accessible view, and the exact prices). Market tabs switch
   spread / total / moneyline; "Expand" opens the panel full screen because there are many books.

   Data (built by each board from the server's `reference` + its current books):
     LinesBoard.html(id, { markets: { s|t|ml: { label, rows: [{ key, name, open, now, close }] } }, home, away })
     where open/now/close = { line, price, pHome?, at? } (line: home spread or total; ml uses pHome, the no-vig
     home win chance, as the axis value).
   Classic script; also exports for node tests. */
(function (root) {
  const MINUS = '−';
  const state = { market: null, wide: false, view: 'books', range: 7, book: null };
  // Readable names when a board has not loaded its book list yet.
  const NAMES = { pin: 'Pinnacle', ps3838: 'PS3838', dk: 'DraftKings', fd: 'FanDuel', mgm: 'BetMGM', czr: 'Caesars', circa: 'Circa', sp: 'South Point',
    wg: 'Westgate', wynn: 'Wynn', stn: 'Station', bovada: 'Bovada', betonline: 'BetOnline', betrivers: 'BetRivers', fanatics: 'Fanatics', hardrock: 'Hard Rock', thescore: 'theScore' };
  const nameOf = (r) => (r.name && r.name !== r.key ? r.name : NAMES[r.key] || String(r.key || r.name || '').toUpperCase());
  const store = new Map();
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const odds = (o) => (o == null || !Number.isFinite(o) ? '' : o === 100 ? 'EV' : o > 0 ? `+${o}` : `${MINUS}${Math.abs(o)}`);
  const pts = (v) => (v == null ? '' : v === 0 ? 'PK' : `${v > 0 ? '+' : MINUS}${Math.abs(v)}`);
  const pct = (p) => (p == null ? '' : `${Math.round(p * 1000) / 10}%`);
  const median = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const when = (t) => { const x = Date.parse(t); return Number.isFinite(x) ? new Date(x).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
  const prob = (a) => (a < 0 ? -a / (100 - a) : 100 / (100 + a));
  // No-vig home win chance from a moneyline pair [home, away].
  function noVig(prices) {
    if (!Array.isArray(prices) || !prices.every((p) => Number.isFinite(p) && Math.abs(p) >= 100)) return null;
    const h = prob(prices[0]), a = prob(prices[1]); return h / (h + a);
  }
  const axisValue = (m, q) => (!q ? null : m === 'ml' ? (Number.isFinite(q.pHome) ? q.pHome * 100 : null) : Number.isFinite(q.line) ? q.line : null);
  function label(m, q, home) {
    if (!q) return '—';
    if (m === 'ml') return `${odds(q.price)}${Number.isFinite(q.pHome) ? ` <small>${pct(q.pHome)}</small>` : ''}`;
    if (m === 's') return `${esc(home)} ${pts(q.line)} <small>${odds(q.price)}</small>`;
    return `${q.line ?? ''} <small>o ${odds(q.price)}</small>`;
  }
  function niceTicks(lo, hi, n = 5) {
    const span = hi - lo || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => span / s <= n) || 10 * mag;
    const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
    return out;
  }

  // The model's own number on the same axis (data.model: { s: home spread, t: total, ml: home win chance 0-1 }).
  const modelValue = (m, model) => { const v = model && model[m]; return !Number.isFinite(v) ? null : m === 'ml' ? v * 100 : v; };
  const modelText = (m, v, home) => (v == null ? '' : m === 'ml' ? `${Math.round(v * 10) / 10}%` : m === 's' ? `${home} ${pts(Math.round(v * 10) / 10)}` : String(Math.round(v * 10) / 10));
  function chart(m, rows, home, away, W = 720, left = 120, cls = 'lb-svg', model = null) {
    const mv = modelValue(m, model);
    const vals = rows.flatMap((r) => [axisValue(m, r.open), axisValue(m, r.now), axisValue(m, r.close)]).concat(mv == null ? [] : [mv]).filter(Number.isFinite);
    if (!vals.length) return '';
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max((hi - lo) * 0.08, m === 'ml' ? 1 : 0.5); lo -= pad; hi += pad;
    const rowH = 30, top = 28, right = W < 500 ? 14 : 24, H = top + rows.length * rowH + 8 + (mv == null ? 0 : 24);
    const x = (v) => left + (v - lo) / (hi - lo) * (W - left - right);
    const ticks = niceTicks(lo, hi, W < 500 ? 4 : 5);
    const fmt = (v) => (m === 'ml' ? `${v}%` : m === 's' ? pts(v) : String(v));
    const grid = ticks.map((t) => `<line class="lb-grid" x1="${x(t)}" x2="${x(t)}" y1="${top - 6}" y2="${H - 8}"/><text class="lb-tick" x="${x(t)}" y="${top - 12}" text-anchor="middle">${esc(fmt(t))}</text>`).join('');
    const body = rows.map((r, i) => {
      const y = top + i * rowH + rowH / 2;
      const o = axisValue(m, r.open), n = axisValue(m, r.now), c = axisValue(m, r.close), end = Number.isFinite(c) ? c : n;
      const tip = `${r.name}: opened ${stripTags(label(m, r.open, home))}${r.open?.at ? ` (${when(r.open.at)})` : ''}` +
        `${r.now ? `, now ${stripTags(label(m, r.now, home))}` : ''}${r.close ? `, closed ${stripTags(label(m, r.close, home))}` : ''}`;
      const seg = Number.isFinite(o) && Number.isFinite(end) && o !== end ? `<line class="lb-seg" x1="${x(o)}" x2="${x(end)}" y1="${y}" y2="${y}"/>` : '';
      const ring = Number.isFinite(o) ? `<circle class="lb-open" cx="${x(o)}" cy="${y}" r="5"/>` : '';
      const now = Number.isFinite(n) && Number.isFinite(c) && n !== c ? `<circle class="lb-now2" cx="${x(n)}" cy="${y}" r="3.5"/>` : '';
      const endMark = !Number.isFinite(end) ? '' : Number.isFinite(c)
        ? `<rect class="lb-close" x="${x(c) - 5}" y="${y - 5}" width="10" height="10" rx="1.5" transform="rotate(45 ${x(c)} ${y})"/>`
        : `<circle class="lb-now" cx="${x(n)}" cy="${y}" r="5.5"/>`;
      const same = Number.isFinite(o) && Number.isFinite(end) && o === end ? `<circle class="lb-same" cx="${x(o)}" cy="${y}" r="8.5"/>` : '';
      return `<g class="lb-row"><title>${esc(tip)}</title><rect class="lb-hit" x="0" y="${y - rowH / 2}" width="${W}" height="${rowH}"/>` +
        `<text class="lb-book" x="${left - 10}" y="${y + 4}" text-anchor="end">${esc(r.name)}</text>${seg}${ring}${now}${endMark}${same}</g>`;
    }).join('');
    const axisName = m === 'ml' ? `${esc(home)} win chance (no vig)` : m === 's' ? `${esc(home)} spread` : 'Total points';
    // the model: a blue line down the chart at its fair number, labelled, so every book reads against it
    const mline = mv == null ? '' : `<g class="lb-model"><title>${esc(`Model (mine): ${modelText(m, mv, home)}. An estimate, not a price.`)}</title><line x1="${x(mv)}" x2="${x(mv)}" y1="${top - 4}" y2="${H - 22}"/><rect x="${x(mv) - 44}" y="${H - 20}" width="88" height="18" rx="9"/><text x="${x(mv)}" y="${H - 7.5}" text-anchor="middle">Model ${esc(modelText(m, mv, '').trim())}</text></g>`;
    return `<svg class="${cls}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${axisName}: each book's opener and latest number${mv == null ? '' : ', and the model at ' + esc(modelText(m, mv, home))}">${grid}${mline}${body}</svg>`;
  }
  // A move in words: spreads say which side the number moved toward, totals up/down, moneylines the home win chance.
  function moveText(m, d, home, away) {
    if (d == null) return '';
    if (Math.abs(d) < 1e-9) return 'No move';
    const n = Math.abs(Math.round(d * 10) / 10);
    if (m === 's') return `${n} toward ${d > 0 ? away : home}`;
    if (m === 't') return `${d > 0 ? 'Up' : 'Down'} ${n}`;
    return `${home} ${d > 0 ? '+' : MINUS}${n} pts`;
  }
  const stripTags = (h) => String(h).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

  // Timeline: every book's number over time as a step line (neutral), the market median (ink) and one chosen book
  // (amber). Values: the home spread, the total, or the home moneyline's implied win chance (vig included).
  function series(m, d, rows) {
    const H = d.history || {}, out = [];
    for (const r of rows) {
      const pts = (H[r.key] && H[r.key][m]) || [];
      const v = (p) => (m === 'ml' ? (Math.abs(p[2]) >= 100 ? prob(p[2]) * 100 : null) : p[1]);
      const list = pts.map((p) => [p[0], v(p)]).filter((p) => Number.isFinite(p[1]));
      if (list.length) out.push({ key: r.key, name: r.name, pts: list });
    }
    return out;
  }
  function timeline(m, d, rows, W, cls) {
    const S = series(m, d, rows); if (!S.length) return '';
    const end = Math.min(Date.now(), Number.isFinite(d.start) ? d.start : Infinity);
    const first = Math.min(...S.map((x) => x.pts[0][0]));
    const from = state.range ? Math.max(first, end - state.range * 86400e3) : first;
    if (!(end > from)) return '';
    // value of a series at time t (last change at or before t)
    const at = (x, t) => { let v = null; for (const p of x.pts) { if (p[0] <= t) v = p[1]; else break; } return v; };
    const clip = (x) => { const inside = x.pts.filter((p) => p[0] > from && p[0] <= end); const v0 = at(x, from); return (v0 == null ? inside : [[from, v0], ...inside]).concat([[end, at(x, end)]]).filter((p) => p[1] != null); };
    const lines = S.map((x) => ({ ...x, c: clip(x) })).filter((x) => x.c.length);
    // The median on an even grid (240 steps), so quick back-and-forth juice flips at one book do not draw as noise.
    const times = Array.from({ length: 241 }, (_, i) => from + (end - from) * i / 240);
    const med = times.map((t) => [t, median(lines.map((x) => at({ pts: x.c }, t)))]).filter((p) => p[1] != null)
      .filter((p, i, a) => i === 0 || i === a.length - 1 || p[1] !== a[i - 1][1]);
    const vals = lines.flatMap((x) => x.c.map((p) => p[1])); let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max((hi - lo) * 0.1, m === 'ml' ? 1 : 0.5); lo -= pad; hi += pad;
    const H = W < 500 ? 220 : W > 1000 ? 380 : 280, L = W < 500 ? 40 : 56, R = 16, T = 14, B = 26;
    const x = (t) => L + (t - from) / (end - from) * (W - L - R), y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);
    const step = (c) => c.map((p, i) => (i ? `H${x(p[0]).toFixed(1)}V${y(p[1]).toFixed(1)}` : `M${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`)).join('');
    const fmt = (v) => (m === 'ml' ? `${v}%` : m === 's' ? pts(v) : String(v));
    const yt = niceTicks(lo, hi, 4).map((v) => `<line class="lb-grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="lb-tick" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${esc(fmt(v))}</text>`).join('');
    const span = end - from, dayMs = 86400e3, stepDays = span > 60 * dayMs ? 14 : span > 20 * dayMs ? 7 : span > 6 * dayMs ? 2 : 1;
    const xt = []; for (let t = Math.ceil(from / dayMs) * dayMs; t <= end; t += stepDays * dayMs) xt.push(t);
    const xl = xt.slice(0, W < 500 ? 4 : 10).map((t) => `<text class="lb-tick" x="${x(t)}" y="${H - 6}" text-anchor="middle">${esc(new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }))}</text>`).join('');
    const pick = lines.find((z) => z.key === state.book) || null;
    const ctx = lines.filter((z) => z !== pick).map((z) => `<path class="lb-tl-ctx" d="${step(z.c)}"><title>${esc(z.name)}</title></path>`).join('');
    const mline = med.length > 1 ? `<path class="lb-tl-med" d="${step(med)}"><title>Market median</title></path>` : '';
    const sel = pick ? `<path class="lb-tl-pick" d="${step(pick.c)}"><title>${esc(pick.name)}</title></path>${pick.c.filter((p, i, a) => i > 0 && i < a.length - 1 && p[1] !== a[i - 1][1]).map((p) => `<circle class="lb-tl-dot" cx="${x(p[0])}" cy="${y(p[1])}" r="3"><title>${esc(pick.name)} ${esc(fmt(Math.round(p[1] * 10) / 10))} · ${esc(when(new Date(p[0]).toISOString()))}</title></circle>`).join('')}` : '';
    const label = m === 'ml' ? `${esc(d.home)} win chance (implied, with vig)` : m === 's' ? `${esc(d.home)} spread` : 'Total points';
    return `<svg class="${cls}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label} over time for every book">${yt}${xl}${ctx}${mline}${sel}</svg>`;
  }
  function timelineBlock(m, d, rows) {
    const S = series(m, d, rows);
    if (!S.length) return '<p class="lb-empty">No line history saved for this game yet. It fills in as the books are read.</p>';
    if (state.book && !S.some((x) => x.key === state.book)) state.book = null;
    const chips = S.map((x) => `<button type="button" class="lb-chip" data-lb-b="${esc(x.key)}" aria-pressed="${x.key === state.book}">${esc(x.name)}</button>`).join('');
    const ranges = [[1, '24 h'], [3, '3 days'], [7, '7 days'], [0, 'All']].map(([v, l]) => `<button type="button" class="lb-tab" data-lb-r="${v}" aria-pressed="${state.range === v}">${l}</button>`).join('');
    const legend = `<div class="lb-legend"><span><svg width="18" height="10" aria-hidden="true"><line class="lb-tl-med" x1="1" x2="17" y1="5" y2="5"/></svg>Market median</span>${state.book ? `<span><svg width="18" height="10" aria-hidden="true"><line class="lb-tl-pick" x1="1" x2="17" y1="5" y2="5"/></svg>${esc(S.find((x) => x.key === state.book)?.name || '')}</span>` : ''}<span><svg width="18" height="10" aria-hidden="true"><line class="lb-tl-ctx" x1="1" x2="17" y1="5" y2="5"/></svg>Each book</span>${modelValue(m, d.model) != null ? '<span><svg width="14" height="14" aria-hidden="true"><line class="lb-model-key" x1="7" x2="7" y1="1" y2="13"/></svg>Model (mine)</span>' : ''}</div>`;
    return `<div class="lb-tlctl"><div class="lb-tabs" role="group" aria-label="Time range">${ranges}</div><div class="lb-chips" role="group" aria-label="Highlight a book">${chips}</div></div>${legend}` +
      `<div class="lb-chart">${timeline(m, d, rows, 720, 'lb-svg')}${timeline(m, d, rows, 360, 'lb-svg lb-svg-n')}${timeline(m, d, rows, 1200, 'lb-svg lb-svg-w')}</div>`;
  }

  function tiles(m, rows, home, away, model = null) {
    const med = (k) => median(rows.map((r) => axisValue(m, r[k])));
    const o = med('open'), n = med('now'), c = med('close');
    const fmt = (v) => (v == null ? '—' : m === 'ml' ? `${Math.round(v * 10) / 10}%` : m === 's' ? `${esc(home)} ${pts(Math.round(v * 2) / 2)}` : String(Math.round(v * 2) / 2));
    const movers = rows.map((r) => { const a = axisValue(m, r.open), b = axisValue(m, r.close) ?? axisValue(m, r.now); return Number.isFinite(a) && Number.isFinite(b) ? { r, d: b - a } : null; }).filter(Boolean).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    const top = movers[0];
    const moveTxt = top && Math.abs(top.d) > 1e-9 ? `${esc(top.r.name)} <small>${esc(moveText(m, top.d, home, away))}</small>` : 'No moves';
    const t = (k, v, sub) => `<div class="lb-tile"><div class="lb-k">${k}</div><div class="lb-v">${v}</div>${sub ? `<div class="lb-s">${sub}</div>` : ''}</div>`;
    const mv = modelValue(m, model), cur = c ?? n;
    const gap = mv != null && cur != null ? (m === 's' ? `${Math.abs(Math.round((mv - cur) * 10) / 10)} pts from the market` : m === 't' ? `${Math.abs(Math.round((mv - cur) * 10) / 10)} pts ${mv > cur ? 'over' : 'under'} the market` : `${Math.abs(Math.round((mv - cur) * 10) / 10)} pts vs the market`) : 'an estimate, not a price';
    const modelTile = mv == null ? '' : `<div class="lb-tile lb-tile-model"><div class="lb-k">Model <span>mine</span></div><div class="lb-v">${esc(modelText(m, mv, home))}</div><div class="lb-s">${esc(gap)}</div></div>`;
    return `<div class="lb-tiles${modelTile ? ' has-model' : ''}">${t('Market opened', fmt(o), 'median of the books')}${t(c != null ? 'Market closed' : 'Market now', fmt(c ?? n), c != null ? 'last price before kickoff' : 'median of the books')}${modelTile}${t('Biggest mover', moveTxt, 'open to latest')}${t('Books', String(rows.length), '')}</div>`;
  }

  function table(m, rows, home, away) {
    const body = rows.map((r) => {
      const a = axisValue(m, r.open), b = axisValue(m, r.close) ?? axisValue(m, r.now);
      const d = Number.isFinite(a) && Number.isFinite(b) ? b - a : null;
      const mv = d == null ? '' : Math.abs(d) < 1e-9 ? '—' : esc(moveText(m, d, home, away));
      return `<tr><th scope="row">${esc(r.name)}</th><td class="num">${label(m, r.open, home)}</td><td class="lb-when">${esc(when(r.open?.at))}</td><td class="num">${r.now ? label(m, r.now, home) : '—'}</td><td class="num">${r.close ? label(m, r.close, home) : '—'}</td><td class="num">${mv}</td></tr>`;
    }).join('');
    return `<div class="lb-tablewrap"><table class="lb-table"><thead><tr><th scope="col">Book</th><th scope="col">Opened</th><th scope="col">Posted</th><th scope="col">Now</th><th scope="col">Closed</th><th scope="col">Move</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function inner(id) {
    const d = store.get(id); if (!d) return '';
    const keys = Object.keys(d.markets).filter((k) => ['s', 't', 'ml'].includes(k) && d.markets[k]?.rows?.length);   // the board's own order: MLB/NHL lead with moneyline
    if (!keys.length) return '';
    const m = keys.includes(state.market) ? state.market : keys[0];
    const rows = d.markets[m].rows.slice().sort((a, b) => (axisValue(m, a.open) ?? Infinity) - (axisValue(m, b.open) ?? Infinity));
    const tabs = keys.map((k) => `<button type="button" class="lb-tab" data-lb-m="${k}" aria-pressed="${k === m}">${esc(d.markets[k].label)}</button>`).join('');
    const hasHist = !!(d.history && Object.keys(d.history).length);
    if (!hasHist) state.view = 'books';
    const views = hasHist ? `<div class="lb-tabs" role="group" aria-label="View"><button type="button" class="lb-tab" data-lb-v="books" aria-pressed="${state.view === 'books'}">By book</button><button type="button" class="lb-tab" data-lb-v="time" aria-pressed="${state.view === 'time'}">Over time</button></div>` : '';
    const legend = `<div class="lb-legend"><span><svg width="14" height="14" aria-hidden="true"><circle class="lb-open" cx="7" cy="7" r="5"/></svg>Opened</span><span><svg width="14" height="14" aria-hidden="true"><circle class="lb-now" cx="7" cy="7" r="5.5"/></svg>Now</span><span><svg width="14" height="14" aria-hidden="true"><rect class="lb-close" x="2" y="2" width="10" height="10" rx="1.5" transform="rotate(45 7 7)"/></svg>Closed (last price before kickoff)</span>${modelValue(m, d.model) != null ? '<span><svg width="14" height="14" aria-hidden="true"><line class="lb-model-key" x1="7" x2="7" y1="1" y2="13"/></svg>Model (mine)</span>' : ''}</div>`;
    return `<div class="lb-head"><div><h3 class="lb-title">Openers and closes <span>${rows.length} books</span></h3><p class="lb-sub">Where every book opened, when it posted, and where it is now or closed.</p></div>` +
      `<div class="lb-ctl">${views}<div class="lb-tabs" role="group" aria-label="Market">${tabs}</div><button type="button" class="lb-wide" data-lb-wide aria-pressed="${state.wide}">${state.wide ? 'Close' : 'Expand'}</button></div></div>` +
      `${tiles(m, rows, d.home, d.away, d.model)}${state.view === 'time' ? timelineBlock(m, d, rows) + table(m, rows, d.home, d.away) : `${legend}<div class="lb-chart">${chart(m, rows, d.home, d.away, 720, 120, 'lb-svg', d.model)}${chart(m, rows, d.home, d.away, 360, 78, 'lb-svg lb-svg-n', d.model)}${chart(m, rows, d.home, d.away, 1200, 150, 'lb-svg lb-svg-w', d.model)}</div>${table(m, rows, d.home, d.away)}`}`;
  }

  function html(id, data) {
    for (const k of Object.keys(data.markets || {})) for (const r of data.markets[k].rows || []) r.name = nameOf(r);
    store.set(id, data);
    const body = inner(id);
    return body ? `<section class="lb${state.wide ? ' is-wide' : ''}" data-lb="${esc(id)}">${body}</section>` : '';
  }
  function repaint(el) { const id = el.getAttribute('data-lb'); el.classList.toggle('is-wide', state.wide); el.innerHTML = inner(id); document.body.classList.toggle('lb-lock', state.wide); }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      const t = e.target.closest && e.target.closest('[data-lb-m],[data-lb-wide],[data-lb-v],[data-lb-r],[data-lb-b]'); if (!t) return;
      const el = t.closest('[data-lb]'); if (!el) return;
      if (t.hasAttribute('data-lb-wide')) state.wide = !state.wide;
      else if (t.hasAttribute('data-lb-v')) state.view = t.getAttribute('data-lb-v');
      else if (t.hasAttribute('data-lb-r')) state.range = Number(t.getAttribute('data-lb-r'));
      else if (t.hasAttribute('data-lb-b')) { const b = t.getAttribute('data-lb-b'); state.book = state.book === b ? null : b; }
      else state.market = t.getAttribute('data-lb-m');
      repaint(el);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.wide) { state.wide = false; document.querySelectorAll('[data-lb]').forEach(repaint); } });
  }
  const api = { html, noVig, niceTicks, moveText, _state: state };
  root.LinesBoard = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* SheetNav: a game sheet you can move around in (NFL and NCAAF game sheets; any sheet with a .gs-h header and three or
   more .sub-h section headings). A sheet runs thousands of pixels, so:
     - a sticky "Jump to" bar of chips, one per section (VAS, Model, Injuries, Movement, Numbers, Books, ...), plus
       "Collapse all" / "Expand all";
     - every section heading folds its section (tap, Enter or Space), and the choice is remembered per sport on this
       device (localStorage tb_sheetFold);
     - the long reference sections start folded the first time (injury report text, Injury Matrix, public money, key
       numbers, first half and team totals); jumping to a folded section opens it.
   It works on the DOM the sheet already renders, and re-applies itself when the sheet repaints. */
(function (root) {
  const KEY = 'tb_sheetFold';
  const SHORT = { 'VAS': 'VAS', 'Model read': 'Model', 'Injury Matrix': 'Matrix', 'Injury report': 'Injuries', 'Line movement': 'Movement',
    'The numbers': 'Numbers', 'Every book': 'Books', 'Where the money is': 'Money', 'Key numbers': 'Keys', 'First half & team totals': '1st half',
    'Your bets here': 'Your bets', 'Openers and closes': 'Openers', 'Opener read': 'Opener', 'Why the line moved': 'Why it moved' };
  const SHUT_FIRST = new Set(['Injury report', 'Injury Matrix', 'Where the money is', 'Key numbers', 'First half & team totals']);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const titleOf = (h) => (h.classList.contains('vas-head') ? 'VAS' : String((h.firstChild && h.firstChild.nodeType === 3 ? h.firstChild.textContent : h.textContent) || '').trim());
  const shortOf = (t) => SHORT[t] || (t.length > 14 ? t.slice(0, 13) + '…' : t);
  const isOpen = (saved, title) => (Object.prototype.hasOwnProperty.call(saved, title) ? saved[title] !== false : !SHUT_FIRST.has(title));
  const api = { SHORT, SHUT_FIRST, shortOf, isOpen };
  root.SheetNav = api;
  if (typeof module !== 'undefined' && module.exports) { module.exports.SheetNav = api; }
  if (!root.document || !root.MutationObserver) return;
  const doc = root.document;
  const sport = () => ((root.location && root.location.pathname.match(/^\/(nfl|ncaaf|mlb|nhl)\//)) || [])[1] || 'board';
  const readAll = () => { try { const v = JSON.parse(root.localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
  const saved = () => { const v = readAll()[sport()]; return v && typeof v === 'object' ? v : {}; };
  const save = (m) => { try { const all = readAll(); all[sport()] = m; root.localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage blocked: folds last this visit */ } };

  function heads(body) { return [...body.querySelectorAll('.vas-panel > .vas-head, .sub-h')].filter((h) => titleOf(h)); }
  function apply(body) {
    if (!body) return;
    const nav0 = body.querySelector(':scope > .tb-jump');
    const hs = body.querySelector('.gs-h') ? heads(body) : [];
    if (hs.length < 3) { if (nav0) nav0.remove(); return; }
    const m = saved(), seen = new Set(), chips = [];
    let anyOpen = false;
    for (const h of hs) {
      const title = titleOf(h), open = isOpen(m, title);
      if (open) anyOpen = true;
      if (!h.classList.contains('tb-fold-h')) { h.classList.add('tb-fold-h'); h.setAttribute('role', 'button'); h.tabIndex = 0; }
      if (h.getAttribute('aria-expanded') !== String(open)) h.setAttribute('aria-expanded', String(open));
      if (h.dataset.tbFold !== title) h.dataset.tbFold = title;
      for (let n = h.nextElementSibling; n && !n.matches('.sub-h'); n = n.nextElementSibling) if (n.classList.contains('tb-fold-x') === open) n.classList.toggle('tb-fold-x', !open);
      if (!seen.has(title)) { seen.add(title); chips.push(`<button type="button" class="tb-jump-c${open ? '' : ' is-shut'}" data-tb-jump="${esc(title)}">${esc(shortOf(title))}</button>`); }
    }
    const html = chips.join('') + `<button type="button" class="tb-jump-c tb-jump-all" data-tb-all="${anyOpen ? 'shut' : 'open'}">${anyOpen ? 'Collapse all' : 'Expand all'}</button>`;
    let nav = nav0;
    if (!nav) {
      nav = doc.createElement('nav'); nav.className = 'tb-jump'; nav.setAttribute('aria-label', 'Jump to a section');
      const meta = body.querySelector(':scope > .gs-meta') || body.querySelector(':scope > .gs-h');
      if (meta) meta.after(nav); else body.prepend(nav);
    }
    if (nav.innerHTML !== html) nav.innerHTML = html;
  }
  function set(title, open) { const m = saved(); m[title] = open; save(m); }
  function headFor(body, title) { return heads(body).find((h) => titleOf(h) === title) || null; }

  let body = null, queued = false;
  const later = () => { if (queued) return; queued = true; (root.requestAnimationFrame || setTimeout)(() => { queued = false; apply(body); }); };
  const mo = new root.MutationObserver(later);
  function attach() {
    const b = doc.getElementById('dlgBody');
    if (!b || b === body) return !!b;
    body = b; mo.observe(b, { childList: true, subtree: true }); later(); return true;
  }
  if (!attach()) doc.addEventListener('DOMContentLoaded', attach, { once: true });

  function toggle(h) {
    const title = titleOf(h);
    set(title, h.getAttribute('aria-expanded') !== 'true');
    apply(body);
  }
  doc.addEventListener('click', (e) => {
    if (!body || !e.target.closest) return;
    const j = e.target.closest('[data-tb-jump]');
    if (j && body.contains(j)) {
      const title = j.dataset.tbJump;
      if (!isOpen(saved(), title)) { set(title, true); apply(body); }
      const h = headFor(body, title);
      if (h) h.scrollIntoView({ behavior: root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    const all = e.target.closest('[data-tb-all]');
    if (all && body.contains(all)) {
      const open = all.dataset.tbAll === 'open', m = saved();
      for (const h of heads(body)) m[titleOf(h)] = open;
      save(m); apply(body); return;
    }
    const h = e.target.closest('.tb-fold-h');
    // controls inside a heading (a market switch, a link) keep working; the rest of the heading folds
    if (h && body.contains(h) && !e.target.closest('button, a, input, select, label, summary')) toggle(h);
  });
  doc.addEventListener('keydown', (e) => {
    const h = e.target && e.target.classList && e.target.classList.contains('tb-fold-h') ? e.target : null;
    if (h && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(h); }
  });
})(typeof window !== 'undefined' ? window : globalThis);

/* BoardFX, on all four boards:
   1. Frozen columns. When a wide board (NFL/NCAAF .bt, MLB .odds-bt, NHL .nb-table) runs past FREEZE_AT pixels, the
      columns right after Matchup (Model, Open, Market; on NHL Model, Market, Best) freeze beside it, so the model and
      the market stay in view while you scroll across the books. Offsets come from the live column widths (a column
      focus mode hides counts as zero), re-measured whenever the board repaints or the window resizes.
   2. Model flash. When the model's number for a game changes (a new read, a line the model now prices), that number
      flashes once. Changing market, day or week is not a change; neither is a number appearing for the first time. */
(function (root) {
  const FREEZE_AT = 3000, FROZEN = 3;   // columns 2..4
  const TABLES = '.bt, .odds-bt, .nb-table';
  const MODEL = '.bt .px.mdl, .odds-bt .odds-px.mdl, .nb-table .px.mdl, .mdl-b b';
  const isNum = (t) => (/\d/.test(t) || /\bPK\b/.test(t)) && !/^[—–-]+$/.test(t.trim());   // PK (a pick'em) is a number too
  const api = { FREEZE_AT, FROZEN, isNum };
  root.BoardFX = api;
  if (typeof module !== 'undefined' && module.exports) module.exports.BoardFX = api;
  if (!root.document || !root.MutationObserver) return;
  const doc = root.document;

  function freeze() {
    for (const t of doc.querySelectorAll(TABLES)) {
      const head = t.tHead && t.tHead.rows[0];
      if (!head) continue;
      const on = t.scrollWidth > FREEZE_AT && head.cells.length > FROZEN + 2;
      if (t.classList.contains('tb-freeze') !== on) t.classList.toggle('tb-freeze', on);
      if (!on) continue;
      let left = 0;
      for (let i = 0; i <= FROZEN; i++) {
        const c = head.cells[i];
        if (i > 0) { const v = `${Math.round(left)}px`; if (t.style.getPropertyValue(`--fz${i + 1}`) !== v) t.style.setProperty(`--fz${i + 1}`, v); }
        left += c ? c.getBoundingClientRect().width : 0;
      }
    }
  }

  const seen = new Map();
  let primed = false;
  function flash() {
    const now = new Map();
    for (const el of doc.querySelectorAll(MODEL)) {
      const row = el.closest('[data-open],[data-odds-open],[data-game-row],[data-game-id],tr');
      if (!row) continue;
      const id = row.getAttribute('data-open') || row.getAttribute('data-odds-open') || row.getAttribute('data-game-row') || row.getAttribute('data-game-id') || row.querySelector('[data-open],[data-odds-open],[data-game]')?.getAttribute('data-open') || row.querySelector('[data-odds-open]')?.getAttribute('data-odds-open') || row.querySelector('[data-game]')?.getAttribute('data-game');
      if (!id) continue;
      const tbl = el.closest('table'), card = el.closest('.brd,.odds-brd,.card');
      const ctx = tbl ? tbl.querySelector('th.mdl-th')?.title || '' : (card && card.firstElementChild ? card.firstElementChild.textContent : '') + (el.closest('[title]')?.title || '');
      const idx = [...row.querySelectorAll(MODEL)].indexOf(el);
      const key = `${location.pathname}|${tbl ? 't' : 'p'}|${ctx}|${id}|${idx}`, text = el.textContent.trim();
      now.set(key, text);
      const was = seen.get(key);
      if (primed && was !== undefined && was !== text && isNum(was) && isNum(text)) {
        el.classList.remove('mdl-flash'); void el.offsetWidth; el.classList.add('mdl-flash');
        setTimeout(() => el.classList.remove('mdl-flash'), 1600);
      }
    }
    for (const [k, v] of now) seen.set(k, v);
    if (seen.size > 4000) { for (const k of [...seen.keys()].slice(0, seen.size - 3000)) seen.delete(k); }
    primed = true;
  }

  let queued = false;
  const run = () => { queued = false; try { freeze(); } catch { /* layout only */ } try { flash(); } catch { /* cosmetic */ } };
  const later = () => { if (queued) return; queued = true; (root.requestAnimationFrame || setTimeout)(run); };
  const start = () => { new root.MutationObserver(later).observe(doc.body, { childList: true, subtree: true, characterData: true }); root.addEventListener('resize', later); later(); };
  if (doc.body) start(); else doc.addEventListener('DOMContentLoaded', start, { once: true });
})(typeof window !== 'undefined' ? window : globalThis);

/* BoardGrid, on all four boards (the owner's reference: a strip of games across the top, sortable columns, heat pills):
   1. Game strip. One chip per game (both logos, day and time) above the board; tap one to jump to that game, which
      flashes. Built from the board the page already drew, rebuilt only when the games change.
   2. Sort by gap. The Model column header sorts each table by how far the model sits from the market (largest first);
      tap again to go back to kickoff order. Remembered per sport on this device.
   3. Heat. The model's number is shaded by that gap, so the big disagreements stand out without reading every cell. */
(function (root) {
  const MINUS = /[−–]/g;
  const num = (t) => { const m = String(t || '').replace(MINUS, '-').match(/[+-]?\d+(?:\.\d+)?/); return m ? Number(m[0]) : (/\bPK\b/.test(t || '') ? 0 : null); };
  const prob = (a) => (a < 0 ? -a / (100 - a) : 100 / (100 + a));
  // gap between the model and the market in one side's cell; kind from the column's content
  function gap(modelText, marketText) {
    const a = num(modelText), b = num(marketText);
    if (a == null || b == null) return null;
    const isOdds = Math.abs(a) >= 100 && Math.abs(b) >= 100;
    return isOdds ? Math.abs(prob(a) - prob(b)) * 100 : Math.abs(a - b);
  }
  // heat level 0-3: points for spreads/totals (1.5 / 3 / 5), percentage points of win chance for moneylines (3 / 6 / 10)
  const heat = (g, isOdds) => (g == null ? 0 : isOdds ? (g >= 10 ? 3 : g >= 6 ? 2 : g >= 3 ? 1 : 0) : (g >= 5 ? 3 : g >= 3 ? 2 : g >= 1.5 ? 1 : 0));
  const api = { num, gap, heat };
  root.BoardGrid = api;
  if (typeof module !== 'undefined' && module.exports) module.exports.BoardGrid = api;
  if (!root.document || !root.MutationObserver) return;
  const doc = root.document;
  const HOST = '#boardBody, .odds-boards, #game-list';
  const TABLE = '.bt, .odds-bt, .nb-table';
  const idOf = (el) => el.getAttribute('data-open') || el.getAttribute('data-odds-open') || el.getAttribute('data-game-row');
  const sport = () => ((root.location && root.location.pathname.match(/^\/(nfl|ncaaf|mlb|nhl)\//)) || [])[1] || 'board';
  const SORT_KEY = 'tb_boardSort';
  const readSort = () => { try { return (JSON.parse(root.localStorage.getItem(SORT_KEY) || '{}') || {})[sport()] || 'time'; } catch { return 'time'; } };
  const saveSort = (v) => { try { const all = JSON.parse(root.localStorage.getItem(SORT_KEY) || '{}') || {}; all[sport()] = v; root.localStorage.setItem(SORT_KEY, JSON.stringify(all)); } catch { /* storage blocked */ } };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function colIndex(table, test) { const h = table.tHead && table.tHead.rows[0]; if (!h) return -1; return [...h.cells].findIndex(test); }
  function sideTexts(cell) {
    if (!cell) return [];
    const parts = [...cell.querySelectorAll('.px, .odds-px')];
    return (parts.length ? parts : [cell]).map((p) => (p.querySelector('.num') || p).firstChild ? (p.querySelector('.num') || p).textContent.trim().split(/\s+/)[0] : '');
  }
  function shade(table) {
    const mi = colIndex(table, (c) => c.classList.contains('mdl-th')), ki = colIndex(table, (c) => /^market$/i.test(c.textContent.trim()));
    if (mi < 0 || ki < 0) return;
    for (const tr of table.tBodies[0] ? table.tBodies[0].rows : []) {
      const mc = tr.cells[mi], kc = tr.cells[ki];
      const m = sideTexts(mc)[0], k = sideTexts(kc)[0];
      const g = gap(m, k), lvl = heat(g, Math.abs(num(m) || 0) >= 100);
      tr.dataset.gap = g == null ? '' : String(Math.round(g * 10) / 10);
      if (mc && mc.dataset.heat !== String(lvl)) mc.dataset.heat = String(lvl);
    }
  }
  // The gap order is taken once, when you sort (or when a game joins the board), then held: a price that moves
  // re-shades the model's number but never reshuffles the rows under you. Tap the header twice to re-sort.
  let frozen = null;   // Map game id -> rank
  function sortTable(table, mode) {
    const body = table.tBodies[0]; if (!body) return;
    const rows = [...body.rows];
    rows.forEach((r, i) => { if (r.dataset.ord == null) r.dataset.ord = String(i); });
    if (mode === 'gap') {
      const ids = rows.map((r) => r.getAttribute('data-open') || r.getAttribute('data-odds-open') || r.getAttribute('data-game-row'));
      if (!frozen || ids.some((id) => !frozen.has(id))) {
        const all = [...doc.querySelectorAll('tr[data-gap]')].map((r) => ({ id: r.getAttribute('data-open') || r.getAttribute('data-odds-open') || r.getAttribute('data-game-row'), g: Number(r.dataset.gap) || -1 }));
        frozen = new Map(all.sort((a, b) => b.g - a.g).map((x, i) => [x.id, i]));
      }
    } else frozen = null;
    const rank = (r) => frozen.get(r.getAttribute('data-open') || r.getAttribute('data-odds-open') || r.getAttribute('data-game-row')) ?? 1e6;
    const want = rows.slice().sort((a, b) => mode === 'gap' ? (rank(a) - rank(b)) || (a.dataset.ord - b.dataset.ord) : a.dataset.ord - b.dataset.ord);
    if (want.some((r, i) => r !== rows[i])) for (const r of want) body.appendChild(r);
    const th = table.tHead && [...table.tHead.rows[0].cells].find((c) => c.classList.contains('mdl-th'));
    if (th) {
      if (!th.hasAttribute('data-tb-sort')) { th.setAttribute('data-tb-sort', ''); th.tabIndex = 0; th.setAttribute('role', 'button'); }
      const label = mode === 'gap' ? 'Sorted by the model’s gap to the market. Tap for kickoff order.' : 'Sort by the model’s gap to the market';
      if (th.getAttribute('aria-sort') !== (mode === 'gap' ? 'descending' : 'none')) th.setAttribute('aria-sort', mode === 'gap' ? 'descending' : 'none');
      if (th.getAttribute('aria-label') !== label) th.setAttribute('aria-label', label);
      th.classList.toggle('is-sorted', mode === 'gap');
    }
  }

  function chips(host) {
    const seen = new Map();
    for (const el of host.querySelectorAll('tr[data-open], tr[data-odds-open], tr[data-game-row], .br[data-open], .nb-card[data-game-id], .odds-br[data-odds-open]')) {
      const id = idOf(el) || el.getAttribute('data-game-id'); if (!id || seen.has(id)) continue;
      const imgs = [...el.querySelectorAll('img')].filter((i) => !i.classList.contains('lg-d')).slice(0, 2).map((i) => i.getAttribute('src'));
      const b = el.querySelector('.meta b, .odds-bt-st b, .nb-st b');
      // phone cards: the time is one of the footer's own bits (a node whose whole text is a time, Final or Live)
      const TIME = /^(\d{1,2}:\d{2}\s?[AP]M|Final.*|Time TBA|Q\d.*|Half.*|Top \d.*|Bot \d.*|P\d.*|Live)$/i;
      const bit = [...el.querySelectorAll('span, b, small')].find((x) => !x.children.length && TIME.test(x.textContent.replace(/\s+/g, ' ').trim()));
      const time = (b || bit) ? (b || bit).textContent.replace(/\s+/g, ' ').trim() : '';
      let day = '', p = el.closest('.bt-wrap, .odds-btwrap, .nb-wrap, .card, .odds-brd, table') || el;
      for (let s = p.previousElementSibling; s; s = s.previousElementSibling) { const h = s.matches('.win-h, .odds-grp, .nb-grp') ? s : null; if (h) { day = (h.querySelector('h2, h3') || h).textContent.trim().split(/[\s,·]+/)[0]; break; } }
      const live = !!el.querySelector('.hot, .dot, .nb-live, .odds-br-live');
      seen.set(id, { id, imgs, time, day, live });
    }
    return [...seen.values()];
  }
  function strip(host) {
    const list = chips(host);
    let bar = host.querySelector(':scope > .tb-strip');
    if (list.length < 2) { if (bar) bar.remove(); return; }
    const sig = list.map((c) => `${c.id}|${c.time}|${c.live}`).join(',');
    if (bar && bar.dataset.sig === sig) return;
    const html = list.map((c) => `<button type="button" class="tb-chip${c.live ? ' is-live' : ''}" data-tb-go="${esc(c.id)}"><span class="tb-lg">${c.imgs.map((s) => `<img src="${esc(s)}" alt="" loading="lazy">`).join('')}</span><span class="tb-tt"><small>${esc(c.live ? 'Live' : c.day)}</small>${esc(c.live ? '' : c.time)}</span></button>`).join('');
    if (!bar) { bar = doc.createElement('nav'); bar.className = 'tb-strip'; bar.setAttribute('aria-label', 'Jump to a game'); host.prepend(bar); }
    bar.dataset.sig = sig; bar.innerHTML = html;
  }
  let hl = null;   // the game just jumped to: its highlight survives a board repaint for a moment
  const rowsFor = (id) => [...doc.querySelectorAll(`[data-open="${CSS.escape(id)}"], [data-odds-open="${CSS.escape(id)}"], [data-game-row="${CSS.escape(id)}"], [data-game-id="${CSS.escape(id)}"]`)]
    .filter((el) => el.matches('tr, .br, .nb-card, .odds-br') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  function apply() {
    if (hl && Date.now() < hl.until) for (const el of rowsFor(hl.id)) el.classList.add('tb-hl'); else hl = null;
    const mode = readSort();
    for (const t of doc.querySelectorAll(TABLE)) { shade(t); sortTable(t, mode); }
    for (const h of doc.querySelectorAll(HOST)) strip(h);
  }
  let queued = false, busy = false;
  const later = () => { if (queued || busy) return; queued = true; (root.requestAnimationFrame || setTimeout)(() => { queued = false; busy = true; try { apply(); } catch { /* display only */ } finally { setTimeout(() => { busy = false; }, 0); } }); };
  const start = () => { new root.MutationObserver(later).observe(doc.body, { childList: true, subtree: true }); later(); };
  if (doc.body) start(); else doc.addEventListener('DOMContentLoaded', start, { once: true });

  function jump(id) {
    const el = rowsFor(id)[0]; if (!el) return;
    hl = { id, until: Date.now() + 1800 };
    el.scrollIntoView({ behavior: root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    el.classList.remove('tb-hl'); void el.offsetWidth; el.classList.add('tb-hl');
    setTimeout(() => { hl = null; for (const x of doc.querySelectorAll('.tb-hl')) x.classList.remove('tb-hl'); }, 1900);
  }
  doc.addEventListener('click', (e) => {
    const g = e.target.closest && e.target.closest('[data-tb-go]');
    if (g) { e.preventDefault(); e.stopPropagation(); jump(g.getAttribute('data-tb-go')); return; }
    const th = e.target.closest && e.target.closest('th[data-tb-sort]');
    if (th) { e.preventDefault(); saveSort(readSort() === 'gap' ? 'time' : 'gap'); apply(); }
  }, true);
  doc.addEventListener('keydown', (e) => { const th = e.target && e.target.closest && e.target.closest('th[data-tb-sort]'); if (th && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); saveSort(readSort() === 'gap' ? 'time' : 'gap'); apply(); } });
})(typeof window !== 'undefined' ? window : globalThis);

/* BoardSteady, on all four boards: when prices update, the board stays where you left it.
   The boards redraw their tables on every price change. That used to throw each table's sideways scroll back to the
   first book and could shift rows under you. This keeps, across every redraw:
     - each wide table's sideways scroll (by its place on the page),
     - the game at the top of your screen, at the same height (the page scrolls to follow it if rows above changed),
   and the stylesheet drops the price "pop" (a scale-up) and reserves room for a price's status line, so a price that
   changes, or turns Aging, no longer changes the row's height. The flash of colour on a changed price stays. */
(function (root) {
  if (!root.document || !root.MutationObserver) return;
  const doc = root.document;
  const WRAPS = '.bt-wrap, .odds-btwrap, .nb-wrap';
  const ROWS = 'tr[data-open], tr[data-odds-open], tr[data-game-row], .br[data-open], .nb-card[data-game-id], .odds-br[data-odds-open]';
  const key = (el) => el.getAttribute('data-open') || el.getAttribute('data-odds-open') || el.getAttribute('data-game-row') || el.getAttribute('data-game-id');
  let lefts = [], anchor = null, restoring = false;
  const visible = (el) => el.getClientRects().length > 0;
  function remember() {
    lefts = [...doc.querySelectorAll(WRAPS)].map((w) => (visible(w) ? w.scrollLeft : 0));
    anchor = null;
    const band = 96;   // below the sticky headers
    for (const el of doc.querySelectorAll(ROWS)) {
      if (!visible(el)) continue;
      const t = el.getBoundingClientRect().top;
      if (t >= band) { anchor = { id: key(el), kind: el.tagName, top: t }; break; }
    }
  }
  function restore() {
    restoring = true;
    try {
      const ws = [...doc.querySelectorAll(WRAPS)];
      ws.forEach((w, i) => { const want = lefts[i] || 0; if (want && visible(w) && Math.abs(w.scrollLeft - want) > 1) w.scrollLeft = want; });
      if (anchor && !doc.querySelector('dialog[open]')) {
        const el = [...doc.querySelectorAll(ROWS)].find((x) => key(x) === anchor.id && x.tagName === anchor.kind && visible(x));
        if (el) { const d = el.getBoundingClientRect().top - anchor.top; if (Math.abs(d) >= 1) root.scrollBy(0, d); }
      }
    } finally { restoring = false; remember(); }
  }
  // restore in the observer callback: it runs after the redraw and before the browser paints, so nothing visibly jumps
  const mo = new root.MutationObserver((list) => { if (list.some((m) => m.type === 'childList' && [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches?.(WRAPS + ',' + ROWS) || n.querySelector?.(WRAPS + ',' + ROWS))))) restore(); });
  const start = () => { mo.observe(doc.body, { childList: true, subtree: true }); remember(); };
  if (doc.body) start(); else doc.addEventListener('DOMContentLoaded', start, { once: true });
  doc.addEventListener('scroll', () => { if (!restoring) remember(); }, { capture: true, passive: true });
  root.addEventListener('resize', remember);
})(typeof window !== 'undefined' ? window : globalThis);

/* BoardMorph: update a board in place instead of replacing it.
   BoardMorph(el, html) makes el's content match html by patching what changed: a price's text and class, a new row,
   a removed game. Everything that did not change stays the same DOM node, so there is no redraw at all: sideways and
   page scroll, focus, an open menu, a running flash and a hover all survive a price update. Rows and columns are
   matched by their game or book key (data-open, data-odds-open, data-game-row, data-bk, id), so a sorted or moved
   column still lines up. What the page's own helpers add (the game strip, heat, sort order, frozen columns, flashes)
   is kept, not undone. */
(function (root) {
  const KEEP_EL = (n) => n.nodeType === 1 && (n.classList.contains('tb-strip') || n.hasAttribute('data-keep'));
  const KEEP_ATTR = /^(data-(tb|heat|gap|ord|keep)|aria-sort|aria-expanded|tabindex|role)/;
  const KEEP_CLASS = /^(tb-|mdl-flash|is-sorted|is-shut)/;
  const keyOf = (n) => (n.nodeType !== 1 ? null : n.getAttribute('data-open') || n.getAttribute('data-odds-open') || n.getAttribute('data-game-row') || n.getAttribute('data-bk') || n.getAttribute('data-game-id') || (n.id || null));
  function syncAttrs(a, b) {
    for (const { name } of [...a.attributes]) {
      if (b.hasAttribute(name)) continue;
      if (KEEP_ATTR.test(name) || (name === 'style' && /--fz\d/.test(a.getAttribute('style') || ''))) continue;
      a.removeAttribute(name);
    }
    for (const { name, value } of [...b.attributes]) {
      const cur = a.getAttribute(name);
      if (cur === value) continue;
      if (name === 'class') {
        const kept = (cur || '').split(/\s+/).filter((c) => KEEP_CLASS.test(c));
        const next = [...new Set([...value.split(/\s+/).filter(Boolean), ...kept])].join(' ');
        if (next !== cur) a.setAttribute('class', next);
        continue;
      }
      // a running flash: only its catch-up delay changed, so leave it alone rather than nudge the animation
      if (name === 'style' && /^animation-delay:-\d+ms;?$/.test(value) && /^animation-delay:-\d+ms;?$/.test(cur || '')) continue;
      if (name === 'value' && a === a.ownerDocument.activeElement) continue;
      a.setAttribute(name, value);
    }
  }
  function syncChildren(a, b) {
    const olds = [...a.childNodes].filter((n) => !KEEP_EL(n)), news = [...b.childNodes];
    const byKey = new Map();
    for (const n of olds) { const k = keyOf(n); if (k != null && !byKey.has(`${n.nodeName}|${k}`)) byKey.set(`${n.nodeName}|${k}`, n); }
    const used = new Set(), out = [];
    const loose = olds.filter((n) => keyOf(n) == null);   // unkeyed nodes line up in order, by kind
    let ui = 0;
    for (const nb of news) {
      const k = keyOf(nb);
      let na = null;
      if (k != null) { na = byKey.get(`${nb.nodeName}|${k}`) || null; if (na && used.has(na)) na = null; }
      else { const c = loose[ui]; if (c && c.nodeName === nb.nodeName) { na = c; ui++; } }
      if (na) { used.add(na); patch(na, nb); out.push(na); } else out.push(nb);
    }
    for (const n of olds) if (!used.has(n)) n.remove();
    // place in order, moving only what is out of place (keeps kept elements such as the game strip where they are)
    let ref = a.firstChild;
    while (ref && KEEP_EL(ref)) ref = ref.nextSibling;
    for (const n of out) {
      if (n === ref) { ref = ref.nextSibling; while (ref && KEEP_EL(ref)) ref = ref.nextSibling; continue; }
      a.insertBefore(n, ref);
    }
  }
  function patch(a, b) {
    if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
    syncAttrs(a, b);
    if (a.nodeName === 'TEXTAREA' || (a.nodeName === 'DETAILS' && a.open !== b.hasAttribute('open') && a.hasAttribute('data-user'))) return;
    syncChildren(a, b);
  }
  function morph(el, html) {
    if (!el) return;
    const tpl = el.ownerDocument.createElement('template');
    tpl.innerHTML = html;
    if (!el.firstChild) { el.append(tpl.content); return; }
    syncChildren(el, tpl.content);
  }
  root.BoardMorph = morph;
  if (typeof module !== 'undefined' && module.exports) module.exports.BoardMorph = morph;
})(typeof window !== 'undefined' ? window : globalThis);

;
/* replays.js */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root?.document)root.NHLReplay=api.createResolver({fetchImpl:root.fetch.bind(root),canPlayType:type=>root.document.createElement('video').canPlayType(type)});
})(typeof window==='undefined'?null:window,function(){
  'use strict';
  // Public, read-only Playback API; browser requests retain viewer Origin/geo enforcement.
  // https://player.support.brightcove.com/publish/using-non-brightcove-player.html
  // https://apis.support.brightcove.com/playback/getting-started/overview-playback-api.html
  const ACCOUNT='6415718365001';
  const CONFIG_URL='https://players.brightcove.net/'+ACCOUNT+'/default_default/config.json';
  const PLAYBACK_URL='https://edge.api.brightcove.com/playback/v1/accounts/'+ACCOUNT+'/videos/';
  const MAX_PENDING=8,TIMEOUT_MS=10000;
  class ReplayError extends Error {constructor(code,message){super(message);this.name='NHLReplayError';this.code=code;}}
  const abortError=()=>{const error=new Error('Replay request cancelled.');error.name='AbortError';return error;};
  const validClip=value=>typeof value==='string'&&/^[1-9][0-9]{9,15}$/.test(value);
  function safeMedia(value){
    try{const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password||url.port||url.href.length>12000)return null;
      if(!['brightcovecdn.com','boltdns.net'].some(host=>url.hostname===host||url.hostname.endsWith('.'+host)))return null;
      return url.href;
    }catch{return null;}
  }
  const requiresSSAI=data=>!!(data?.ad_config_id||data?.ssai||data?.ssai_metadata||data?.vmap);
  function selectSource(data,{canPlayType=()=>''}={}){
    if(requiresSSAI(data))throw new ReplayError('RESTRICTED_PLAYBACK','This clip requires the official NHL player.');
    const sources=(Array.isArray(data?.sources)?data.sources:[]).slice(0,100).filter(source=>{
      const src=safeMedia(source?.src);
      return src&&source.key_systems==null&&!source.drm&&!requiresSSAI(source)
        && !/\/(?:ssai|vmap|aes128|widevine|fairplay)(?:\/|\.)/i.test(new URL(src).pathname)
        && !/ssai|vmap/i.test(source.type||'');
    });
    const mp4=canPlayType('video/mp4')?sources.filter(source=>(source.container==='MP4'||source.type==='video/mp4')
      && (!source.codec||source.codec==='H264')&&Number.isFinite(source.height)&&source.height>0&&source.height<=720
      && /\.mp4$/i.test(new URL(source.src).pathname)).sort((a,b)=>b.height-a.height||(a.avg_bitrate||Infinity)-(b.avg_bitrate||Infinity))[0]:null;
    const hls=canPlayType('application/vnd.apple.mpegurl')?sources.find(source=>/^(?:application\/x-mpegurl|application\/vnd\.apple\.mpegurl)$/i.test(source.type)
      && /\.m3u8$/i.test(new URL(source.src).pathname)):null;
    const selected=mp4||hls;
    if(!selected)throw new ReplayError('UNSUPPORTED_MEDIA','A native replay is unavailable. Open the NHL original.');
    return {src:safeMedia(selected.src),type:mp4?'video/mp4':'application/vnd.apple.mpegurl',poster:safeMedia(data.poster),title:typeof data.name==='string'?data.name.slice(0,256):'NHL replay'};
  }
  function cacheTTL(headers){
    const control=headers?.get?.('cache-control')||'';
    if(/(?:^|,)\s*(?:no-store|no-cache)\b/i.test(control))return 0;
    const match=/(?:^|,)\s*max-age=(\d+)\b/i.exec(control);if(!match)return 0;
    const age=Math.max(0,Number(headers?.get?.('age'))||0);
    return Math.min(300000,Math.max(0,Number(match[1])-age)*1000);
  }
  function observe(task,signal){
    if(!signal)return task.then(value=>({...value}));
    if(signal.aborted)return Promise.reject(abortError());
    return new Promise((resolve,reject)=>{
      const aborted=()=>{signal.removeEventListener('abort',aborted);reject(abortError());};
      signal.addEventListener('abort',aborted,{once:true});
      task.then(value=>{signal.removeEventListener('abort',aborted);resolve({...value});},error=>{signal.removeEventListener('abort',aborted);reject(error);});
    });
  }
  function createResolver({fetchImpl=globalThis.fetch?.bind(globalThis),now=Date.now,canPlayType=()=>'',setTimer=setTimeout,clearTimer=clearTimeout}={}){
    let config=null,configTask=null;
    const pending=new Map();
    async function jsonRequest(url,headers){
      const controller=new AbortController(),timer=setTimer(()=>controller.abort(),TIMEOUT_MS);
      try{
        const response=await fetchImpl(url,{method:'GET',mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',headers,signal:controller.signal});
        if(!response.ok)throw new ReplayError(response.status===401||response.status===403?'ACCESS_DENIED':response.status===404?'NOT_FOUND':'UNAVAILABLE',
          response.status===401||response.status===403?'This replay is unavailable for this viewer.':'Replay metadata is temporarily unavailable.');
        return {data:await response.json(),headers:response.headers};
      }catch(error){if(error instanceof ReplayError)throw error;throw new ReplayError('UNAVAILABLE','Replay metadata is temporarily unavailable.');}
      finally{clearTimer(timer);}
    }
    function policy(){
      if(config&&config.until>now())return Promise.resolve(config.key);
      if(configTask)return configTask;
      configTask=(async()=>{
        const {data,headers}=await jsonRequest(CONFIG_URL,{Accept:'application/json'});
        if(String(data?.account_id)!==ACCOUNT||requiresSSAI(data)||typeof data.video_cloud?.policy_key!=='string'||!data.video_cloud.policy_key||data.video_cloud.policy_key.length>4096)
          throw new ReplayError('RESTRICTED_PLAYBACK','This clip requires the official NHL player.');
        config={key:data.video_cloud.policy_key,until:now()+cacheTTL(headers)};return config.key;
      })().finally(()=>{configTask=null;});
      return configTask;
    }
    async function load(clip){
      const key=await policy();
      const {data}=await jsonRequest(PLAYBACK_URL+clip,{Accept:'application/json;pk='+key});
      if(String(data?.id)!==clip||String(data?.account_id)!==ACCOUNT)throw new ReplayError('UNAVAILABLE','The requested replay is unavailable.');
      return selectSource(data,{canPlayType});
    }
    function resolve(clip,{signal}={}){
      if(!validClip(clip))return Promise.reject(new ReplayError('INVALID_CLIP','Invalid NHL replay.'));
      if(signal?.aborted)return Promise.reject(abortError());
      let task=pending.get(clip);
      if(!task){
        if(pending.size>=MAX_PENDING)return Promise.reject(new ReplayError('BUSY','Replay requests are busy. Try again shortly.'));
        // Keep only in-flight metadata. Playback responses use no-store and signed
        // URLs expire; a completed/error response is never cached or persisted.
        task=load(clip).finally(()=>pending.delete(clip));pending.set(clip,task);
      }
      // Cancelling one dialog only cancels its wait, never another viewer's shared fetch.
      return observe(task,signal);
    }
    return Object.freeze({resolve});
  }
  return {createResolver,selectSource,validClip,cacheTTL,ACCOUNT,CONFIG_URL,PLAYBACK_URL};
});

;
/* vas.js */
'use strict';
// Goalie Matrix + VAS badges for the NHL board. Reads the `vas` object the server attaches to each game.
// DIAMOND is the proven tier (beat the no-vig close on the 2024-26 holdout); GOLD is a lean, not proven.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const odds = o => Number.isFinite(o) ? (o > 0 ? '+' + o : String(o)) : '—';
  const pct = p => Number.isFinite(p) ? Math.round(p * 100) + '%' : '—';
  const time = s => { try { return new Date(s).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
  const TIER = { DIAMOND: '💎 DIAMOND', GOLD: '🥇 GOLD', PASS: '⛔ PASS' };
  const bookName = key => (typeof NH !== 'undefined' && NH.books.find(b => b.key === key)?.name) || key;

  function goalie(v, side, g) {
    const x = v.goalies && v.goalies[side]; if (!x || !x.id) return '<span class="vm-muted">Unknown</span>';
    const conf = v.confirmed && v.confirmed[side];
    const status = conf ? (conf === x.id ? '<span class="vm-ok" title="Confirmed by the NHL">✅</span>' : '<span class="vm-bad" title="NHL confirmed a different starter">⚠️</span>')
      : '<span class="vm-muted" title="Projected from recent starts">⏳</span>';
    const flags = [x.backToBack ? '<span class="vm-flag" title="Started last night">B2B</span>' : '', x.share10 < 0.6 ? '<span class="vm-flag" title="Split crease: started under 60% of the last 10">Split</span>' : ''].join('');
    const gs = Number.isFinite(x.gsax100) ? (x.gsax100 > 0 ? '+' : '') + x.gsax100.toFixed(2) : '—';
    return `<span class="vm-g"><strong>${esc(x.name || '#' + x.id)}</strong> ${status}${flags}<small>GSAx/100 ${gs} · ${Math.round((x.share10 || 0) * 10)}/10 starts</small></span>`;
  }
  function play(v, g) {
    if (!v.tier || v.tier === 'PASS' || !v.entry) return `<span class="vm-muted">${esc(v.reason || 'No edge')}</span>`;
    const team = v.side === 'home' ? g.home.abbr : g.away.abbr;
    return `<strong>${esc(team)} ML ${odds(v.entry.odds)}</strong><small>best at ${esc(bookName(v.entry.book))} · model ${pct(v.side === 'home' ? v.pHome : 1 - v.pHome)} vs market ${pct(v.market && (v.side === 'home' ? v.market.prob : 1 - v.market.prob))}</small>`;
  }
  function badge(g) {
    const v = g.vas; if (!v || (v.tier !== 'DIAMOND' && v.tier !== 'GOLD') || !v.entry) return '';
    const team = v.side === 'home' ? g.home.abbr : g.away.abbr;
    return `<div class="vas-badge vas-${v.tier.toLowerCase()}" title="${v.tier === 'DIAMOND' ? 'Proven tier: beat the closing line on the 2024-26 holdout' : 'Lean: not proven on its own'}">${TIER[v.tier]} · ${esc(team)} ML ${odds(v.entry.odds)} <span>${esc(bookName(v.entry.book))}</span></div>`;
  }
  function render(games) {
    const el = document.getElementById('goalie-matrix'); if (!el) return;
    const rows = games.filter(g => !g.final && g.vas && g.vas.status === 'OK');
    const off = games.find(g => g.vas && g.vas.status !== 'OK');
    let html;
    if (!rows.length) {
      html = `<div class="vm-empty"><strong>Goalie Matrix</strong><span>${esc(off ? off.vas.reason : 'No upcoming regular-season games on this slate.')} Signals start with the regular season.</span></div>`;
    } else {
      html = `<div class="vm-head"><div><strong>Full-slate Goalie Matrix</strong><span>Projected starters, GSAx and the VAS line-movement signal. 💎 = proven tier · 🥇 = lean · ⏳ projected · ✅ confirmed</span></div></div>
      <div class="vm-scroll"><table class="vm-table"><thead><tr><th>Time</th><th>Matchup</th><th>Away goalie</th><th>Home goalie</th><th>Goalie edge</th><th>VAS</th><th>Play</th></tr></thead><tbody>` +
        rows.map(g => { const v = g.vas; const edgeTeam = v.goalieEdge > 0 ? g.home.abbr : g.away.abbr;
          return `<tr class="vm-${(v.tier || 'pass').toLowerCase()}"><td>${esc(time(g.start))}</td><td><strong>${esc(g.away.abbr)} @ ${esc(g.home.abbr)}</strong></td>
          <td>${goalie(v, 'away', g)}</td><td>${goalie(v, 'home', g)}</td>
          <td>${Math.abs(v.goalieEdge) < 0.05 ? 'Even' : esc(edgeTeam) + ' +' + Math.abs(v.goalieEdge).toFixed(2)}</td>
          <td class="vm-tier">${TIER[v.tier] || '—'}</td><td class="vm-play">${play(v, g)}</td></tr>`; }).join('') + '</tbody></table></div>';
    }
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }
  window.NHVas = { badge, render };
})();

;
/* app.js */
'use strict';
const NH={games:new Map(),books:[],bets:[],me:{role:'guest'},date:'',selected:'',market:'ml',view:'board',connected:false,dialogId:null,detail:null,player:null};
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const american=v=>Number.isFinite(v)?v>0?'+'+v:String(v):'—';
const num=v=>v===''?null:Number(v),time=v=>new Date(v).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const bookName=key=>NH.books.find(b=>b.key===key)?.name||key;
function toastText(t){$('nh-toast').textContent=t;$('nh-toast').style.display='block';clearTimeout(toastText.timer);toastText.timer=setTimeout(()=>$('nh-toast').style.display='none',4500);}
async function request(url,options={}){const r=await fetch(url,{...options,headers:{'content-type':'application/json',...options.headers},signal:AbortSignal.timeout(12000)});const d=await r.json();if(!r.ok)throw Error(d.error||'Request unavailable');return d;}
function setGames(data){NH.date=data.date;NH.books=data.books||NH.books;NH.bets=data.bets||[];NH.me=data.me||NH.me;if(!NH.selected)NH.selected=data.date;if(NH.selected===data.date)NH.games=new Map((data.week?.games||[]).map(g=>[g.id,g]));$('slate-date').value=NH.selected;$('feed-note').textContent=data.health?.scheduleError||'';paint();}
function currentQuote(c){const g=NH.games.get(String(c.gid));if(!NH.connected||!g||g.final||!['in','pre'].includes(g.state))return null;return g.books?.[c.book]?.integrity?.[c.market]?.[c.side]||null;}
function selection(g,m,s,q){return m==='ml'?g[s]?.abbr:m==='s'?g[s]?.abbr+' '+(q?.line_value>0?'+':'')+(q?.line_value??'—'):(s==='over'?'O':'U')+' '+(q?.line_value??'—');}
function fresh(q){if(!NH.connected||!q||q.market_status!=='active'||q.conflicted||q.freshness==='STALE')return false;const at=Date.parse(q.source_observed_at||q.provider_received_at),age=Date.now()-at;return age>=0&&age<=(q.is_live?30000:q.source==='sharp'?120000:600000);}
function price(g,book,market,side){const q=g.books?.[book]?.integrity?.[market]?.[side],label=selection(g,market,side,q);const context={sport:'nhl',gid:g.id,book,market,side,label:bookName(book)+' · '+g.away.abbr+' @ '+g.home.abbr+' · '+label+' '+american(q?.american_odds)};
 if(!q)return '<span class="nh-price quiet"><small>'+esc(label)+'</small>—</span>';
 const ok=fresh(q),stamp=q.source_observed_at?'Source quote':'Provider delivery';const html='<button class="nh-price'+(ok?'':' quiet')+'" type="button" data-ticket="'+esc([g.id,book,market,side].join('|'))+'" title="'+esc(stamp+' · '+(q.source_observed_at||q.provider_received_at||'Time unavailable'))+'"><span>'+esc(label)+'</span><b>'+american(q.american_odds)+(ok?'<i class="price-dot" aria-label="Recently received"></i>':'<small> '+(q.market_status!=='active'?'Paused':'Delayed')+'</small>')+'</b></button>';
 return ok&&window.BoardHandoff?BoardHandoff.cell(q,context,html):html;
}
function gameState(g){return g.final?'Final':g.state==='in'?(g.intermission?'Intermission':'P'+g.period+' · '+(g.clock||'Live')):time(g.start);}
/* The Model column (cached model read: the server's vas object, computed once per history build in lib/vas.js).
   The NHL model predicts who wins (pHome), shown as a no-vig fair moneyline. It has no goal-margin or totals stage,
   so the puck line and the total show a dash, with the reason in the tooltip. Pregame only. Estimates, not picks. */
const MODEL_TIP={ml:"The model's fair moneyline: its win chance for each side (team, goalie and lineup fundamentals) with no vig. An estimate, not a pick.",s:'No model number: the NHL model predicts who wins, not by how many goals, so it has no fair puck line.',t:'No model number: the NHL model has no totals stage.'};
// Before puck drop and on finished games (the pregame number); hidden while a game is in play.
function modelHome(g){const v=g.vas;return (g.state==='pre'&&!g.final||g.final)&&v&&v.status==='OK'&&v.pHome>0&&v.pHome<1?v.pHome:null;}
function fairAm(p){if(!(p>0&&p<1))return null;if(window.BoardFair)return BoardFair.american(p);const v=p>=.5?-100*p/(1-p):100*(1-p)/p;return Math.abs(v)>2500?null:Math.round(v);}
const signed=v=>v==null?'—':v>0?'+'+v:'−'+Math.abs(v);
function modelFoot(g){const p=modelHome(g);if(p==null||NH.market!=='ml')return '';const fav=p>=.5?'home':'away',v=fairAm(fav==='home'?p:1-p);return v==null?'':'<span class="mdl-b" title="'+esc(MODEL_TIP.ml)+'"><i>Model</i><b>'+esc(g[fav].abbr+' '+signed(v))+'</b></span>';}
// My books (design/mybooks.js): the books this user starred; nothing is highlighted until they pick some.
const isMyBook=k=>!!(window.MyBooks&&MyBooks.has(k)),myBkCls=k=>isMyBook(k)?' my-bk':'',myBkStar=k=>isMyBook(k)?'<span class="my-bk-star" aria-hidden="true">★</span>':'';
function myBooksPanel(){const el=$('nh-mybooks');if(!el||!window.MyBooks)return;const html=MyBooks.pickerHTML(NH.books.filter(b=>b.key!=='cons'&&b.key!=='open'));if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html;}const n=MyBooks.size(),lbl=$('nh-mybooks-n');if(lbl)lbl.textContent=n?String(n):'';}
if(window.MyBooks)MyBooks.subscribe(()=>paint());
function slateOverview(games,live){const books=new Set(games.flatMap(g=>Object.keys(g.books||{}))).size,clips=games.reduce((n,g)=>n+(g.goals||[]).filter(x=>x.clip).length,0);$('slate-overview').innerHTML=[['Games',games.length],['Live now',live.length],['Books covered',books],['Goal replays',clips]].map(([label,value],i)=>'<div class="slate-stat'+(i===1&&value?' active':'')+'"><span>'+label+'</span><strong>'+value+'</strong></div>').join('');}

/* ================================================================ the board
   The same odds board as NFL, NCAAF and MLB: Moneyline / Puck line / Total; on desktop every book is a column with the
   Model, Market and Best lanes first; on phones each game shows the chosen book (Market by default) and Best. In play
   only in-play quotes are shown (lib/hockey.js drops the rest too); a book with no live price shows a dash, never its
   pregame number. Quotes that are not fresh are reference only: dimmed, never Best, never a one-tap ticket. */
const SIDES=m=>m==='t'?['over','under']:['away','home'];
const MKT_NAME={ml:'Moneyline',s:'Puck line',t:'Total'};
const dec=o=>o>0?1+o/100:1+100/-o;
NH.phBook=(()=>{try{return localStorage.getItem('nh.phBook')||'mkt';}catch{return 'mkt';}})();
function quoteOf(g,book,m,s){const q=g.books?.[book]?.integrity?.[m]?.[s];if(!q||!Number.isFinite(Number(q.american_odds)))return null;if(g.state==='in'&&q.is_live!==true)return null;return q;}
function lineMain(m,s,q){if(m==='ml')return american(Number(q.american_odds));const v=Number(q.line_value);if(!Number.isFinite(v))return '—';return m==='t'?(s==='over'?'o':'u')+v:(v>0?'+':v<0?'−':'')+(v===0?'PK':Math.abs(v));}
function betterQ(m,s,a,b){if(!b)return true;if(m!=='ml'){const la=Number(a.line_value),lb=Number(b.line_value);if(la!==lb)return m==='t'?(s==='over'?la<lb:la>lb):la>lb;}return dec(Number(a.american_odds))>dec(Number(b.american_odds));}
// Every book, always, as on the football boards (owner: "all books everywhere"): the same sportsbook columns as NFL
// and NCAAF, with a dash where a book has no NHL price yet, plus any other book that does have one on this slate.
const NH_BASE_BOOKS=['circa','pin','stn','boom','czr','mgm','sp','wg','wynn','dk','fd','bet365','betonline','hardrock','betr','bovada','novig','1xbet','ps3838','betrivers','betus','bet105','bookmaker','lowvig','mybookie','stake','thescore','thunderpick','versus'];
function boardBooks(games){const have=new Set(games.flatMap(g=>Object.keys(g.books||{})));const order=NH.books.map(b=>b.key);const all=new Set([...NH_BASE_BOOKS.filter(k=>order.includes(k)),...have]);return [...all].sort((a,b)=>(a==='pin'?-1:b==='pin'?1:0)||((order.indexOf(a)+1||999)-(order.indexOf(b)+1||999))||bookName(a).localeCompare(bookName(b)));}
function bestOf(g,m,s){let best=null;for(const book of Object.keys(g.books||{})){const q=quoteOf(g,book,m,s);if(!q||!fresh(q))continue;if(betterQ(m,s,q,best?.q))best={book,q};}return best;}
// Market: the median fresh price (moneyline) or, for lines, the most common fresh line and the median price at it.
function marketOf(g,m,s){const qs=Object.keys(g.books||{}).map(b=>quoteOf(g,b,m,s)).filter(q=>q&&fresh(q));if(!qs.length)return null;
 let pool=qs;if(m!=='ml'){const count=new Map();for(const q of qs)count.set(Number(q.line_value),(count.get(Number(q.line_value))||0)+1);const line=[...count.entries()].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0][0];pool=qs.filter(q=>Number(q.line_value)===line);}
 const ps=pool.map(q=>1/dec(Number(q.american_odds))).sort((a,b)=>a-b),p=ps.length%2?ps[ps.length>>1]:(ps[ps.length/2-1]+ps[ps.length/2])/2;
 const o=p>=.5?-Math.round(100*p/(1-p)):Math.round(100*(1-p)/p);return {q:{american_odds:o,line_value:pool[0].line_value},n:qs.length};}
function cell(g,book,m,s,best,sub){const q=quoteOf(g,book,m,s);
 if(!q)return '<span class="px na" title="'+esc(g.state==='in'?bookName(book)+' has no live price for this game.':bookName(book)+' has no price posted.')+'">—'+(g.state==='in'&&!g.final?'<small>No live price</small>':'')+'</span>';
 const ok=fresh(q);
 // in play a quote that is not fresh is not a price: no number at all, just why (a delayed in-play quote can be minutes old)
 if(g.state==='in'&&!ok){
  // In play, a quote past the 30 s budget is not a price you can act on: it is never best and never a ticket. Seen
  // within the last 90 s it still shows its number, dimmed, with its age; older than that only why it is missing.
  const ageS=Math.round((Date.now()-Date.parse(q.source_observed_at||q.provider_received_at))/1000);
  if(q.market_status==='active'&&!q.conflicted&&Number.isFinite(ageS)&&ageS>=0&&ageS<=90){const m0=lineMain(m,s,q),o0=american(Number(q.american_odds));
   return '<span class="px num old" title="'+esc(bookName(book)+': last seen '+ageS+'s ago, past the 30 s in-play budget. Shown for reference; not a best price and not a ticket.')+'">'+esc(m0)+'<small>'+esc((m!=='ml'?o0+' · ':'')+ageS+'s')+'</small></span>';}
  return '<span class="px na" title="'+esc(bookName(book)+': its in-play quote is delayed or paused, so no number is shown.')+'">—<small>'+(q.market_status!=='active'?'Paused':'Delayed')+'</small></span>';}
 const isBest=!!(ok&&best&&(best.book===book||(Number(q.american_odds)===Number(best.q.american_odds)&&(m==='ml'||Number(q.line_value)===Number(best.q.line_value))))),main=lineMain(m,s,q),odds=american(Number(q.american_odds));
 const smalls=(m!=='ml'?odds+' ':'')+(sub||'');const label=bookName(book)+' · '+g.away.abbr+' @ '+g.home.abbr+' · '+selection(g,m,s,q)+' '+odds+(isBest?' · best price':'')+(ok?'':' · reference only');
 const cls='px num'+(isBest?' best':'')+(ok?'':' old')+myBkCls(book);
 if(!ok)return '<span class="'+cls+'" title="'+esc(label+' · '+(q.market_status!=='active'?'Paused':'Delayed or stale'))+'">'+esc(main)+'<small>'+esc((m!=='ml'?odds+' · ':'')+(q.market_status!=='active'?'Paused':'Delayed'))+'</small></span>';
 const html='<button type="button" class="'+cls+'" data-ticket="'+esc([g.id,book,m,s].join('|'))+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+esc(main)+(smalls.trim()?'<small>'+esc(smalls.trim())+'</small>':'')+'</button>';
 return window.BoardHandoff?BoardHandoff.cell(q,{sport:'nhl',gid:g.id,book,market:m,side:s,label},html):html;}
function marketCell(g,m,s){const mk=marketOf(g,m,s);if(!mk)return '<span class="px na">—'+(g.state==='in'&&!g.final?'<small>No live price</small>':'')+'</span>';const q=mk.q;return '<span class="px num mkt" title="'+esc('Market: the median fresh price across '+mk.n+' book'+(mk.n===1?'':'s')+'. Not a price you can take.')+'">'+esc(lineMain(m,s,q))+'<small>'+esc((m!=='ml'?american(q.american_odds)+' · ':'')+mk.n+' bk')+'</small></span>';}
function modelSide(g,s){const p=modelHome(g);if(p==null||NH.market!=='ml')return '—';return signed(fairAm(s==='home'?p:1-p));}
function teamLine(g,side){const t=g[side];const trail=g.state!=='pre'&&g.home.score!=null&&g.away.score!=null&&g.home.score!==g.away.score&&(side==='home'?g.home.score<g.away.score:g.away.score<g.home.score);return '<span class="nb-tm'+(trail?' trail':'')+'">'+(t.logo?'<img src="'+esc(t.logo)+'" alt="" loading="lazy">':'<span class="team-monogram">'+esc(t.abbr)+'</span>')+'<span class="nb-nm"><b>'+esc(t.abbr)+'</b><span>'+esc(t.name)+'</span></span><span class="nb-sc num">'+(g.state==='pre'?'':t.score??'')+'</span></span>';}
function statusHTML(g){return g.state==='in'?'<b class="nb-live"><i class="dot"></i>'+esc(gameState(g))+'</b>':'<b>'+esc(gameState(g))+'</b>';}
function tableHTML(games,books){const m=NH.market,[s1,s2]=SIDES(m);
 const head='<thead><tr><th class="l stk">Matchup</th><th class="mdl-th" title="'+esc(MODEL_TIP[m])+'">Model</th><th title="The median fresh price across the books">Market</th><th>Best</th>'+books.map(b=>'<th data-bk="'+esc(b)+'" data-bk-move tabindex="0"'+(isMyBook(b)?' class="my-bk"':'')+' title="'+esc(bookName(b)+(isMyBook(b)?' · one of my books':'')+' · drag, or Alt+Arrow, to move this column')+'">'+myBkStar(b)+esc(bookName(b))+'</th>').join('')+'<th>Replays</th></tr></thead>';
 const rows=games.map(g=>{const b1=bestOf(g,m,s1),b2=bestOf(g,m,s2),clips=(g.goals||[]).filter(x=>x.clip).length,p=modelHome(g);
  const tip=p==null?(g.state!=='pre'&&!g.final?'The model is hidden while a game is in play.':(g.vas&&g.vas.reason)||'No model read for this game yet.'):MODEL_TIP[m];
  return '<tr data-game-row="'+esc(g.id)+'"><td class="l stk"><button type="button" class="nb-mu" data-game="'+esc(g.id)+'" aria-label="'+esc(g.away.name+' at '+g.home.name+': game room')+'"><span class="nb-st">'+statusHTML(g)+(g.preseason?'<small>Preseason</small>':'')+'</span><span class="nb-tms">'+teamLine(g,'away')+teamLine(g,'home')+'</span></button></td>'
   +'<td class="mdl-td" title="'+esc(tip)+'"><div class="st2"><span class="px num mdl">'+modelSide(g,s1)+'</span><span class="px num mdl">'+modelSide(g,s2)+'</span></div></td>'
   +'<td><div class="st2">'+marketCell(g,m,s1)+marketCell(g,m,s2)+'</div></td>'
   +'<td><div class="st2">'+(b1?cell(g,b1.book,m,s1,b1,bookName(b1.book)):'<span class="px na">—</span>')+(b2?cell(g,b2.book,m,s2,b2,bookName(b2.book)):'<span class="px na">—</span>')+'</div></td>'
   +books.map(b=>'<td'+(isMyBook(b)?' class="my-bk"':'')+'><div class="st2">'+cell(g,b,m,s1,b1)+cell(g,b,m,s2,b2)+'</div></td>').join('')
   +'<td>'+(clips?'<button type="button" class="goal-watch" data-goals="'+esc(g.id)+'"><span class="play-glyph">▶</span> '+clips+'</button>':'<span class="clip-pending">'+(g.state==='pre'?'After puck drop':'Pending')+'</span>')+'</td></tr>';}).join('');
 return '<div class="nb-wrap" tabindex="0" role="region" aria-label="Every sportsbook. Scroll sideways for all books."><table class="nb-table has-model">'+head+'<tbody>'+rows+'</tbody></table></div>';}
function phoneHTML(games){const m=NH.market,[s1,s2]=SIDES(m),pb=NH.phBook;
 const head='<div class="nb-hd" aria-hidden="true"><span>'+MKT_NAME[m]+'</span><span>'+(pb==='mkt'?'Market':myBkStar(pb)+esc(bookName(pb)))+'</span><span>Best</span></div>';
 return '<div class="nb-card">'+head+games.map(g=>{const row=(side,ps)=>{const b=bestOf(g,m,ps);return '<div class="nb-r">'+teamLine(g,side)+(pb==='mkt'?marketCell(g,m,ps):cell(g,pb,m,ps,null))+(b?cell(g,b.book,m,ps,b,(isMyBook(b.book)?'★':'')+bookName(b.book)):'<span class="px na">—</span>')+'</div>';};
  const clips=(g.goals||[]).filter(x=>x.clip).length;
  return '<div class="nb-g" data-game-row="'+esc(g.id)+'">'+row('away',s1)+row('home',s2)+'<div class="nb-f">'+modelFoot(g)+statusHTML(g)+(g.preseason?'<span>Preseason</span>':'')+(clips?'<button type="button" class="goal-watch" data-goals="'+esc(g.id)+'"><span class="play-glyph">▶</span> Goals '+clips+'</button>':'')+'<button type="button" class="nb-room" data-game="'+esc(g.id)+'">Game room <span aria-hidden="true">›</span></button></div></div>';}).join('')+'</div>';}
// My books (design/mybooks.js): "My books only" filters the columns; the order is yours, or your books first.
const arrangeBooks=keys=>window.MyBooks&&MyBooks.arrange?MyBooks.arrange(keys.map(key=>({key}))).map(b=>b.key):keys;
function boardHTML(shown){const books=arrangeBooks(boardBooks(shown));const live=shown.filter(g=>g.state==='in'),soon=shown.filter(g=>g.state==='pre'&&!g.final),done=shown.filter(g=>g.final||g.state==='post');
 const sec=(title,list,note)=>list.length?'<div class="nb-grp"><h2>'+esc(title)+'</h2><span>'+list.length+' game'+(list.length===1?'':'s')+(note?' · '+note:'')+'</span></div>'+phoneHTML(list)+tableHTML(list,books):'';
 const bar=window.MyBooks&&MyBooks.viewBarHTML&&shown.length?'<div class="odds-bkv">'+MyBooks.viewBarHTML(NH.books.filter(b=>b.key!=='cons'&&b.key!=='open'))+'</div>':'';
 return bar+sec('Live',live,'in-play prices only')+sec('Up next',soon)+sec('Final',done,'prices closed');}
function syncPhBook(){const el=$('nh-phbook');if(!el)return;const keys=boardBooks([...NH.games.values()]);if(NH.phBook!=='mkt'&&!keys.includes(NH.phBook))keys.unshift(NH.phBook);const html='<option value="mkt">Market</option>'+keys.map(k=>'<option value="'+esc(k)+'"'+(k===NH.phBook?' selected':'')+'>'+(isMyBook(k)?'★ ':'')+esc(bookName(k))+'</option>').join('');if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html;}el.value=NH.phBook;}
function headline(games,live){const goals=games.reduce((n,g)=>n+(g.goals||[]).length,0),d=NH.selected||NH.date,today=d===NH.date;
 let when='';try{when=new Date(d+'T12:00:00').toLocaleDateString([],{weekday:'long',month:'long',day:'numeric'});}catch{}
 $('nh-dayline').innerHTML='<span class="league-mark">NHL</span>'+(live.length?'<span class="dot"></span>':'')+esc((today?'Today · ':'')+when)+(games.some(g=>g.preseason)?' · Preseason':'');
 $('nh-title').textContent=goals?goals+' goal'+(goals===1?'':'s')+(today?' tonight':''):games.length?games.length+' game'+(games.length===1?'':'s')+(today?' tonight':''):'No games';}

/* ================================================================ latest goal (hero)
   The newest official NHL clip on the slate, playing muted and looping like MLB's latest home run, with 1×, ½ and ¼
   speed and the recent goals beside it. Clips resolve in the browser through replays.js (Brightcove playback: MP4, or
   HLS where only that plays, e.g. Safari). If a clip cannot play here it falls back to "Open on NHL.com", never blank. */
NH.seen=new Map();NH.hero={clip:null,pinned:false,ctl:null,video:null,rate:1};
function allGoals(){const now=Date.now(),out=[];for(const g of NH.games.values())for(const x of g.goals||[]){if(!NH.seen.has(x.id))NH.seen.set(x.id,now);out.push({...x,g});}
 const clock=t=>{const [a,b]=String(t||'0:0').split(':').map(Number);return (a||0)*60+(b||0);};
 return out.sort((a,b)=>NH.seen.get(b.id)-NH.seen.get(a.id)||(b.g.state==='in')-(a.g.state==='in')||Date.parse(b.g.start)-Date.parse(a.g.start)||(b.period||0)-(a.period||0)||clock(b.time)-clock(a.time));}
function goalLine(x){return x.team+' · P'+x.period+' '+x.time+' · '+x.g.away.abbr+' '+(x.away??'–')+'–'+(x.home??'–')+' '+x.g.home.abbr;}
function heroPause(){const v=NH.hero.video;if(v&&!v.paused){v.pause();NH.hero.wasPlaying=true;}}
function heroResume(){const v=NH.hero.video;if(v&&NH.hero.wasPlaying){NH.hero.wasPlaying=false;v.play().catch(()=>{});}}
function heroRate(r){const v=NH.hero.video;NH.hero.rate=r;if(v)v.playbackRate=r;document.querySelectorAll('[data-hero-rate]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.heroRate)===r)));}
function heroFallback(x,why){const box=document.querySelector('#nh-hero .nh-hero-v');if(!box)return;NH.hero.video=null;box.innerHTML='<a class="nh-hero-fb" href="'+esc(x.url||'https://www.nhl.com/video/')+'" target="_blank" rel="noopener"><span class="play-glyph">▶</span><strong>'+esc(x.player)+'</strong><span>'+esc(goalLine(x))+'</span><em>'+esc(why)+' Open on NHL.com ↗</em></a>';}
async function loadHero(x){NH.hero.ctl?.abort();const ctl=new AbortController();NH.hero.ctl=ctl;NH.hero.clip=x.clip;const el=$('nh-hero');
 el.innerHTML='<div class="nh-hero-h"><span class="nh-hero-k"><i class="dot"></i>'+(NH.hero.pinned?'Goal replay':'Latest goal')+'</span><span class="nh-hero-m">'+esc('P'+x.period+' '+x.time+(x.strength&&x.strength!=='ev'?' · '+String(x.strength).toUpperCase():''))+'</span></div>'
  +'<div class="nh-hero-v"><video id="nh-hero-video" muted autoplay loop playsinline preload="metadata" aria-label="'+esc(x.player+' goal, official NHL replay')+'"></video><div class="nh-hero-cap"><strong>'+esc(x.player)+'</strong><span>'+esc(goalLine(x))+'</span></div></div>'
  +'<div class="nh-hero-ctl"><span>Speed</span>'+[1,.5,.25].map(r=>'<button type="button" data-hero-rate="'+r+'" aria-pressed="'+(r===NH.hero.rate)+'">'+(r===1?'1×':r===.5?'½×':'¼×')+'</button>').join('')+'<button type="button" class="nh-hero-room" data-goals="'+esc(x.g.id)+'">Game room replays ›</button>'+(x.url?'<a class="nh-hero-nhl" href="'+esc(x.url)+'" target="_blank" rel="noopener">NHL.com ↗</a>':'')+'</div>';
 const v=$('nh-hero-video');NH.hero.video=v;v.addEventListener('error',()=>{if(NH.hero.video===v)heroFallback(x,'This replay will not play here.');});
 v.addEventListener('loadedmetadata',()=>{v.playbackRate=NH.hero.rate;});
 try{const media=await NHLReplay.resolve(x.clip,{signal:ctl.signal});if(ctl.signal.aborted||NH.hero.video!==v)return;v.src=media.src;if(media.poster)v.poster=media.poster;v.load();v.playbackRate=NH.hero.rate;if(!NH.dialogId)v.play().catch(()=>{});}
 catch(e){if(!ctl.signal.aborted)heroFallback(x,e&&e.code==='ACCESS_DENIED'?'The NHL limits this replay by region.':'The replay is not available to play here.');}}
function renderHero(){const goals=allGoals(),clips=goals.filter(x=>x.clip),el=$('nh-hero');
 if(!clips.length){NH.hero.ctl?.abort();NH.hero.clip=null;NH.hero.video=null;const next=[...NH.games.values()].filter(g=>g.state==='pre').sort((a,b)=>a.start.localeCompare(b.start))[0];const html='<div class="nh-hero-h"><span class="nh-hero-k">Latest goal</span></div><div class="nh-hero-v nh-hero-empty"><span class="play-glyph">▶</span><strong>'+(goals.length?'Replays are on the way':'The next goal plays here')+'</strong><span>'+(goals.length?'The NHL publishes each clip a few minutes after the goal.':next?'First puck drop '+esc(time(next.start))+'. Official NHL clips, muted, with ½ and ¼ speed.':'Official NHL clips, muted, with ½ and ¼ speed.')+'</span></div>';if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html;}}
 else{el.dataset.html='';const pick=(NH.hero.pinned&&clips.find(x=>x.clip===NH.hero.clip))||clips[0];if(pick.clip!==NH.hero.clip)loadHero(pick);}
 const recent=goals.slice(0,8).map(x=>x.clip?'<button type="button" class="nh-rg'+(x.clip===NH.hero.clip?' on':'')+'" data-hero-clip="'+esc(x.clip)+'" aria-label="'+esc('Play '+x.player+' goal')+'"><span class="play-glyph">▶</span><span><strong>'+esc(x.player)+'</strong><small>'+esc(goalLine(x))+'</small></span></button>':'<div class="nh-rg pending"><span class="play-glyph">·</span><span><strong>'+esc(x.player)+'</strong><small>'+esc(goalLine(x))+' · replay pending</small></span></div>').join('');
 const html='<p class="nh-recent-h">Recent goals</p>'+(recent||'<p class="muted">Goals appear here as they are scored.</p>');const side=$('nh-recent');if(side.dataset.html!==html){side.innerHTML=html;side.dataset.html=html;}}
function heroPick(clip){const x=allGoals().find(g=>g.clip===clip);if(!x)return;NH.hero.pinned=true;loadHero(x);document.querySelectorAll('.nh-rg').forEach(b=>b.classList.toggle('on',b.dataset.heroClip===clip));}

function paint(){refreshGoals();myBooksPanel();syncPhBook();const games=[...NH.games.values()].sort((a,b)=>a.start.localeCompare(b.start));const live=games.filter(g=>g.state==='in');slateOverview(games,live);headline(games,live);if(window.NHVas)NHVas.render(games);$('slate-status').textContent=games.length+' games · '+live.length+' live'+(games.some(g=>g.preseason)?' · Preseason':'');if(NH.view==='bets'){BoardPortfolioView.mount($('portfolio'),{sport:'nhl',currentBets:NH.bets,currentGames:[...NH.games.values()],gameOf:id=>NH.games.get(String(id)),onNew:()=>ticket(),resultsHTML:()=>'<button class="detail-button" data-manage>Update NHL ticket results</button>'});return;}
 renderHero();
 const shown=NH.view==='live'?live:games;const html=shown.length?boardHTML(shown):'<div class="empty">'+(NH.view==='live'?'No games live on this slate.':'No NHL games on this date.')+'</div>';
 const list=$('game-list');if(list.dataset.html!==html){const pos=[...list.querySelectorAll('.nb-wrap')].map(w=>w.scrollLeft);if(typeof BoardMorph==='function')BoardMorph(list,html);else list.innerHTML=html;list.dataset.html=html;list.querySelectorAll('.nb-wrap').forEach((w,i)=>{if(pos[i]&&w.scrollLeft!==pos[i])w.scrollLeft=pos[i];});}
}
function route(){NH.view=['live','bets'].includes(location.hash.slice(1))?location.hash.slice(1):'board';$('board-view').hidden=NH.view==='bets';$('bets-view').hidden=NH.view!=='bets';document.querySelectorAll('.nh-tabs a').forEach(a=>{const on=a.hash==='#'+NH.view;a.classList.toggle('on',on);if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});if(NH.view==='bets')heroPause();else heroResume();paint();}

function goalieCard(g,side){const rows=g.goalies?.[side]||[];return '<section class="detail-section"><h3>'+esc(g[side].abbr)+' · Goaltending</h3>'+(rows.length?rows.map(x=>'<p><strong>'+esc(x.name)+'</strong><br><span class="muted">'+(x.starterConfirmed?'Confirmed starter':x.appeared?'Appeared · '+esc(x.toi)+' TOI':'Rostered · starter unconfirmed')+' · '+(x.saves??'—')+' saves / '+(x.shots??'—')+' shots</span></p>').join(''):'<p class="muted">Starter confirmation unavailable.</p>')+'<p class="muted">GSAA comparison pending. A roster listing is not starter confirmation.</p></section>';}
function modelStatus(a){if(a?.model?.status==='VALIDATED_BASELINE')return 'Baseline validated';const reasons=a?.reasonCodes||[];if(reasons.includes('REGULAR_SEASON_ONLY'))return 'Regular season only';if(reasons.includes('PREGAME_ONLY'))return 'Pregame model only';if(reasons.some(r=>r.endsWith('_STARTER_UNCONFIRMED')))return 'Starter confirmation needed';if(reasons.some(r=>r.endsWith('_SAMPLE_SMALL')))return 'More game history needed';if(reasons.includes('MODEL_LOOKAHEAD')||reasons.includes('MODEL_VALIDATION_EXPIRED'))return 'Validation needs updating';if(reasons.includes('MODEL_ARTIFACT_UNAVAILABLE')||reasons.includes('MODEL_NOT_VALIDATED'))return 'Awaiting model validation';return 'Awaiting verified inputs';}
function valuation(g){const market=NH.market,sides=market==='t'?['over','under']:['away','home'];let rows=[];for(const [book,L]of Object.entries(g.books||{}))for(const side of sides){const q=L.integrity?.[market]?.[side];if(q)rows.push({book,side,q});}return '<div class="table-wrap"><table class="val-table"><thead><tr><th>Asset / book</th><th>Market</th><th>Fair price</th><th>Edge</th><th>VAS</th><th>Units</th></tr></thead><tbody>'+rows.slice(0,12).map(({book,side,q})=>'<tr><td>'+esc(selection(g,market,side,q))+'<br><small>'+esc(bookName(book))+'</small></td><td>'+price(g,book,market,side)+'</td><td>—</td><td>—</td><td>Pending</td><td>0.0u</td></tr>').join('')+'</tbody></table></div>';}
function chart(goals){if(!goals.length)return '<p class="muted">The score chart starts with the first goal.</p>';const max=Math.max(1,...goals.flatMap(g=>[g.home||0,g.away||0])),points=side=>['20,125',...goals.map((g,i)=>(20+(i+1)*660/goals.length)+','+(125-(g[side]||0)*100/max))].join(' ');return '<svg class="score-chart" viewBox="0 0 700 155" role="img" aria-label="Goals by scoring event: away in blue, home in gold"><path d="M20 15 V125 H680" fill="none" stroke="currentColor" opacity=".2"/><polyline points="'+points('away')+'" fill="none" stroke="#4669A2" stroke-width="3"/><polyline points="'+points('home')+'" fill="none" stroke="#B88722" stroke-width="3"/>'+goals.map((g,i)=>'<g><circle cx="'+(20+(i+1)*660/goals.length)+'" cy="'+(125-(g[g.team===NH.detail?.home.abbr?'home':'away']||0)*100/max)+'" r="5" fill="currentColor"><title>'+esc('P'+g.period+' '+g.time+' · '+g.player+' · '+g.away+'–'+g.home)+'</title></circle></g>').join('')+'<text x="20" y="150" fill="currentColor" font-size="11">AWAY — BLUE</text><text x="560" y="150" fill="currentColor" font-size="11">HOME — GOLD</text></svg>';}
function goalRows(g){return (g.goals||[]).slice().reverse().map(x=>'<div class="goal-row"><span class="goal-time">P'+x.period+'<small>'+esc(x.time)+'</small></span><div class="goal-scorer"><strong>'+esc(x.player)+'</strong><small>'+esc(x.team)+' · '+x.away+'–'+x.home+(x.strength?' · '+esc(x.strength):'')+'</small></div>'+(x.clip?'<button class="replay-choice" data-replay="'+x.clip+'" aria-label="Play '+esc(x.player)+' goal">▶</button>':'<span class="clip-pending">Pending</span>')+'</div>').join('')||'<div class="replay-empty"><strong>The next moment starts here.</strong><p>Goal replays appear when the NHL publishes them.</p></div>';}
function roomTab(tab){const watch=tab==='replays';$('nh-room-overview').hidden=watch;$('nh-room-replays').hidden=!watch;document.querySelectorAll('[data-room-tab]').forEach(b=>{const selected=b.dataset.roomTab===tab;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;});if(!watch)NH.player?.pause();}
async function openGame(id,watch=false){try{heroPause();const g=await request('api/game/'+id);disposeReplay();NH.detail=g;NH.dialogId=id;const a=g.analysis;
 const scoreboard='<div class="room-scoreboard"><div>'+ (g.away.logo?'<img src="'+esc(g.away.logo)+'" alt="">':'')+'<strong>'+esc(g.away.abbr)+'</strong><span>'+esc(g.away.name)+'</span></div><div class="room-score"><span>'+esc(gameState(g))+'</span><strong>'+(g.state==='pre'?'vs':(g.away.score??'–')+' <i>:</i> '+(g.home.score??'–'))+'</strong><small>'+esc(g.venue)+'</small></div><div>'+ (g.home.logo?'<img src="'+esc(g.home.logo)+'" alt="">':'')+'<strong>'+esc(g.home.abbr)+'</strong><span>'+esc(g.home.name)+'</span></div></div>';
 $('game-detail').innerHTML='<p class="eyebrow">NHL GAME ROOM'+(g.preseason?' · PRESEASON':'')+'</p>'+scoreboard+'<div class="room-tabs" role="tablist" aria-label="Game room"><button id="nh-tab-overview" role="tab" data-room-tab="overview" aria-controls="nh-room-overview">Matchup</button><button id="nh-tab-replays" role="tab" data-room-tab="replays" aria-controls="nh-room-replays">Goal replays <span>'+(g.goals||[]).filter(x=>x.clip).length+'</span></button></div><div id="nh-room-overview" role="tabpanel" aria-labelledby="nh-tab-overview"><div class="detail-grid">'+goalieCard(g,'away')+goalieCard(g,'home')+'</div><section class="detail-section"><p class="eyebrow">THE SCHEDULE</p><h3>Rest & readiness</h3><div class="rest-grid">'+['away','home'].map(side=>'<div><strong>'+esc(g[side].abbr)+'</strong><span>'+(g.schedule?.[side]?.backToBack?'Back-to-back':g.schedule?.[side]?.restDays==null?'History unavailable':g.schedule[side].restDays+' rest days')+'</span>'+(g.schedule?.[side]?.threeInFour?'<small>Third game in four days</small>':'')+'</div>').join('')+'</div></section>'+injurySection(g)+refSection(g)+'<details class="analysis-fold"><summary>Model & pricing <span>'+esc(modelStatus(a))+'</span></summary><div class="analysis-body"><span class="model-status">'+esc(a.status)+'</span><p><strong>'+esc(a.script)+'</strong></p><p class="muted">'+esc(a.reasons.join(' '))+'</p>'+valuation(g)+'<p class="muted"><strong>Failure mode:</strong> '+esc(a.failureMode)+'</p></div></details></div><div id="nh-room-replays" role="tabpanel" aria-labelledby="nh-tab-replays"><section id="nh-goals" class="replay-room"><div class="replay-stage"><div id="goal-replay"><div class="replay-empty"><span class="empty-play">▶</span><strong>'+(g.goals?.some(x=>x.clip)?'Choose a goal to replay':'Waiting for the first replay')+'</strong><p>Official NHL clips. Your speed.</p></div></div><div class="moment-chart"><p class="eyebrow">HOW THE GAME UNFOLDED</p>'+chart(g.goals||[])+'</div></div><aside class="replay-feed"><p class="eyebrow">GOAL FEED · LATEST FIRST</p><div class="goal-list">'+goalRows(g)+'</div></aside></section></div>';
 roomTab(watch?'replays':'overview');$('game-dialog').showModal();$('game-dialog').scrollTop=0;
 if(watch){const clip=(g.goals||[]).filter(x=>x.clip).at(-1)?.clip;if(clip)await replay(clip,true);}
 }catch(e){toastText(e.message);}}

function disposeReplay(){NH.replayRequest?.abort();NH.replayRequest=null;const p=NH.player;NH.player=null;if(p){p.pause();p.removeAttribute('src');p.load();}}
async function replay(clip,autoplay=false){
 const goal=NH.detail?.goals?.find(g=>g.clip===clip);if(!goal)return;
 disposeReplay();const controller=new AbortController();NH.replayRequest=controller;
 const el=$('goal-replay');el.innerHTML='<div class="replay"><video id="nhl-video" controls playsinline preload="metadata" aria-label="'+esc(goal.player+' goal replay')+'"></video><div class="replay-controls"><span>Speed</span>'+[.25,.5,1].map(r=>'<button data-rate="'+r+'" aria-pressed="'+(r===1)+'" disabled>'+r+'×</button>').join('')+'<span class="replay-credit">NHL · Official clip</span>'+'</div><p id="replay-status" class="muted" role="status">Loading goal replay…</p></div>';
 const video=$('nhl-video');NH.player=video;
 const active=()=>NH.player===video&&!controller.signal.aborted;
 const status=text=>{if(active())$('replay-status').textContent=text;};
 const speed=()=>{if(!active())return;const rate=video.playbackRate;status(rate===1?'Normal speed':rate+'× slow motion');el.querySelectorAll('[data-rate]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.rate)===rate)));};
 video.addEventListener('loadedmetadata',()=>{if(!active())return;el.querySelectorAll('[data-rate]').forEach(b=>b.disabled=false);status(video.paused?'Tap Play to watch. Choose ½ or ¼ speed anytime.':video.playbackRate===1?'Normal speed':video.playbackRate+'× slow motion');});
 video.addEventListener('playing',speed);video.addEventListener('ratechange',speed);
 video.addEventListener('error',()=>status('Replay unavailable right now. Try the replay again shortly.'));
 try{const media=await NHLReplay.resolve(clip,{signal:controller.signal});if(!active())return;
  video.src=media.src;if(media.poster)video.poster=media.poster;video.load();
  if(autoplay&&!$('nh-room-replays').hidden)await video.play().catch(()=>status('Tap Play to watch.'));
 }catch(e){if(!controller.signal.aborted)status('Replay unavailable right now. Try the replay again shortly.');}
}
function ticket(d){const g=NH.games.get(String(d?.gid))||[...NH.games.values()][0];if(!g){toastText('Load a slate before logging a ticket.');return;}const selected={gid:g.id,market:d?.market||NH.market,side:d?.side||'away',book:d?.book||'mgm',line:d?.line??'',odds:d?.odds??''};$('ticket-detail').innerHTML='<p class="eyebrow">YOUR ACTUAL TICKET</p><h2>Log an NHL bet</h2><p class="muted">Full-game markets only. Opening a sportsbook never records a placed bet.</p><form id="nh-ticket" class="ticket-form"><label class="full">Game<select name="gid">'+[...NH.games.values()].map(x=>'<option value="'+x.id+'"'+(x.id===g.id?' selected':'')+'>'+esc(x.away.abbr+' @ '+x.home.abbr)+'</option>').join('')+'</select></label><label>Market<select name="market">'+[['ml','Moneyline'],['s','Puck line'],['t','Total']].map(([v,l])=>'<option value="'+v+'"'+(v===selected.market?' selected':'')+'>'+l+'</option>').join('')+'</select></label><label>Selection<select name="side">'+['away','home','over','under'].map(s=>'<option'+(s===selected.side?' selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Sportsbook<select name="book">'+NH.books.map(b=>'<option value="'+b.key+'"'+(b.key===selected.book?' selected':'')+'>'+esc(b.name)+'</option>').join('')+'</select></label><label>Line (spread / total)<input name="line" type="number" step="0.5" value="'+esc(selected.line)+'"></label><label>Actual American odds<input name="odds" type="number" required value="'+esc(selected.odds)+'"></label><label>Stake ($)<input name="stake" type="number" step="0.01" min="0.01" required></label><label class="full">Actual wager time<input name="placed" type="datetime-local" required></label><label class="full confirm"><input name="confirmed" type="checkbox" required> I placed this ticket at the sportsbook.</label><button class="full" type="submit">Save my ticket</button><p class="full muted">Book settlement varies, including shootouts. Mark the result after your book settles. No earned CLV without a verified entry snapshot.</p></form>';$('ticket-dialog').showModal();$('nh-ticket').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),game=NH.games.get(f.get('gid')),m=f.get('market'),side=f.get('side');const leg={gid:game.id,mkt:m,side,line:m==='ml'?null:num(f.get('line')),odds:Number(f.get('odds')),start:game.start,matchup:game.away.abbr+' @ '+game.home.abbr,label:selection(game,m,side,{line_value:num(f.get('line'))})};try{await request('api/bets',{method:'POST',body:JSON.stringify({book:f.get('book'),stake:Number(f.get('stake')),odds:leg.odds,legs:[leg],placed:new Date(f.get('placed')).toISOString(),confirmedPlaced:true})});$('ticket-dialog').close();NH.bets=(await request('api/bets'));BoardPortfolio.invalidate('nhl');paint();toastText('Ticket saved.');}catch(err){toastText(err.message);}};}
function manage(){const html=NH.bets.map(b=>'<div class="goal-row"><div><strong>'+esc(b.legs[0]?.label)+' · '+esc(b.book)+'</strong><small>'+esc(b.status)+' · $'+b.stake+'</small></div><select data-settle="'+b.id+'" aria-label="Ticket result"><option value="">Mark result…</option>'+['won','lost','push','void','open'].map(v=>'<option>'+v+'</option>').join('')+'</select>'+(b.status!=='void'?'<button type="button" class="nh-share" data-nh-share="'+esc(b.id)+'" aria-label="Share this ticket">Share</button>':'')+'</div>').join('');$('ticket-detail').innerHTML='<h2>NHL ticket results</h2><p class="muted">Use the result confirmed by your sportsbook.</p>'+ (html||'<p>No NHL tickets logged.</p>');$('ticket-dialog').showModal();}
window.NHLBoard={quote:currentQuote,ticket};
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.heroClip){heroPick(b.dataset.heroClip);return;}if(b.dataset.heroRate){heroRate(Number(b.dataset.heroRate));return;}if(b.hasAttribute('data-close')){b.closest('dialog').close();return;}if(b.hasAttribute('data-manage'))manage();if(b.dataset.market){NH.market=b.dataset.market;document.querySelectorAll('[data-market]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));paint();}if(b.dataset.game)openGame(b.dataset.game);if(b.dataset.goals)openGame(b.dataset.goals,true);if(b.dataset.ticket){const [gid,book,market,side]=b.dataset.ticket.split('|'),q=currentQuote({gid,book,market,side});ticket({gid,book,market,side,line:q?.line_value,odds:q?.american_odds});}if(b.dataset.roomTab){roomTab(b.dataset.roomTab);if(b.dataset.roomTab==='replays'&&!NH.player){const clip=NH.detail?.goals?.filter(x=>x.clip).at(-1)?.clip;if(clip)replay(clip,true);}}if(b.dataset.replay)replay(b.dataset.replay,true);if(b.dataset.rate&&NH.player){const rate=Number(b.dataset.rate);NH.player.playbackRate=rate;$('replay-status').textContent=rate===1?'Normal speed':rate+'× slow motion';document.querySelectorAll('[data-rate]').forEach(x=>x.setAttribute('aria-pressed',String(Number(x.dataset.rate)===rate)));}});
document.addEventListener('change',async e=>{if(e.target.id==='nh-phbook'){NH.phBook=e.target.value;try{localStorage.setItem('nh.phBook',NH.phBook);}catch{}paint();return;}if(e.target.dataset.settle&&e.target.value){try{await request('api/bets/'+e.target.dataset.settle,{method:'PATCH',body:JSON.stringify({status:e.target.value})});NH.bets=(await request('api/bets'));BoardPortfolio.invalidate('nhl');manage();paint();}catch(err){toastText(err.message);}}});
$('slate-date').onchange=async e=>{NH.selected=e.target.value;try{setGames(await request('api/day?date='+NH.selected));}catch(err){toastText(err.message);}};
$('game-dialog').addEventListener('close',()=>{disposeReplay();NH.dialogId=null;heroResume();});
window.addEventListener('hashchange',route);route();
const stream=new EventSource('api/stream');stream.addEventListener('snapshot',e=>{NH.connected=true;setGames(JSON.parse(e.data));});stream.addEventListener('bets',e=>{NH.bets=JSON.parse(e.data);BoardPortfolio.invalidate('nhl');paint();});stream.onerror=()=>{NH.connected=false;$('feed-note').textContent='Reconnecting — check quote times before acting.';paint();};setInterval(()=>{if(!document.hidden)paint();},10000);
if(new URLSearchParams(location.search).get('portfolio')==='new')request('api/day').then(d=>{setGames(d);ticket();});

function refreshGoals(){if(!NH.dialogId)return;const g=NH.games.get(NH.dialogId),el=document.querySelector('#game-detail .goal-list');if(!g||!el)return;NH.detail=g;const html=goalRows(g);if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html;const plot=document.querySelector('.moment-chart');if(plot)plot.innerHTML='<p class="eyebrow">HOW THE GAME UNFOLDED</p>'+chart(g.goals||[]);}const score=document.querySelector('.room-score strong'),phase=document.querySelector('.room-score>span');if(score)score.textContent=g.state==='pre'?'vs':(g.away.score??'–')+' : '+(g.home.score??'–');if(phase)phase.textContent=gameState(g);const count=document.querySelector('#nh-tab-replays span');if(count)count.textContent=(g.goals||[]).filter(x=>x.clip).length;}
document.addEventListener('keydown',e=>{if(!e.target.matches('[data-room-tab]')||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const tabs=[...document.querySelectorAll('[data-room-tab]')],index=tabs.indexOf(e.target),next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;tabs[next].click();tabs[next].focus();});

// Injury report (full league list, server shared/injuries.js) and each book's moneyline opener and close
// (shared/reference-lines.js), in the game room.
function injurySection(g){const R=g.injuryReport;if(!R||!(R.away?.length||R.home?.length))return '';
 const side=s=>'<div><strong>'+esc(g[s].abbr)+'</strong>'+((R[s]||[]).slice(0,10).map(r=>'<p class="inj-r"><b>'+esc(r.status||'')+'</b> '+esc(r.name)+(r.pos?' <small>'+esc(r.pos)+'</small>':'')+(r.comment?'<br><small>'+esc(r.comment)+'</small>':'')+'</p>').join('')||'<p class="muted">No one listed.</p>')+'</div>';
 return '<section class="detail-section"><p class="eyebrow">INJURY REPORT</p><h3>Who is out</h3><div class="rest-grid">'+side('away')+side('home')+'</div></section>';}
function refSection(g){const F=g.reference;if(!F||typeof LinesBoard==='undefined')return '';
 const pre=g.state==='pre'&&!g.final,keys=[...new Set([...Object.keys(F.open||{}),...Object.keys(F.close||{})])];
 const q=(M,i=0)=>M&&M.prices?{line:M.line??null,price:M.prices[i]??null,pHome:LinesBoard.noVig(M.prices),at:M.observed_at?.[i]||null}:null;
 const now=(k,m)=>{if(!pre)return null;const I=g.books?.[k]?.integrity?.[m];if(!I)return null;const a=Number(I[m==='t'?'over':'home']?.american_odds),b=Number(I[m==='t'?'under':'away']?.american_odds);if(!Number.isFinite(a))return null;
  if(m==='ml'){const p=LinesBoard.noVig([a,b]);return p==null?null:{price:a,pHome:p};}const v=Number(I[m==='t'?'over':'home']?.line_value);return Number.isFinite(v)?{line:v,price:a}:null;};
 const rows=m=>keys.map(k=>({key:k,name:k.toUpperCase(),open:q(F.open?.[k]?.[m]),now:now(k,m),close:q(F.close?.[k]?.[m])})).filter(r=>r.open||r.close);
 return LinesBoard.html('h'+g.id,{home:g.home.abbr,away:g.away.abbr,history:F.history||null,start:Date.parse(g.start),markets:{ml:{label:'Moneyline',rows:rows('ml')},s:{label:'Puck line',rows:rows('s')},t:{label:'Total',rows:rows('t')}}});}
// Share a ticket (NHL): the pick, price, book and game in words with a board link, through the system share sheet
// (iPhone, Mac) or copied where there is none. Shared helper: BoardPortfolioView.share (design/portfolio-view.js).
document.addEventListener('click',async e=>{const b=e.target.closest&&e.target.closest('[data-nh-share]');if(!b)return;e.preventDefault();
 const t=NH.bets.find(x=>x.id===b.dataset.nhShare),K=window.BoardPortfolioView&&BoardPortfolioView.share;if(!t||!K)return;const l=t.legs[0]||{},url=location.origin+'/nhl/';
 const text=K.text({pick:t.legs.length>1?t.legs.length+'-leg parlay':l.label,odds:Number.isFinite(t.odds)?american(t.odds):'',book:t.book,matchup:l.matchup||'',status:t.status==='open'?'':t.status.charAt(0).toUpperCase()+t.status.slice(1),url});
 const r=await K.send({title:'My bet',text});if(r==='shared'||r==='aborted')return;toastText(await K.copyText(text)?'Ticket copied. Paste it into Messages, Mail or a chat.':'Sharing isn’t available in this browser.');});

// No prices today? Books post NHL lines a few days out and often skip preseason games entirely, so an empty slate
// is the books, not the board. Say so, and offer the next day that has prices (looked up once per day, up to 10 ahead).
const NH_NEXT={};
async function nhNextPriced(from){if(NH_NEXT[from]!==undefined)return NH_NEXT[from];NH_NEXT[from]=null;const d0=Date.parse(from+'T12:00:00Z');
 for(let i=1;i<=10;i++){const day=new Date(d0+i*86400000).toISOString().slice(0,10);try{const d=await request('api/day?date='+day);const gs=d.week?.games||[];const books=new Set(gs.flatMap(g=>Object.keys(g.books||{})));if(gs.length&&books.size>=3){NH_NEXT[from]={day,games:gs.length,books:books.size};break;}}catch{break;}}
 return NH_NEXT[from];}
async function nhEmptyNote(){const list=$('game-list');if(!list||!NH.date)return;const games=[...NH.games.values()],books=new Set(games.flatMap(g=>Object.keys(g.books||{})));let el=$('nh-noprices');
 if(!games.length||books.size>=3||NH.view==='bets'){if(el)el.remove();return;}
 const next=await nhNextPriced(NH.date);if(!el){el=document.createElement('div');el.id='nh-noprices';el.className='nh-noprices';list.before(el);}
 const pre=games.some(g=>g.preseason),when=next?new Date(next.day+'T12:00:00Z').toLocaleDateString([], {weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}):'';
 const html='<b>'+(books.size?'Only '+books.size+' book has':'No books have')+' posted lines for '+(pre?'this preseason slate':'this slate')+' yet.</b> '+(pre?'Most books skip preseason games. ':'Books post NHL lines a few days out. ')+(next?'<button type="button" class="nh-next-btn" data-nh-day="'+esc(next.day)+'">'+esc(when)+': '+next.games+' games, '+next.books+' books →</button>':'');
 if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html;}}
document.addEventListener('click',async e=>{const b=e.target.closest&&e.target.closest('[data-nh-day]');if(!b)return;e.preventDefault();NH.selected=b.dataset.nhDay;const inp=$('slate-date');if(inp)inp.value=NH.selected;try{setGames(await request('api/day?date='+NH.selected));}catch(err){toastText(err.message);}});
setInterval(()=>{nhEmptyNote().catch(()=>{});},1500);

;
