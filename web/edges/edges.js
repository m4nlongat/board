// Edges: the live list, its filters and the detail panel. Rows arrive from /api/opportunities/stream; one bet's price at
// every book comes from /api/edges/market. The pure parts (search, filtering, grouping, prices) are exported for tests.
(function (root) {
  'use strict';
  const SPORTS = { nfl: 'NFL', ncaaf: 'NCAAF', mlb: 'MLB', nhl: 'NHL' }, MARKETS = { s: 'Spread', t: 'Total', ml: 'Moneyline' };
  const SHARP = { pin: 'Pinnacle', circa: 'Circa' };
  const NEVADA = ['circa', 'stn', 'boom', 'wynn', 'sp', 'wg', 'czr', 'mgm', 'hardrock'];
  const SOON_MS = 3 * 3600e3;
  const decimal = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
  const am = (x) => (x == null ? '—' : (x > 0 ? '+' : '') + String(x).replace('-', '−'));
  const evp = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}%`;
  const money = (v) => (v < 0 ? '−$' : '+$') + Math.abs(v).toFixed(2);
  // American price for a chance, rounded to the side that pays more, so a break-even is never one cent too generous.
  function breakEven(p) { if (!(p > 0 && p < 1)) return null; const v = Math.ceil(p >= 0.5 ? (-100 * p) / (1 - p) - 1e-9 : (100 * (1 - p)) / p - 1e-9); return v > -100 && v < 100 ? 100 : v === -100 ? 100 : v; }
  function fairPrice(p) { if (!(p > 0 && p < 1)) return null; const v = Math.round(p >= 0.5 ? (-100 * p) / (1 - p) : (100 * (1 - p)) / p); return v === -100 ? 100 : v; }
  // The value left under the least favourable way of removing the fee, at the stricter of the two sharp books.
  const worst = (r) => Math.min(...(r.references || []).map((x) => x.evLow).concat(Number.isFinite(r.evLow) ? r.evLow : []));
  const floorPrice = (r) => breakEven((1 + worst(r) / 100) / decimal(r.odds));
  // My model as one more opinion on the bet: it agrees when the price on offer also pays if my model is right, and my
  // model is close enough to the sharp books to mean something.
  // Past 15% against my model it is far more often missing news than right (the Odds board draws the same line).
  const WILD = 15, wild = (m) => !!m && (m.far || m.ev > WILD);
  const agrees = (r) => !!r.model && !wild(r.model) && r.model.ev > 0;
  const betKey = (r) => [r.sport, r.gameId, r.market, r.label, r.live ? 'live' : ''].join('|');

  // ---------- search ----------
  // "nfl tonight $2 hard rock": words that name a sport, a bet type, a day, a state or a minimum value become filters;
  // everything else must appear in the teams, the bet or the book.
  const WORDS = {
    nfl: ['sport', 'nfl'], ncaaf: ['sport', 'ncaaf'], cfb: ['sport', 'ncaaf'], college: ['sport', 'ncaaf'], mlb: ['sport', 'mlb'], baseball: ['sport', 'mlb'], nhl: ['sport', 'nhl'], hockey: ['sport', 'nhl'],
    spread: ['market', 's'], spreads: ['market', 's'], total: ['market', 't'], totals: ['market', 't'], ml: ['market', 'ml'], moneyline: ['market', 'ml'],
    over: ['side', 'over'], under: ['side', 'under'], live: ['live', true], today: ['day', 0], tonight: ['day', 0], tomorrow: ['day', 1],
    dog: ['price', 'dog'], dogs: ['price', 'dog'], underdog: ['price', 'dog'], underdogs: ['price', 'dog'], fav: ['price', 'fav'], favs: ['price', 'fav'], favorite: ['price', 'fav'], favorites: ['price', 'fav'],
  };
  function parseQuery(text) {
    const out = { words: [], read: [] };
    for (const w of String(text || '').toLowerCase().split(/\s+/).filter(Boolean)) {
      const m = w.match(/^[>+]?\$(\d+(?:\.\d+)?)\+?$/);
      if (m) { out.min = Number(m[1]); out.read.push(`$${m[1]} or more`); continue; }
      const k = Object.hasOwn(WORDS, w) ? WORDS[w] : null;
      if (k && (out[k[0]] === undefined || out[k[0]] === k[1])) {
        if (out[k[0]] === undefined) out.read.push(k[0] === 'sport' ? SPORTS[k[1]] : k[0] === 'market' ? MARKETS[k[1]] : k[0] === 'side' ? (k[1] === 'over' ? 'Overs' : 'Unders') : k[0] === 'live' ? 'Live' : k[0] === 'day' ? (k[1] ? 'Tomorrow' : 'Today') : k[1] === 'dog' ? 'Underdogs' : 'Favorites');
        out[k[0]] = k[1]; continue;
      }
      out.words.push(w); out.read.push(`“${w}”`);
    }
    return out;
  }
  const dayOf = (ms) => new Date(ms).toLocaleDateString('en-CA');
  function matches(r, q, now) {
    if (q.sport && r.sport !== q.sport) return false;
    if (q.market && r.market !== q.market) return false;
    if (q.side && r.side !== q.side) return false;
    if (q.live && !r.live) return false;
    if (q.min != null && !(r.evPct >= q.min)) return false;
    if (q.price && (q.price === 'dog') !== (r.odds > 0)) return false;
    if (q.day != null) { const d = new Date(now); d.setDate(d.getDate() + q.day); if (!r.start || dayOf(Date.parse(r.start)) !== dayOf(d.getTime())) return false; }
    if (q.words.length) { const hay = `${r.away} ${r.home} ${r.label} ${r.bookName} ${r.book}`.toLowerCase(); if (!q.words.every((w) => hay.includes(w))) return false; }
    return true;
  }

  // ---------- filters ----------
  const QUICK = {
    mine: ['My books', (r, c) => c.mine.has(r.book)],
    both: ['Pinnacle and Circa agree', (r) => (r.references || []).length > 1],
    soon: ['Next 3 hours', (r, c) => !r.live && !!r.start && Date.parse(r.start) - c.now <= SOON_MS && Date.parse(r.start) > c.now - 60e3],
    live: ['Live now', (r) => r.live],
    late: ['Book is late', (r) => !!r.refMovedAt],
    model: ['My model agrees', (r) => agrees(r)],
    saved: ['Saved', (r, c) => c.saved.has(betKey(r))],
  };
  const MINS = [[0, 'Any value'], [1, '1% or more'], [2, '2% or more'], [5, '5% or more']];
  // skip: leave one filter out, to count what each choice would show with everything else still on.
  function passes(r, f, c, skip) {
    if (c.hidden.has(betKey(r))) return false;
    if (skip !== 'sport' && f.sport && r.sport !== f.sport) return false;
    if (skip !== 'market' && f.market && r.market !== f.market) return false;
    if (skip !== 'books' && f.books.length && !f.books.includes(r.book)) return false;
    if (skip !== 'min' && f.min && !(r.evPct >= f.min)) return false;
    for (const k of f.quick) if (skip !== k && QUICK[k] && !QUICK[k][1](r, c)) return false;
    return skip === 'q' || matches(r, c.query, c.now);
  }
  // One bet, however many books offer it: the best price leads and the rest sit behind it. When both sides of a number
  // clear the bar only the better side is listed; its panel says so.
  function group(rows) {
    const by = new Map();
    for (const r of [...rows].sort((a, b) => b.evPct - a.evPct || a.id.localeCompare(b.id))) { const k = betKey(r); if (by.has(k)) by.get(k).rows.push(r); else by.set(k, { key: k, lead: r, rows: [r] }); }
    const out = [], drop = new Set(), key = new Map(); for (const g of by.values()) for (const r of g.rows) key.set(r.id, g.key);
    for (const g of by.values()) { if (drop.has(g.key)) continue; out.push(g); for (const r of g.rows) { const o = r.twoWay && key.get(r.twoWay.id); if (o && o !== g.key) drop.add(o); } }
    return out;
  }
  const startMs = (r) => (r.live ? 0 : Date.parse(r.start || '') || Infinity), checkedAt = (r) => r.observedAt || r.deliveredAt;
  const SORT = { value: (a, b) => b.evPct - a.evPct, safe: (a, b) => worst(b) - worst(a), soon: (a, b) => startMs(a) - startMs(b) || b.evPct - a.evPct, fresh: (a, b) => checkedAt(b) - checkedAt(a) };
  const sortGroups = (list, by) => [...list].sort((a, b) => (SORT[by] || SORT.value)(a.lead, b.lead) || a.key.localeCompare(b.key));

  const pure = { parseQuery, matches, passes, group, sortGroups, breakEven, fairPrice, floorPrice, worst, betKey, decimal, agrees, QUICK };
  root.tbEdges = pure;
  if (typeof document === 'undefined') return;   // tests load only the part above

  // ---------- page state ----------
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: lasts for this visit */ } };
  let seed; try { seed = JSON.parse($('seed').textContent); } catch { seed = { rows: [], serverAt: Date.now() }; }
  const names = seed.names || {};
  let rows = new Map(), held = seed.heldBack || 0, revision = -1, es = null, clock = { at: seed.serverAt || Date.now(), local: performance.now() };
  const now = () => clock.at + performance.now() - clock.local;
  const phone = matchMedia('(max-width: 900px)');
  const blank = () => ({ sport: '', market: '', books: [], min: 0, quick: [], q: '', sort: 'value' });
  let f = blank(), sel = null, picked = false, order = [], seen = new Map(), sheet = false, lastGone = null, market = null, marketFor = '', allBooks = false, handledAt = 0, first = true;
  let saved = load('tb_savedEdges') || {}, hidden = load('tb_hiddenEdges') || {};
  if (Array.isArray(saved) || typeof saved !== 'object') saved = {}; if (Array.isArray(hidden) || typeof hidden !== 'object') hidden = {};
  const myBooks = () => { const v = load('tb_myBooks'); const l = Array.isArray(v) ? v.filter((k) => typeof k === 'string') : []; return new Set(l.length ? l : NEVADA); };
  function prune() {
    const t = Date.now(); let a = false, b = false;
    for (const [k, v] of Object.entries(saved)) if (!v || (Date.parse(v.start || '') || v.savedAt) < t - 86400e3) { delete saved[k]; a = true; }
    for (const [k, v] of Object.entries(hidden)) if (!(v > t)) { delete hidden[k]; b = true; }
    if (a) save('tb_savedEdges', saved); if (b) save('tb_hiddenEdges', hidden);
  }
  const ctx = () => ({ now: now(), mine: myBooks(), saved: new Set(Object.keys(saved)), hidden: new Set(Object.keys(hidden)), query: parseQuery(f.q) });
  const valid = (r) => r && typeof r.id === 'string' && SPORTS[r.sport] && MARKETS[r.market] && Number.isFinite(r.odds) && Number.isFinite(r.evPct) && r.eligible === true;
  const current = () => { const t = now(); return [...rows.values()].filter((r) => r.expiresAt > t); };

  // The view lives in the address (so it can be shared or bookmarked) and is remembered for the next visit.
  function readView() {
    const u = new URLSearchParams(location.search), v = load('tb_edgesView') || {}, has = ['sport', 'type', 'books', 'min', 'show', 'q', 'sort'].some((k) => u.has(k));
    const g = has ? { sport: u.get('sport'), market: u.get('type'), books: (u.get('books') || '').split(',').filter(Boolean), min: Number(u.get('min')), quick: (u.get('show') || '').split(',').filter(Boolean), q: u.get('q') || '', sort: u.get('sort') } : v;
    f = { ...blank(), sport: SPORTS[g.sport] ? g.sport : '', market: MARKETS[g.market] ? g.market : '', books: Array.isArray(g.books) ? g.books.filter((b) => /^[a-z0-9_-]{1,48}$/.test(b)) : [], min: MINS.some((m) => m[0] === g.min) ? g.min : 0, quick: Array.isArray(g.quick) ? g.quick.filter((k) => QUICK[k] && k !== 'mine') : [], q: String(g.q || '').slice(0, 80), sort: SORT[g.sort] ? g.sort : 'value' };
    // "My books" is one switch shared with Odds and My Books, unless a shared link says otherwise.
    if (has ? (g.quick || []).includes('mine') : (load('tb_bookView') || {}).mineOnly) f.quick.unshift('mine');
  }
  function writeView() {
    const u = new URLSearchParams(); if (f.sport) u.set('sport', f.sport); if (f.market) u.set('type', f.market); if (f.books.length) u.set('books', f.books.join(',')); if (f.min) u.set('min', f.min); if (f.quick.length) u.set('show', f.quick.join(',')); if (f.q) u.set('q', f.q); if (f.sort !== 'value') u.set('sort', f.sort);
    const s = u.toString().replace(/%2C/g, ','); history.replaceState(history.state, '', location.pathname + (s ? '?' + s : '') + location.hash);
    save('tb_edgesView', { ...f, quick: f.quick.filter((k) => k !== 'mine') });
    const v = load('tb_bookView') || {}; if (!!v.mineOnly !== f.quick.includes('mine')) save('tb_bookView', { ...v, mineOnly: f.quick.includes('mine') });
  }
  function change(patch) { Object.assign(f, patch); order = []; writeView(); if (!picked) sel = null; paint(); }

  // ---------- text ----------
  const ago = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); if (s < 60) return `${s}s`; const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`; };
  const clockOf = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  function starts(r, long) {
    if (r.live) return long ? 'Live now' : 'Live'; const t = Date.parse(r.start || ''); if (!Number.isFinite(t)) return 'Time not set';
    const d = t - now(), time = clockOf(t); if (d <= 0) return long ? `Due to start at ${time}` : 'Starting';
    const inn = d < 3600e3 ? `${Math.max(1, Math.round(d / 60e3))}m` : d < 86400e3 ? `${Math.floor(d / 3600e3)}h ${Math.round((d % 3600e3) / 60e3)}m` : null;
    if (!long) return inn && d < 12 * 3600e3 ? inn : `${new Date(t).toLocaleDateString([], { weekday: 'short' })} ${time}`;
    return `${new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}${inn ? ` · in ${inn}` : ''}`;
  }
  const tier = (v) => (v >= 5 ? 'hi' : v >= 2 ? 'md' : 'lo');
  const ICON = { star: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.8l2.2 4.6 5 .7-3.6 3.5.9 5L10 14.2l-4.5 2.4.9-5L2.8 8.1l5-.7z"/></svg>', hide: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 10S5.2 5 10 5s7.5 5 7.5 5-2.700 5-7.500 5-7.500-5-7.500-5zM4 16 16 4"/></svg>', copy: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="7" width="9.500" height="9.500" rx="2"/><path d="M13 4.500A1.500 1.500 0 0 0 11.500 3H5a2 2 0 0 0-2 2v6.500A1.500 1.500 0 0 0 4.500 13"/></svg>', x: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>' };

  // ---------- filters on screen ----------
  function html(el, s) { if (el && el._h !== s) { el._h = s; el.innerHTML = s; return true; } return false; }
  function paintTools(all, c, shown) {
    const n = (skip, test) => group(all.filter((r) => passes(r, f, c, skip) && test(r))).length;
    const opt = (v, label, count, on, attr) => `<button type="button" ${attr}="${v}" aria-pressed="${on}"${!count && !on && v ? ' class="nil"' : ''}>${label}${v ? `<i>${count}</i>` : ''}</button>`;
    html($('f-sport'), opt('', 'All sports', 0, !f.sport, 'data-sport') + Object.keys(SPORTS).map((k) => opt(k, SPORTS[k], n('sport', (r) => r.sport === k), f.sport === k, 'data-sport')).join(''));
    html($('f-market'), opt('', 'All bets', 0, !f.market, 'data-market') + Object.keys(MARKETS).map((k) => opt(k, MARKETS[k], n('market', (r) => r.market === k), f.market === k, 'data-market')).join(''));
    html($('quick'), Object.entries(QUICK).map(([k, [label, test]]) => { const on = f.quick.includes(k), x = k === 'saved' ? c.saved.size : n(k, (r) => test(r, c)); return !x && !on ? '' : `<button type="button" data-quick="${k}" aria-pressed="${on}"${!x && !on ? ' class="nil"' : ''}>${label}<i>${x}</i></button>`; }).join('') + `<label class="min"><select id="min" aria-label="Minimum value per $100">${MINS.map(([v, l]) => `<option value="${v}"${f.min === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`);
    // Books, with how many bets each would leave.
    const per = {}; for (const r of all) if (passes(r, f, c, 'books')) (per[r.book] ||= new Set()).add(betKey(r)); for (const b of f.books) per[b] ||= new Set();
    const list = Object.keys(per).sort((a, b) => c.mine.has(b) - c.mine.has(a) || per[b].size - per[a].size || a.localeCompare(b));
    $('books-btn').textContent = f.books.length === 1 ? names[f.books[0]] || bookName(f.books[0]) : f.books.length ? `${f.books.length} books` : 'All books'; $('books-btn').classList.toggle('on', !!f.books.length);
    html($('books-menu'), (list.length ? list.map((b) => `<label><input type="checkbox" value="${esc(b)}"${f.books.includes(b) ? ' checked' : ''}><span>${esc(bookName(b))}</span>${c.mine.has(b) ? '<em>Mine</em>' : ''}<i>${per[b].size}</i></label>`).join('') : '<p>No book has a bet in this view.</p>') + `<div class="mfoot">${f.books.length ? '<button type="button" data-clear="books">Show all books</button>' : ''}<a href="/mybooks">Choose my books</a></div>`);
    // What is on, each removable in one press.
    const on = []; const chip = (k, t) => on.push(`<button type="button" class="on" data-clear="${k}" aria-label="Remove filter: ${esc(t)}">${esc(t)}${ICON.x}</button>`);
    if (f.q) chip('q', c.query.read.join(' · ') || f.q); if (f.sport) chip('sport', SPORTS[f.sport]); if (f.market) chip('market', MARKETS[f.market]); for (const b of f.books) chip('book:' + b, bookName(b)); if (f.min) chip('min', `${f.min}% or more`); for (const k of f.quick) chip('quick:' + k, QUICK[k][0]);
    const total = group(all.filter((r) => !c.hidden.has(betKey(r)))).length, hid = new Set(all.map(betKey).filter((k) => c.hidden.has(k))).size;
    html($('status'), `<span><b>${shown}</b>${on.length ? ` of ${total}` : ''} bet${(on.length ? total : shown) === 1 ? '' : 's'}</span>${on.join('')}${on.length > 1 ? '<button type="button" class="txt" data-clear="all">Clear all</button>' : ''}<span class="end">${hid ? `<button type="button" class="txt" data-clear="hidden">${hid} hidden, show</button>` : ''}${held ? `<span title="Pinnacle and Circa price the same number differently enough that the bet beats one but not the other.">${held} held back: Pinnacle and Circa disagree</span>` : ''}</span>`);
  }
  const bookName = (b) => names[b] || [...rows.values()].find((r) => r.book === b)?.bookName || b;

  // ---------- list ----------
  // The mark of the team the bet is on; both teams' for a total. From the leagues' own sites, never guessed.
  const darkNow = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')) !== 'light';
  const logo = (u) => { if (!u || !/^https:\/\/(?:a\.espncdn\.com\/i\/|assets\.nhle\.com\/)/.test(u)) return ''; const src = u.includes('espncdn') ? `https://a.espncdn.com/combiner/i?img=${u.slice(21)}&w=72&h=72` : u.replace(/_(?:light|dark)\.svg$/, darkNow() ? '_dark.svg' : '_light.svg'); return `<img class="lg" src="${esc(src)}" alt="" width="20" height="20" decoding="async" loading="lazy" onerror="this.remove()">`; };
  const marks = (r) => (r.side === 'home' ? logo(r.homeLogo) : r.side === 'away' ? logo(r.awayLogo) : logo(r.awayLogo) + logo(r.homeLogo));
  function rowHtml(g, c, max) {
    const r = g.lead, more = g.rows.length - 1, t = tier(r.evPct), was = seen.get(g.key);
    const tags = [r.live ? '<em class="lv">Live</em>' : '', was?.fresh > now() ? '<em class="nw">New</em>' : '', r.refMovedAt ? '<em class="lt">Late</em>' : '', agrees(r) ? `<em class="mm" title="The price also pays on my model's number: it would need ${am(r.model.fair)}.">My model agrees</em>` : '', c.saved.has(g.key) ? '<em class="sv">Saved</em>' : ''].join('');
    const both = r.references.length > 1;
    return `<span class="v ${t}"><b>${evp(r.evPct)}</b><i style="width:${Math.max(6, Math.round((r.evPct / max) * 100))}%"></i></span>`
      + `<span class="b"><b>${marks(r)}${esc(r.label)}${tags}</b><small><u>${SPORTS[r.sport]}</u>${esc(r.away)} at ${esc(r.home)}</small></span>`
      + `<span class="k">${window.TB.badge(r.book, r.bookName)}<b>${esc(r.bookName || r.book)}</b><small><s class="${both ? 'two' : ''}" title="${both ? 'Beats Pinnacle and Circa' : `Beats ${SHARP[r.references[0]?.book] || 'the sharp book'}`}"></s>${more ? `+${more} more book${more === 1 ? '' : 's'}` : 'Only here'}</small></span>`
      + `<span class="w">${esc(starts(r))}</span>`;
  }
  // The price is a button of its own: it puts the bet in the slip. The rest of the row opens the details.
  const slipOf = (r) => ({ sport: r.sport, gid: r.gameId, mkt: r.market, side: r.side, line: r.line, odds: r.odds, book: r.book, bookName: r.bookName, label: r.label, matchup: `${r.away} @ ${r.home}`, start: r.start, p: r.probability });
  const addHtml = (g) => { const r = g.lead; return `<button type="button" class="pxb" ${window.TB.attr(slipOf(r))} aria-label="${esc(r.label)}, ${am(r.odds)} at ${esc(r.bookName || r.book)}, add to slip"><span data-px="e|${esc(g.key)}" data-v="${esc(r.book)}|${r.odds}">${am(r.odds)}</span><small>fair ${am(fairPrice(r.probability))}</small></button>`; };
  function paint() {
    const c = ctx(), all = current(), t = c.now;
    let list = sortGroups(group(all.filter((r) => passes(r, f, c))), f.sort);
    for (const g of group(all)) { const s = seen.get(g.key); if (!s) seen.set(g.key, { fresh: first ? 0 : t + 60e3, odds: g.lead.odds }); }
    // While you are pointing at the list or moving through it, rows keep their place; new ones join at the end.
    const freeze = order.length && performance.now() - handledAt < 6000;
    if (freeze) { const at = new Map(order.map((k, i) => [k, i])); list = list.map((g, i) => [at.has(g.key) ? at.get(g.key) : 1e4 + i, g]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); }
    order = list.map((g) => g.key);
    const max = Math.max(5, ...list.map((g) => g.lead.evPct));
    if (!picked || !sel) sel = list[0]?.key || null;
    const ul = $('list'), have = new Map([...ul.children].map((li) => [li.dataset.key, li])); let prev = null;
    for (const g of list) {
      let li = have.get(g.key); have.delete(g.key);
      if (!li) { li = document.createElement('li'); li.dataset.key = g.key; li.innerHTML = '<button type="button" class="row"></button><span class="add"></span>'; }
      const b = li.firstChild; html(b, rowHtml(g, c, max)); html(li.lastChild, addHtml(g));
      if (g.key === sel) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      const next = prev ? prev.nextSibling : ul.firstChild; if (next !== li) ul.insertBefore(li, next); prev = li;
    }
    for (const li of have.values()) li.remove();
    paintTools(all, c, list.length);
    paintGone(c, all);
    if (!list.length) emptyState(all, c); else ul.classList.remove('none');
    const best = list.length ? Math.max(...list.map((g) => g.lead.evPct)) : null;
    $('n-bets').textContent = list.length; $('n-best').textContent = best == null ? '—' : evp(best); ages(list);
    paintPanel(list, all, c); first = false;
  }
  function ages(list) { const a = list.map((g) => now() - checkedAt(g.lead)).sort((x, y) => x - y); $('n-age').textContent = a.length ? `${ago(a[a.length >> 1])} ago` : '—'; }
  // Nothing left: say which filter is responsible and offer the one that brings the most back.
  function emptyState(all, c) {
    const ul = $('list'); ul.classList.add('none');
    const tries = [['sport', f.sport && SPORTS[f.sport]], ['market', f.market && MARKETS[f.market]], ['books', f.books.length && 'the book filter'], ['min', f.min && `${f.min}% or more`], ['q', f.q && 'the search'], ...f.quick.map((k) => [k, QUICK[k][0]])].filter((x) => x[1])
      .map(([k, label]) => ({ k, label, n: group(all.filter((r) => passes(r, f, c, k))).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
    const any = f.sport || f.market || f.books.length || f.min || f.q || f.quick.length, clear = (k) => (QUICK[k] ? 'quick:' + k : k);
    const s = !any ? '<b>Nothing beats the sharp price right now.</b><p>Books agree with Pinnacle on every game being watched. This page stays connected and a bet appears here the moment a price breaks away.</p>'
      : `<b>No bets match all of these.</b>${tries.length ? `<p>Take one away to see more:</p><div>${tries.slice(0, 3).map((x) => `<button type="button" data-clear="${clear(x.k)}">Without ${esc(x.label)}<i>${x.n}</i></button>`).join('')}</div>` : '<div><button type="button" data-clear="all">Clear all filters</button></div>'}`;
    ul.innerHTML = `<li class="empty">${s}</li>`;
  }
  // Saved bets that no longer beat the sharp price stay visible, with the price they were saved at.
  function paintGone(c, all) {
    const live = new Set(all.map(betKey)), gone = Object.entries(saved).filter(([k, v]) => !live.has(k) && (!f.sport || v.sport === f.sport)).sort((a, b) => b[1].savedAt - a[1].savedAt);
    html($('gone'), f.quick.includes('saved') && gone.length ? `<h3>Saved, no longer on the list</h3><ul>${gone.map(([k, v]) => `<li><span><b>${esc(v.label)}</b><small>${SPORTS[v.sport] || ''} · ${esc(v.away)} at ${esc(v.home)}</small></span><span>Saved at ${am(v.odds)}, ${esc(v.bookName)}</span><button type="button" class="txt" data-unsave="${esc(k)}">Remove</button></li>`).join('')}</ul>` : '');
  }

  // ---------- detail ----------
  function paintPanel(list, all, c) {
    const box = $('panel'); let g = sel && list.find((x) => x.key === sel);
    if (!g && picked && sel) {   // filtered away, or the price is gone
      const still = group(all).find((x) => x.key === sel); if (still) { g = still; }
    }
    if (!g) {
      if (picked && lastGone && sel) { html(box, `${head(null)}<div class="pgone"><b>${esc(lastGone.label)} is off the list</b><p>It was ${am(lastGone.odds)} at ${esc(lastGone.bookName)}. The price moved, or it has not been checked at the book recently enough to trust.</p><button type="button" class="ghost" data-act="next">Show the best bet now</button></div>`); return; }
      html(box, list.length ? '' : '<div class="pgone"><b>No bet selected</b><p>Pick a row to see every book’s price for it.</p></div>'); return;
    }
    const r = g.lead; lastGone = r; const key = [r.sport, r.gameId, r.market, r.side].join('|');
    if (marketFor !== key) { marketFor = key; market = null; allBooks = false; fetchMarket(r, key); }
    const fair = fairPrice(r.probability), floor = floorPrice(r), isSaved = c.saved.has(g.key), stake = Number(load('tb_edgesStake')) || 100;
    const href = `/api/opportunities/go?id=${encodeURIComponent(r.id)}&v=${encodeURIComponent(r.version)}&state=nv`;
    const notes = [];
    if (r.kept && Number.isFinite(r.kept.kept)) { const k = r.kept, hi = k.band[1] > 5 ? `${k.band[0]}% or more` : `${k.band[0]} to ${k.band[1]}%`; notes.push(`<p class="nt kp"><b>Edges like it kept ${money(k.kept)}</b> per $100 at the closing price. ${k.from === 'live' ? `That is ${k.n.toLocaleString('en-US')} edges this page showed at ${hi}, graded when each game started` : `That is ${k.n.toLocaleString('en-US')} prices at ${hi} in the later half of this season, from SportsGameOdds history. Those first prices carry no time, so the figure runs high until the site's own record takes over`}${k.range ? ` (range ${money(k.range[0])} to ${money(k.range[1])})` : ''}.</p>`); }
    if (r.refMovedAt) notes.push(`<p class="nt lt">${SHARP[r.references[0]?.book] || 'The sharp book'} moved toward this side at ${clockOf(r.refMovedAt)}. ${esc(r.bookName)} has not changed its price since.</p>`);
    if (r.twoWay) notes.push(`<p class="nt">The other side also looks good: ${esc(r.twoWay.label)} at ${esc(r.twoWay.bookName || r.twoWay.book)} ${am(r.twoWay.odds)}. The books disagree with each other, so this is not a lean either way.</p>`);
    if (r.beforeCommission) notes.push('<p class="nt">Exchange price, before any commission your account pays on wins.</p>');
    const focus = box.contains(document.activeElement) ? document.activeElement.getAttribute('data-act') || document.activeElement.id : null;
    const changed = html(box, `${head(g, isSaved)}
<div class="pt"><p class="pm">${SPORTS[r.sport]} · ${esc(r.away)} at ${esc(r.home)}</p><h2>${marks(r)}${esc(r.label)}</h2><p class="pw" id="pw"></p></div>
<div class="pp"><button type="button" class="pxb add2" ${window.TB.attr(slipOf(r))}>Add to slip</button><div><span class="big">${am(r.odds)}</span><span class="at">${esc(r.bookName || r.book)}</span></div>${r.handoff ? `<a class="go" href="${esc(href)}" target="_blank" rel="noopener">Open ${esc(r.bookName || r.book)} ↗</a>` : `<a class="go" href="/${r.sport}/">${SPORTS[r.sport]} board ›</a>`}</div>
<dl class="facts"><div><dt>Value</dt><dd class="g">${evp(r.evPct)}</dd></div><div><dt>Fair price</dt><dd>${am(fair)}</dd></div><div title="Past this price the bet no longer beats every way of removing the sharp book’s fee."><dt>Worth it down to</dt><dd>${am(floor)}</dd></div></dl>
<div id="strip"></div>${notes.join('')}
<div class="sharp"><h3>Sharp books</h3>${r.references.map((x) => `<p><b>${SHARP[x.book] || esc(x.book)}</b><span>${am(x.odds)}</span><span>${money(x.evLow)} at worst</span></p>`).join('')}<p class="sub">${(r.probability * 100).toFixed(1)}% chance to win${r.references.length > 1 ? '. Both agree.' : '. One sharp price at this number.'}</p></div>
${mineBlock(r)}
<div id="books-at"></div>
<div class="pay"><label for="stake">If you bet <span class="amt">$<input id="stake" inputmode="decimal" value="${stake}" maxlength="7"></span></label><p id="payout"></p></div>
<div id="market"></div>`);
    if (changed && focus) (focus === 'stake' ? $('stake') : box.querySelector(`[data-act="${focus}"]`))?.focus({ preventScroll: true });
    if (changed) { $('strip')._h = $('books-at')._h = $('market')._h = undefined; }
    payout(r); paintMarket(r, c, fair, floor); tick();
  }
  // My model as a book on this bet: the price it would need at this number, what the price on offer returns if my model
  // is right, and its own number. Its tested record sits beside it; it is never one of the books a bet is ranked by.
  const lineLab = (r, line) => (r.market === 'ml' ? 'to win' : r.market === 't' ? `${r.side === 'over' ? 'Over' : 'Under'} ${line}` : `${line > 0 ? '+' : ''}${line === 0 ? 'PK' : line}`);
  function mineBlock(r) {
    const m = r.model, rec = (seed.records || {})[`${r.sport}.${r.market}`];
    if (!m) return `<div class="mine none"><h3>My model</h3><p class="sub">${esc(r.modelWhy || 'My model does not price this bet.')}</p></div>`;
    const same = m.own && (r.market === 'ml' || m.own.line === r.line);
    const off = wild(m);
    const say = off ? 'My model is a long way from the sharp books here. That usually means it is missing news (an injury, a roster change), so it does not count for or against this bet.'
      : m.ev > 0 ? 'My model agrees: the price pays on its number too.' : 'My model disagrees: on its number this price does not pay.';
    return `<div class="mine${off ? ' far' : m.ev > 0 ? ' yes' : ' no'}"><h3>My model</h3><p><b>Would need</b><span>${am(m.fair)}</span><span class="${!off && m.ev > 0 ? 'g' : ''}">${off ? 'Far off' : `${money(m.ev)} per $100`}</span></p>`
      + `<p class="sub">${say} ${(m.p * 100).toFixed(1)}% chance to win by my model, ${(r.probability * 100).toFixed(1)}% by the sharp books.${m.own && !same ? ` My own number is ${esc(lineLab(r, m.own.line))} at ${am(m.own.odds)}.` : ''}</p>`
      + (rec ? `<p class="sub rec"><b>${rec.tested ? 'Tested.' : 'Untested.'}</b> ${esc(rec.text)}</p>` : '') + '</div>';
  }
  const head = (g, isSaved) => `<div class="ph">${g ? `<button type="button" data-act="save" aria-pressed="${isSaved}">${ICON.star}${isSaved ? 'Saved' : 'Save'}</button><button type="button" data-act="copy">${ICON.copy}Copy</button><button type="button" data-act="hide">${ICON.hide}Hide</button>` : ''}<button type="button" data-act="close" class="close" aria-label="Close">${ICON.x}</button></div>`;
  function payout(r) {
    const el = $('payout'), v = Number(String($('stake')?.value || '').replace(/[^0-9.]/g, '')); if (!el) return;
    el.innerHTML = v > 0 ? `A win pays <b>$${(v * (decimal(r.odds) - 1)).toFixed(2)}</b> on top of your $${v.toLocaleString('en-US')}. The edge is worth <b>${money((v * r.evPct) / 100)}</b> on average.` : 'Type an amount to see what a win pays.';
  }
  async function fetchMarket(r, key) {
    try {
      const res = await fetch(`/api/edges/market?${new URLSearchParams({ sport: r.sport, game: r.gameId, market: r.market, side: r.side })}`);
      if (marketFor !== key) return; market = res.ok ? await res.json() : { quotes: [] };
    } catch { if (marketFor === key && !market) market = { quotes: null }; }
    if (marketFor === key) paint();
  }
  // Every book at this number, left to right by how much a win pays; the line is the fair price.
  function paintMarket(r, c, fair, floor) {
    if (!market) { html($('books-at'), '<h3>Every book at this number</h3><p class="sub">Loading prices…</p>'); return; }
    if (!market.quotes) { html($('books-at'), '<h3>Every book at this number</h3><p class="sub">Could not load the other books. Trying again shortly.</p>'); return; }
    const same = market.quotes.filter((q) => (r.market === 'ml' || q.line === r.line) && !q.suspect).map((q) => ({ ...q, win: (decimal(q.odds) - 1) * 100, ev: q.book === r.book && q.odds === r.odds ? r.evPct : (r.probability * decimal(q.odds) - 1) * 100 })).sort((a, b) => b.win - a.win || a.name.localeCompare(b.name));
    if (same.length > 2) {
      const f0 = (decimal(fair) - 1) * 100, xs = same.map((q) => q.win).concat(f0), lo = Math.min(...xs), hi = Math.max(...xs), span = Math.max(hi - lo, 4), x = (w) => (4 + ((w - lo) / span) * 92).toFixed(1), stack = {}, slotOf = (q) => Math.round(x(q.win) / 2.6), tall = {}; for (const q of same) tall[slotOf(q)] = (tall[slotOf(q)] || 0) + 1;
      const gap = Math.min(9, 60 / Math.max(1, Math.max(...Object.values(tall)) - 1));
      html($('strip'), `<div class="axis" role="img" aria-label="${same.length} books at this number. Fair price ${am(fair)}; ${esc(r.bookName)} at ${am(r.odds)}."><i class="zone" style="left:${x(f0)}%"></i><i class="fair" style="left:${x(f0)}%"><span>Fair ${am(fair)}</span></i>${(() => { const w = r.model && !wild(r.model) && r.model.fair != null ? (decimal(r.model.fair) - 1) * 100 : null, at = w == null ? null : 4 + ((w - lo) / span) * 92; return at != null && at >= 0 && at <= 100 ? `<i class="mine" style="left:${at.toFixed(1)}%" title="My model would need ${am(r.model.fair)}"><span${at > 62 ? ' class="l"' : ''}>My model ${am(r.model.fair)}</span></i>` : ''; })()}${same.map((q) => { const p = x(q.win), slot = slotOf(q), n = (stack[slot] = (stack[slot] || 0) + 1) - 1; return `<b class="${q.book === r.book ? 'me' : SHARP[q.book] ? 'sh' : q.win > f0 ? 'ab' : ''}" style="left:${p}%;bottom:${(22 + n * gap).toFixed(1)}px" title="${esc(q.name)} ${am(q.odds)}"></b>`; }).join('')}</div><p class="ends"><span>Pays less</span><span>Pays more</span></p>`);
    } else html($('strip'), '');
    const mine = r.model ? `<tr class="mine" title="My model's price for this bet, with no margin. Not a book you can bet."><th scope="row">My model<em>Not a book</em></th><td>${am(r.model.fair)}</td><td>${wild(r.model) ? 'Far off' : 'Mine'}</td></tr>` : '';
    const rowsHtml = mine + (allBooks ? same : same.slice(0, 6)).map((q) => `<tr class="${q.book === r.book ? 'me' : ''}"><th scope="row">${esc(q.name)}${c.mine.has(q.book) ? '<em>Mine</em>' : ''}</th><td>${am(q.odds)}</td><td class="${q.ev > 0 ? 'g' : ''}">${SHARP[q.book] ? 'Sharp' : money(q.ev)}</td></tr>`).join('');
    html($('books-at'), `<h3>Every book at this number</h3><table><thead><tr><th scope="col">Book</th><th scope="col">Price</th><th scope="col">Per $100</th></tr></thead><tbody>${rowsHtml}</tbody></table>${same.length > 6 ? `<button type="button" class="txt" data-act="more">${allBooks ? 'Show fewer' : `Show all ${same.length}`}</button>` : ''}`);
    const bits = [], num = (l) => (r.market === 's' ? am(l) : l);
    if (market.open) { const o = market.open, moved = r.market !== 'ml' && o.line != null && market.line != null && o.line !== market.line; bits.push(moved ? `This number was ${num(o.line)} when the board first saw it, and is ${num(market.line)} now.` : o.fair != null && o.fair !== fair ? `The fair price was ${am(o.fair)}${r.market === 'ml' || o.line == null ? '' : ` at ${num(o.line)}`} when the board first saw it, and is ${am(fair)} now.` : 'The number has not moved since the board first saw it.'); }
    if (market.split && (market.split.tix != null || market.split.money != null)) bits.push(`${[market.split.tix != null ? `${market.split.tix}% of bets` : '', market.split.money != null ? `${market.split.money}% of the money` : ''].filter(Boolean).join(' and ')} on this side, across the public.`);
    html($('market'), bits.length ? `<h3>So far</h3>${bits.map((b) => `<p class="sub">${b}</p>`).join('')}` : '');
  }
  function tick() { const r = lastGone, el = $('pw'); if (el && r) el.textContent = `${starts(r, true)} · checked ${ago(now() - checkedAt(r))} ago`; }

  // ---------- actions ----------
  let toastTimer = null, undo = null;
  function toast(text, back) { undo = back || null; const el = $('toast'); el.innerHTML = `<span>${esc(text)}</span>${back ? '<button type="button" id="undo">Undo</button>' : ''}`; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 6000); }
  $('toast').addEventListener('click', (e) => { if (e.target.id === 'undo' && undo) { undo(); undo = null; $('toast').hidden = true; paint(); } });
  const selected = () => group(current()).find((g) => g.key === sel);
  function choose(key, open) { sel = key; picked = true; handledAt = performance.now(); if (open && phone.matches && !sheet) setSheet(true); paint(); }
  function step(d) {
    if (!order.length) return; const i = order.indexOf(sel), k = order[Math.max(0, Math.min(order.length - 1, i < 0 ? 0 : i + d))]; choose(k, false);
    const b = $('list').querySelector('[aria-current]'); if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' }); }
  }
  const act = {
    save() { const g = selected(); if (!g) return; const r = g.lead; if (saved[g.key]) { const old = saved[g.key]; delete saved[g.key]; toast('Removed from saved', () => { saved[g.key] = old; save('tb_savedEdges', saved); }); } else { saved[g.key] = { sport: r.sport, label: r.label, home: r.home, away: r.away, start: r.start, book: r.book, bookName: r.bookName, odds: r.odds, evPct: r.evPct, savedAt: Date.now() }; toast(`Saved ${r.label} at ${am(r.odds)}`); } save('tb_savedEdges', saved); paint(); },
    hide() { const g = selected(); if (!g) return; const k = g.key, i = order.indexOf(k); hidden[k] = Math.max(Date.parse(g.lead.start || '') || 0, Date.now()) + 6 * 3600e3; save('tb_hiddenEdges', hidden); sel = order[i + 1] || order[i - 1] || null; order = order.filter((x) => x !== k); if (sheet) setSheet(false); toast(`Hid ${g.lead.label}`, () => { delete hidden[k]; save('tb_hiddenEdges', hidden); sel = k; }); paint(); },
    copy() { const g = selected(); if (!g) return; const r = g.lead, t = `${r.away} at ${r.home}: ${r.label} ${r.odds > 0 ? '+' : ''}${r.odds} at ${r.bookName}`; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Copied the bet'), () => toast('This browser did not allow copying')); },
    open() { $('panel').querySelector('.go')?.click(); },
    more() { allBooks = !allBooks; paint(); }, next() { picked = false; sel = null; paint(); }, close() { if (sheet) setSheet(false); },
  };
  // On a phone the detail is a sheet; the back button closes it instead of leaving the page.
  function setSheet(on, viaBack) {
    if (on === sheet) return; sheet = on; document.body.classList.toggle('sheet', on); $('scrim').hidden = !on; const p = $('panel');
    if (on) { p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true'); p.scrollTop = 0; history.pushState({ sheet: 1 }, ''); setTimeout(() => p.querySelector('.close')?.focus({ preventScroll: true }), 30); }
    else { p.removeAttribute('role'); p.removeAttribute('aria-modal'); if (!viaBack && history.state?.sheet) history.back(); $('list').querySelector('[aria-current]')?.focus({ preventScroll: true }); }
  }
  addEventListener('popstate', () => { if (sheet) setSheet(false, true); });
  phone.addEventListener('change', () => { if (sheet) setSheet(false); });
  $('scrim').addEventListener('click', () => setSheet(false));
  $('panel').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) act[b.dataset.act]?.(); });
  $('panel').addEventListener('input', (e) => { if (e.target.id !== 'stake') return; const v = Number(e.target.value.replace(/[^0-9.]/g, '')); if (v > 0) save('tb_edgesStake', v); const g = selected(); if (g) payout(g.lead); });
  $('list').addEventListener('click', (e) => { const b = e.target.closest('.row'); if (b) choose(b.parentNode.dataset.key, true); });
  for (const ev of ['pointermove', 'pointerdown']) $('list').addEventListener(ev, () => { handledAt = performance.now(); }, { passive: true });
  function clear(k) {
    if (k === 'all') { $('q').value = ''; return change({ ...blank(), sort: f.sort }); }
    if (k === 'hidden') { hidden = {}; save('tb_hiddenEdges', hidden); return paint(); }
    if (k === 'q') { $('q').value = ''; return change({ q: '' }); }
    if (k === 'books') return change({ books: [] }); if (k === 'min') return change({ min: 0 });
    if (k.startsWith('book:')) return change({ books: f.books.filter((b) => b !== k.slice(5)) }); if (k.startsWith('quick:')) return change({ quick: f.quick.filter((q) => q !== k.slice(6)) });
    change({ [k]: '' });
  }
  $('p-prices').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('sport' in d) change({ sport: d.sport }); else if ('market' in d) change({ market: d.market }); else if (d.quick) change({ quick: f.quick.includes(d.quick) ? f.quick.filter((k) => k !== d.quick) : [...f.quick, d.quick] }); else if (d.clear) clear(d.clear);
    else if (d.unsave) { delete saved[d.unsave]; save('tb_savedEdges', saved); paint(); }
  });
  $('p-prices').addEventListener('change', (e) => { if (e.target.id === 'min') change({ min: Number(e.target.value) }); else if (e.target.id === 'sort') change({ sort: e.target.value }); else if (e.target.closest('#books-menu')) change({ books: e.target.checked ? [...f.books, e.target.value] : f.books.filter((b) => b !== e.target.value) }); });
  let typing = null; $('q').addEventListener('input', (e) => { clearTimeout(typing); const v = e.target.value.slice(0, 80); typing = setTimeout(() => change({ q: v.trim() }), 120); });
  const menu = (on) => { $('books-menu').hidden = !on; $('books-btn').setAttribute('aria-expanded', String(on)); };
  $('books-btn').addEventListener('click', () => menu($('books-menu').hidden));
  document.addEventListener('click', (e) => { if (!e.target.isConnected || e.target.closest('#books')) return; menu(false); });
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return; const typingIn = e.target.closest?.('input, select, textarea');
    if (e.key === 'Escape') { if (!$('books-menu').hidden) { menu(false); $('books-btn').focus(); } else if (sheet) setSheet(false); else if (typingIn) { if (e.target.id === 'q') clear('q'); e.target.blur(); } return; }
    if (sheet && e.key === 'Tab') { const el = [...$('panel').querySelectorAll('button, a[href], input')].filter((x) => x.offsetParent), a = el[0], z = el[el.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } return; }
    if (e.target.id === 'q' && e.key === 'ArrowDown') { e.preventDefault(); step(0); return; }
    if (typingIn || $('p-prices').hidden || e.target.closest?.('[role=tab]')) return;
    const k = e.key.toLowerCase(), run = { arrowdown: () => step(1), j: () => step(1), arrowup: () => step(-1), k: () => step(-1), s: act.save, h: act.hide, c: act.copy, o: act.open, '/': () => { $('q').focus(); $('q').select(); } }[k];
    if (run) { e.preventDefault(); run(); }
  });

  // ---------- tabs ----------
  const tabs = [...document.querySelectorAll('[role=tab]')];
  function tab(name, focus) { if (!tabs.some((t) => t.dataset.tab === name)) name = 'prices'; for (const t of tabs) { const on = t.dataset.tab === name; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; $('p-' + t.dataset.tab).hidden = !on; if (on && focus) t.focus(); } }
  tabs.forEach((t, i) => { t.addEventListener('click', () => { tab(t.dataset.tab); history.replaceState(history.state, '', location.pathname + location.search + (t.dataset.tab === 'prices' ? '' : '#' + t.dataset.tab)); }); t.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; n.click(); n.focus(); } }); });
  addEventListener('hashchange', () => tab(location.hash.slice(1)));

  addEventListener('storage', (e) => { if (e.key === 'tb_savedEdges') saved = load(e.key) || {}; if (e.key === 'tb_hiddenEdges') hidden = load(e.key) || {}; if (e.key === 'tb_bookView') { const on = !!(load(e.key) || {}).mineOnly; f.quick = f.quick.filter((k) => k !== 'mine'); if (on) f.quick.unshift('mine'); } if (/^tb_(saved|hidden|my|bookView)/.test(e.key || '')) paint(); });

  // ---------- live ----------
  const state = (t, on) => { $('conn').textContent = t; $('live').classList.toggle('on', on); };
  function receive(s) {
    if (!s || !Array.isArray(s.rows)) return;
    if (Number.isFinite(s.serverAt)) clock = { at: Math.max(now(), s.serverAt), local: performance.now() };
    if (Number.isFinite(s.heldBack)) held = s.heldBack;
    if (s.type !== 'delta') rows = new Map();
    for (const id of s.removed || []) rows.delete(id);
    for (const r of s.rows) if (valid(r)) rows.set(r.id, r);
    paint();
    if (s.ack) fetch('/api/opportunities/ack', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ack: s.ack, renderMs: 0 }), keepalive: true }).catch(() => {});
  }
  function connect() {
    if (es) es.close(); if (document.hidden) return; const c = es = new EventSource('/api/opportunities/stream');
    c.onopen = () => { if (es === c) state('Live', true); }; c.onerror = () => { if (es === c) state('Reconnecting', false); };
    c.addEventListener('opportunities', (ev) => { if (es !== c) return; try { const s = JSON.parse(ev.data); if (Number.isFinite(s.revision) && s.revision < revision) return; revision = Number.isFinite(s.revision) ? s.revision : revision; receive(s); } catch (err) { console.error(err); } });
  }
  // Same clock as the list: the visitor's own.
  for (const t of document.querySelectorAll('.mv time')) { const d = Date.parse(t.dateTime); t.textContent = Number.isFinite(d) ? `${new Date(d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${clockOf(d)}` : 'Time not set'; }
  readView(); prune(); $('q').value = f.q; $('sort').value = f.sort;
  for (const r of seed.rows || []) if (valid(r)) rows.set(r.id, r);
  tab(location.hash.slice(1) || 'prices'); paint();
  document.addEventListener('visibilitychange', connect); connect();
  let beat = 0;
  setInterval(() => { tick(); const t = now(); if ([...rows.values()].some((r) => r.expiresAt <= t)) { for (const [k, r] of rows) if (r.expiresAt <= t) rows.delete(k); paint(); } if (++beat % 15 === 0) paint(); if (beat % 10 === 0 && !document.hidden && marketFor && lastGone && !$('p-prices').hidden && (sheet || !phone.matches)) fetchMarket(lastGone, marketFor); }, 1000);
})(typeof window === 'undefined' ? globalThis : window);
