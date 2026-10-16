/* /_board/activity.js */
/* First-party activity: named board actions only, never general browser history. */
(function () {
  'use strict';
  var match = /^\/(nfl|ncaaf|mlb|nhl)\/(?:index\.html)?$/.exec(location.pathname);
  if (!match || (window.tel && window.tel.activityVersion === 1)) return;
  var sport = match[1], endpoint = '/' + sport + '/api/telemetry';
  var routes = new Set(['board', 'live', 'bets', 'tools', 'games', 'homers', 'following', 'mine', 'odds', 'edges', 'week', 'game', 'replays']);
  var actions = new Set(['APP_FOREGROUND', 'APP_BACKGROUND', 'PAGE_EXIT', 'ONLINE', 'OFFLINE']);
  var clicks = new Set(['OPEN_GAME', 'OPEN_REPLAYS', 'PLAY_REPLAY', 'REPLAY_SPEED', 'OPEN_TICKET', 'OPEN_SPORTSBOOK', 'CLOSE_DIALOG', 'CHANGE_MARKET', 'CHANGE_FILTER', 'CHANGE_WEEK', 'CHANGE_THEME', 'CHANGE_ALERTS', 'OPEN_PHONE', 'OPEN_SUPPORT', 'OPEN_RESULTS']);
  var queue = [], timer = 0, rateStart = Date.now(), count = 0, route = '', lastView = '', lastErrorAt = -Infinity;
  var visit;
  try {
    var random = new Uint32Array(3); crypto.getRandomValues(random);
    visit = 'v_' + Array.from(random, function (n) { return n.toString(36); }).join('_');
  } catch (_) { visit = 'v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12); }

  function currentRoute() {
    var hash = location.hash.slice(1);
    if (!hash) return sport === 'nhl' ? 'board' : 'live';
    if (routes.has(hash)) return hash;
    // Identifiers in game links never leave the page.
    if (/^game\/[a-z0-9_-]+$/i.test(hash)) return 'game';
    return '';
  }
  function context() {
    var c = { visible: document.visibilityState === 'visible' };
    function number(key, value, min, max) { if (Number.isFinite(value) && value >= min && value <= max) c[key] = value; }
    try {
      number('vw', innerWidth, 1, 16384); number('vh', innerHeight, 1, 16384);
      number('sw', screen.width, 1, 16384); number('sh', screen.height, 1, 16384);
      number('dpr', Math.round((devicePixelRatio || 1) * 100) / 100, 0.1, 10);
      number('tzo', new Date().getTimezoneOffset(), -840, 840);
      number('touch', navigator.maxTouchPoints, 0, 20);
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (typeof tz === 'string' && tz.length <= 60 && /^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(tz)) c.tz = tz;
      var langs = Array.from(navigator.languages || [navigator.language || '']).slice(0, 4)
        .filter(function (s) { return typeof s === 'string' && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(s) && s.length <= 24; });
      if (langs.length) { c.locale = langs[0]; c.langs = langs.join(',').slice(0, 60); }
      c.standalone = navigator.standalone === true || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
    } catch (_) { /* Optional browser context must never interrupt the board. */ }
    return c;
  }
  function schedule() { if (!timer && queue.length) timer = setTimeout(flush, 4000); }
  function push(kind, data) {
    if (!route) return;
    var now = Date.now();
    if (now - rateStart >= 60000) { rateStart = now; count = 0; }
    if (count >= 120 || queue.length >= 60) return;
    count++;
    var event = { kind: kind, t: now, route: route, vid: visit };
    if (data) event.data = data;
    queue.push(event);
    if (queue.length >= 20) flush(); else schedule();
  }
  function flush(sync) {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (!queue.length) return;
    var body = JSON.stringify({ events: queue.splice(0, 20) });
    try {
      if (sync === true && navigator.sendBeacon) {
        navigator.sendBeacon(endpoint, new Blob([body], { type: 'application/json' }));
      } else {
        fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body, keepalive: true, credentials: 'same-origin' })
          .catch(function () { /* Drop the batch; never retry activity. */ });
      }
    } catch (_) { /* Drop the batch. */ }
    schedule();
  }
  function view(value) {
    var next = value === undefined ? currentRoute() : value;
    if (!routes.has(next)) { if (value === undefined) route = ''; return; }
    route = next;
    if (next === lastView) return;
    lastView = next; push('page_view');
  }
  function action(name) { if (actions.has(name)) push('app_action', { action: name }); }
  function applicationError() {
    var now = Date.now();
    if (!route || now - lastErrorAt < 60000) return;
    lastErrorAt = now;
    // Presence only: never inspect messages, stacks, rejected values, or resource URLs.
    push('client_error');
  }
  function click(label) {
    if (clicks.has(label) || (typeof label === 'string' && label.startsWith('tab:') && routes.has(label.slice(4)))) push('click', { label: label });
  }
  window.tel = { activityVersion: 1, view: view, act: action, click: click, flush: flush };

  addEventListener('hashchange', function () { view(); });
  addEventListener('popstate', function () { view(); });
  addEventListener('click', function (event) {
    var el = event.target && event.target.closest && event.target.closest('button,a,[data-tab],[data-open],[data-game],[data-bet]');
    if (!el) return;
    var tab = el.getAttribute('data-tab');
    if (tab !== null) { if (routes.has(tab)) { click('tab:' + tab); view(tab); } return; }
    if (el.tagName === 'A') {
      // Native NHL tabs are local fragment links. Other link destinations are never captured.
      var href = el.getAttribute('href');
      if (href && /^#[a-z]+$/.test(href) && routes.has(href.slice(1))) { click('tab:' + href.slice(1)); view(href.slice(1)); return; }
    }
    var room = el.getAttribute('data-room-tab');
    if (room === 'replays' || room === 'overview') { click(room === 'replays' ? 'OPEN_REPLAYS' : 'OPEN_GAME'); view(room === 'replays' ? 'replays' : 'game'); return; }
    var controls = [
      ['[data-goals]', 'OPEN_REPLAYS', 'replays'], ['[data-replay]', 'PLAY_REPLAY', 'replays'],
      ['[data-game],[data-open]', 'OPEN_GAME', 'game'], ['[data-ticket],[data-bet],[data-pf-new]', 'OPEN_TICKET'],
      ['[data-bet-handoff],[data-mgmgo],[data-mgmbet]', 'OPEN_SPORTSBOOK'], ['[data-rate]', 'REPLAY_SPEED'],
      ['[data-market],[data-mkt]', 'CHANGE_MARKET'], ['[data-filter],[data-phbook]', 'CHANGE_FILTER'],
      ['[data-week]', 'CHANGE_WEEK'], ['#themeBtn', 'CHANGE_THEME'], ['#alertBtn', 'CHANGE_ALERTS'],
      ['#phoneBtn,#phoneBtn2', 'OPEN_PHONE'], ['[data-creator-open]', 'OPEN_SUPPORT'],
      ['[data-manage],[data-pf-results]', 'OPEN_RESULTS'], ['[data-close],#dlgClose', 'CLOSE_DIALOG']
    ];
    for (var i = 0; i < controls.length; i++) {
      if (el.matches(controls[i][0])) { click(controls[i][1]); if (controls[i][2]) view(controls[i][2]); return; }
    }
  }, true);
  addEventListener('visibilitychange', function () {
    action(document.visibilityState === 'visible' ? 'APP_FOREGROUND' : 'APP_BACKGROUND');
    flush(document.visibilityState !== 'visible');
  });
  addEventListener('pagehide', function () { action('PAGE_EXIT'); flush(true); });
  addEventListener('online', function () { action('ONLINE'); });
  addEventListener('offline', function () { action('OFFLINE'); });
  addEventListener('error', applicationError, true);
  addEventListener('unhandledrejection', applicationError);
  // Native dialogs emit close without a route/hash change.
  document.addEventListener('close', function (event) {
    if (event.target && ['dlg', 'game-dialog', 'ticket-dialog'].includes(event.target.id)) view();
  }, true);
  route = currentRoute();
  push('visit_open', { ctx: context() });
  view();
})();

;
/* js/boot.js */
'use strict';
/* Hook & Ladder — wiring: tabs and routes, one delegated click handler, theme and alerts, start-up. */

const pendingDeletes = new Set(); // bets hidden while their Undo toast is showing

// ------------------------------------------------------------ tabs & routes
const TABS = ['live', 'board', 'bets', 'tools', 'admin'];
// The Group tab belongs to whoever runs the board. A guest never sees it, and can't reach it by typing #admin.
const canAdmin = () => S.me?.role !== 'guest' && !!S.me?.shared;
function setTab(tab, push = true) {
  if (!TABS.includes(tab)) tab = 'live';
  if (tab === 'admin' && !canAdmin()) tab = 'live';
  S.tab = tab;
  for (const v of $$('.view')) v.classList.toggle('on', v.dataset.view === tab);
  for (const a of $$('[data-tab]')) {
    const active = a.dataset.tab === tab && !a.classList.contains('brand');
    a.classList.toggle('on', active);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  store.set('tab.v2', tab);
  if (push && location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
  if (tab === 'board' && !S.boardWeek) S.boardWeek = S.def;
  window.scrollTo({ top: 0 });
  renderAll();
}
// A tab hash switches tabs. Anything else (#game/…, #edges, #sweat, #tm/…) is a sheet that opens over the tab you
// were on, so a restart or a deep link never throws you back to Live. Feature sheets open themselves from the hash.
let routed = false;
function route() {
  const h = location.hash.slice(1);
  if (TABS.includes(h)) { setTab(h, false); routed = true; return; }
  if (!routed) { const last = store.get('tab.v2', 'board'); setTab(TABS.includes(last) ? last : 'board', false); routed = true; }
  const gm = /^game\/(\d+)$/.exec(h);
  if (gm) openGame(gm[1]);
}
window.addEventListener('hashchange', route);

// ------------------------------------------------------------ theme & alerts
function applyTheme() {
  const t = S.theme;
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  const b = $('#themeBtn');
  b.innerHTML = t === 'dark' ? ICON.moon : t === 'light' ? ICON.sun : ICON.auto;
  b.setAttribute('aria-label', `Theme: ${t === 'auto' ? 'automatic' : t}`);
}
function applyAlerts() {
  const b = $('#alertBtn');
  b.innerHTML = S.alerts === 'off' ? ICON.bell : ICON.bellOn;
  b.classList.toggle('on', S.alerts !== 'off');
  b.setAttribute('aria-label', `Alerts: ${S.alerts === 'off' ? 'off' : S.alerts === 'mine' ? 'my bets and teams' : 'everything, board included'}`);
  b.title = b.getAttribute('aria-label');
}
async function setAlerts(mode) {
  S.alerts = mode;
  store.set('alerts', mode);
  applyAlerts();
  if (mode !== 'off') {
    unlockAudio();
    chime(true);
    if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch { /* ignore */ } }
  }
  toastText(mode === 'off' ? 'Alerts off.' : mode === 'mine' ? 'Alerts on for your bets and teams.' : 'Alerts on for every line move.');
}

// ------------------------------------------------------------ one click handler for the whole app
document.addEventListener('click', (ev) => {
  // BetMGM's mark, anywhere it appears, opens BetMGM. Handled first and stopped here so it never
  // also triggers the tile or row it sits inside.
  const mgmMark = ev.target.closest && ev.target.closest('[data-mgmgo]');
  if (mgmMark) {
    ev.preventDefault(); ev.stopPropagation();
    try { window.open('https://www.nv.betmgm.com/en/sports', '_blank', 'noopener'); } catch (e) { /* blocked */ }
    return;
  }
  if (ev.target.closest('.integrity-leg')) return; // Native details expand without opening the game behind them.
  const t = ev.target.closest('button, a, [data-open], [data-bet]');
  if (!t) return;
  const d = t.dataset;

  if (d.mgmbet) { // BetMGM: the anchor itself opens BetMGM; open the slip too so it can be logged
    const [gid, mkt, side, book] = d.mgmbet.split('|');
    openSlip({ gid, mkt, side, book });
    return;                       // no preventDefault on purpose: the link must still open
  }
  if (d.bet) { // a price: log a bet at that number
    ev.preventDefault(); ev.stopPropagation();
    const [gid, mkt, side, book] = d.bet.split('|');
    openSlip({ gid, mkt, side, book });
    return;
  }
  if (d.tab && t.tagName === 'A') { ev.preventDefault(); setTab(d.tab); return; }
  if (d.open) { ev.preventDefault(); openGame(d.open); return; }
  if (d.week !== undefined && d.week) { openWeek(d.week); return; }
  if (d.mkt) { S.mkt = d.mkt; store.set('mkt', S.mkt); renderBoard(); return; }
  if (d.filter) {
    const disclosure = t.closest('details.refine');
    S.filter = d.filter; store.set('filter', S.filter); renderBoard();
    if (disclosure) { disclosure.open = false; disclosure.querySelector('summary')?.focus(); }
    return;
  }
  if (d.phbook) {
    const disclosure = t.closest('details.refine');
    S.phBook = d.phbook; store.set('phBook', S.phBook); renderBoard();
    if (disclosure) { disclosure.open = false; disclosure.querySelector('summary')?.focus(); }
    return;
  }
  if (d.bseg) { S.bseg = d.bseg; store.set('bseg', S.bseg); renderBets(); return; }
  if (d.cm) { S.sheet.chartMkt = d.cm; if (d.cm !== 'ml') S.sheet.tableMkt = d.cm; paintGame(); return; }
  if (d.tm) { S.sheet.tableMkt = d.tm; paintGame(); return; }
  if (d.focus) { S.sheet.focus = S.sheet.focus === d.focus ? null : d.focus; paintGame(); return; }
  if (d.follow) {
    if (S.follow.has(d.follow)) S.follow.delete(d.follow); else S.follow.add(d.follow);
    store.set('follow', [...S.follow]);
    paintGame(); invalidate();
    return;
  }
  if (d.counter) { openCounter(d.counter); return; }
  if (d.books !== undefined) { openBooks(); return; }
  if (d.closesheet !== undefined) { closeSheet(); return; }
  if (d.cbook) { S.sheet.book = d.cbook; paintCounter(); return; }
  if (d.cfav) { S.sheet.fav = d.cfav; paintCounter(); return; }
  if (d.csave !== undefined) { saveCounter(); return; }
  if (d.cdel) {
    const gid = S.sheet.gid;
    api(`/api/manual?gid=${gid}&book=${d.cdel}`, { method: 'DELETE' })
      .then(() => { if (S.mine[gid]) { delete S.mine[gid][d.cdel]; if (!Object.keys(S.mine[gid]).length) delete S.mine[gid]; } repaintMine(gid); openGame(gid); })
      .catch((e) => toastText(e.message));
    return;
  }
  if (d.back) { openGame(d.back); return; }
  if (d.slipBook && S.sheet?.slip) { // a book tile in the slip: use that book and its price
    readSlip();
    const sl = S.sheet.slip, l = sl.legs[0], g = gameById(l?.gid);
    sl.book = d.slipBook;
    if (g && d.slipBook !== 'other') { const f = legFrom(g, l.mkt, l.side, d.slipBook); if (f.odds != null) { l.odds = f.odds; if (f.line != null) l.line = f.line; l.book = d.slipBook; l.entry_snapshot_id = f.entry_snapshot_id; } }
    else { l.book = 'other'; l.entry_snapshot_id = null; }
    paintSlip();
    return;
  }
  if (d.savebet !== undefined) { saveBet(); return; }
  if (d.addleg !== undefined) {
    readSlip();
    const l = S.sheet.slip.legs[0];
    if (S.parlay.some((x) => x.gid === l.gid && x.mkt === l.mkt)) { toastText('That game and market is already in the parlay.'); return; }
    S.parlay.push({ ...l });
    toastText(`Added. ${plural(S.parlay.length, 'leg')} in the parlay.`);
    returnFromSlip(S.sheet.returnTo);
    renderTray();
    return;
  }
  if (d.rmleg !== undefined) { readSlip(); S.sheet.slip.legs.splice(Number(d.rmleg), 1); S.parlay = S.sheet.slip.legs.map((l) => ({ ...l })); if (!S.parlay.length) closeSheet(); else paintSlip(); renderTray(); return; }
  if (d.parlayOpen !== undefined) { openSlip({ parlay: true }); return; }
  if (d.parlayClear !== undefined) { S.parlay = []; renderTray(); return; }
  if (d.pick) { const [gid, mkt, side, book] = d.pick.split('|'); openSlip({ gid, mkt, side, book }); return; }
  if (d.newbet !== undefined) { openSlip({}); return; }
  if (d.void) {
    const id = d.void;
    api(`/api/bets/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'void' }) })
      .then(() => toastText('Bet voided. No win or loss.', { label: 'Undo', run: () => api(`/api/bets/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'open' }) }).catch((e) => toastText(e.message)) }))
      .catch((e) => toastText(e.message));
    return;
  }
  if (d.del) {
    // Take it off the screen now; only delete on the server if Undo isn't tapped within 6 seconds.
    const id = d.del;
    const bet = S.bets.find((b) => b.id === id);
    S.bets = S.bets.filter((b) => b.id !== id);
    pendingDeletes.add(id);
    invalidate();
    const timer = setTimeout(() => { pendingDeletes.delete(id); api(`/api/bets/${id}`, { method: 'DELETE' }).catch((e) => toastText(e.message)); }, 6000);
    toastText('Bet deleted.', { label: 'Undo', run: () => { clearTimeout(timer); pendingDeletes.delete(id); if (bet && !S.bets.some((b) => b.id === id)) S.bets = [bet, ...S.bets]; invalidate(); } });
    return;
  }
  if (d.hide) {
    if (S.hidden.has(d.hide)) S.hidden.delete(d.hide); else S.hidden.add(d.hide);
    store.set('hiddenBooks', [...S.hidden]);
    invalidate();
    return;
  }
});

document.addEventListener('input', (ev) => {
  const id = ev.target.id;
  if (id === 'search') { S.query = ev.target.value; renderBoard(); return; }
  if (['tOdds', 'tStake', 'nvA', 'nvB', 'pLegs', 'pStake', 'hPay', 'hStake', 'hOdds'].includes(id)) { updateTools(); return; }
  if (id === 'unitIn') { const v = Number(ev.target.value); if (v > 0) { S.unit = v; store.set('unit', v); } return; }
  if (['slOdds', 'slStake', 'slLine'].includes(id)) { readSlip(); updateSlipCalc(); } // payout math only; never redraw a field mid-typing
});
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'alertSel') setAlerts(ev.target.value);
  if (ev.target.id === 'slBook') { readSlip(); updateSlipCalc(); } // the Open-book link follows the book
  if (ev.target.id === 'pkGame') $('#pkSides').innerHTML = pickerSides(ev.target.value);
});

$('#alertBtn').addEventListener('click', () => setAlerts(S.alerts === 'off' ? 'mine' : S.alerts === 'mine' ? 'all' : 'off'));
$('#themeBtn').addEventListener('click', () => {
  S.theme = S.theme === 'auto' ? 'dark' : S.theme === 'dark' ? 'light' : 'auto';
  store.set('theme', S.theme);
  applyTheme();
});
$('#phoneBtn').addEventListener('click', openPhone);
document.addEventListener('click', (ev) => { if (ev.target.id === 'phoneBtn2') openPhone(); });
$('#dlgClose').addEventListener('click', closeSheet);
$('#dlg').addEventListener('click', (ev) => { if (ev.target === $('#dlg')) closeSheet(); });
$('#dlg').addEventListener('close', () => { if (S.sheet) closeSheet(); });

// Clocks, "3 min ago" labels and the move card's 20-minute window all age without new data.
setInterval(() => { if (S.tab === 'live' && !S.sheet) renderLive(); renderPill(); }, 30000);

// ------------------------------------------------------------ start
applyTheme();
applyAlerts();
route();
connect();
loadMine().then(remergeMine);
loadKeys().then(() => invalidate());

// Filter the native game picker without discarding the selected game or typed ticket.
document.addEventListener('input', (event) => {
  if (event.target.id !== 'pkSearch') return;
  const q = event.target.value.trim().toLowerCase();
  document.querySelectorAll('#pkGame option').forEach((option) => { option.hidden = !!option.value && !option.textContent.toLowerCase().includes(q); });
  const picker = document.querySelector('#pkGame');
  const matches = [...(picker?.options || [])].filter((option) => option.value && !option.hidden);
  if (q && matches.length === 1 && picker.value !== matches[0].value) { picker.value = matches[0].value; picker.dispatchEvent(new Event('change', { bubbles: true })); }
});

// My books (design/mybooks.js): repaint the board, the sheet and the tools the moment the selection changes.
if (typeof MyBooks !== 'undefined') MyBooks.subscribe(() => invalidate());

;
