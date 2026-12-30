// The Bets page: a tracker. This device's bets as profit, return and record for a period, a profit line to run a
// finger along, filters, breakdowns, a month of days, and every bet with its price grade and its result.
// Quick pick (add.js) adds bets from a picture or a typed line; the numbers come from stats.js.
import { ticketGrade, ticketChance, average } from './grade.js';
import { openAdd, gcls, evTxt } from './add.js';
import * as st from './stats.js';

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)], TB = window.TB, { esc, am, badge } = TB;
const { done, at, toWin } = st;
const keep = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const PERIODS = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['year', 'This year'], ['all', 'All time']];
const CHIPS = [['league', 'Leagues'], ['book', 'Books'], ['type', 'Bet types'], ['result', 'Results']], SHEET = { league: 'Leagues', book: 'Books', type: 'Bet types', result: 'Results' };
const SLICES = [['league', 'League'], ['book', 'Book'], ['type', 'Bet type'], ['grade', 'Price grade'], ['band', 'Price']];
const GRADE_SAYS = { 'A+': '+3% or better', A: '+1% to +3%', B: '\u22122.5% to +1%', C: '\u22125% to \u22122.5%', D: '\u22128% to \u22125%', F: 'Below \u22128%', none: 'No grade' };
const RES = { won: 'Won', lost: 'Lost', push: 'Push', void: 'Void', open: 'Open' };
const S = { bets: null, per: PERIODS.some(([k]) => k === keep.get('tb.bets.per')) ? keep.get('tb.bets.per') : 'all', f: { league: [], book: [], type: [], result: [], grade: [], band: [], beat: false }, day: null, month: null, open: null, view: 'bets', dim: 'league', cal: false, sheet: null, pts: [], sum: null, mine: [], inPer: [], sig: '', i: null };

const cash = (n, sign) => `${n < 0 ? '\u2212' : sign && n > 0 ? '+' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const short = (n) => { const a = Math.abs(n); return `$${a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1).replace(/\.0$/, '')}k` : a >= 100 ? Math.round(a) : a.toFixed(1).replace(/\.0$/, '')}`; };
const pct = (n) => (n == null ? '\u2013' : `${n < 0 ? '\u2212' : n > 0 ? '+' : ''}${Math.abs(n).toFixed(Math.abs(n) >= 1000 ? 0 : 2)}%`);
const cls = (n) => (n > 0 ? 'up' : n < 0 ? 'dn' : '');
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const labelOf = (dim, k) => (dim === 'league' ? st.LEAGUE[k] || String(k).toUpperCase() : dim === 'book' ? (k ? TB.bookName(k) : 'No book') : dim === 'type' ? (k === 'parlay' ? 'Parlay' : st.MARKET[k] || k) : dim === 'result' ? st.RESULTS.find((r) => r[0] === k)?.[1] || k : dim === 'grade' ? (k === 'none' ? 'No grade' : `Grade ${k}`) : { fav: 'Favorites', near: 'Near even', dog: 'Underdogs' }[k] || k);
const ICON = {
  plus: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.500v9M1.500 6h9" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round"/></svg>',
  x: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.500 2.500l7 7M9.500 2.500l-7 7" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round"/></svg>',
  go: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.500 10.500 8 6 12.500" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cal: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="3.500" y="5" width="17" height="15" rx="3.500" fill="none" stroke="currentColor" stroke-width="1.900"/><path d="M3.500 10h17M8 3v4M16 3v4" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round"/></svg>',
  line: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M3.500 17l5-5.500 3.500 3 8.500-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cam: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 8.500A2.500 2.500 0 0 1 6.500 6h1.200l1-1.600A1.500 1.500 0 0 1 10 3.700h4a1.500 1.500 0 0 1 1.300.700l1 1.600h1.200A2.500 2.500 0 0 1 20 8.500v8a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 16.500z" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linejoin="round"/><circle cx="12" cy="12.300" r="3.400" fill="none" stroke="currentColor" stroke-width="1.900"/></svg>',
};

// ---------- marks: team logos from the leagues' own sites, a player's picture, the book's badge ----------
const darkNow = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')) !== 'light';
const logo = (u, c = '') => { if (!u || !/^https:\/\/(?:a\.espncdn\.com\/i\/|assets\.nhle\.com\/)/.test(u)) return ''; const src = u.includes('espncdn') ? `https://a.espncdn.com/combiner/i?img=${u.slice(21)}&w=72&h=72` : u.replace(/_(?:light|dark)\.svg$/, darkNow() ? '_dark.svg' : '_light.svg'); return `<img class="lg${c ? ` ${c}` : ''}" src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`; };
const face = (u) => (u && /^https:\/\/a\.espncdn\.com\/combiner\/i\?img=\/i\/headshots\//.test(u) ? `<img class="t-face" src="${esc(u)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '');
function pics(l) {
  if (l.mkt === 'prop' && face(l.img)) return [face(l.img)];
  const own = logo(l.side === 'home' ? l.hl : l.side === 'away' ? l.al : l.team === 'home' ? l.hl : l.team === 'away' ? l.al : null);
  return own ? [own] : [logo(l.al), logo(l.hl)].filter(Boolean);
}
function mark(b, legs = b.legs, small = false) {
  const all = legs.flatMap(pics), show = all.slice(0, legs.length > 1 ? 3 : 2), bk = b.book ? badge(b.book, TB.bookName(b.book)) : '';
  return `<span class="t-mk n${show.length}${small ? ' s' : ''}">${show.length ? show.map((p) => `<i>${p}</i>`).join('') : bk || '<i></i>'}${show.length === 1 && bk && !small ? `<em>${bk}</em>` : ''}</span>`;
}

// ---------- what a bet is called, and where its game stands ----------
const ab = (l) => (l.aa && l.ha ? { away: l.aa, home: l.ha } : null);
const num = (l) => (String(l.label || '').match(/([+\-\u2212]\d+(?:\.\d+)?)\s*$/) || [])[1]?.replace('-', '\u2212') || '';
const statOf = (l) => String(l.label || '').replace(/^.*?\b(?:over|under)\s+[\d.]+\s*/i, '');
function title(l) {
  const t = ab(l), pick = t?.[l.side], ou = l.side === 'over' ? 'Over' : 'Under';
  if (l.mkt === 'prop') return [`${ou} ${l.line}`, `${l.name} ${statOf(l)}`.trim()];
  if (l.mkt === 't' || l.mkt === 'h1t') return [`${ou} ${l.line}`, st.MARKET[l.mkt]];
  if (pick && l.mkt === 'ml') return [pick, 'Moneyline'];
  if (pick && (l.mkt === 's' || l.mkt === 'rl' || l.mkt === 'h1s') && num(l)) return [`${pick} ${num(l)}`, st.MARKET[l.mkt]];
  return [l.label || st.MARKET[l.mkt] || 'Bet', ''];
}
const name = ([a, m]) => `${esc(a)}${m ? `<i class="t-sep">\u00b7</i>${esc(m)}` : ''}`;
const md = (t) => new Date(t).toLocaleDateString([], { month: 'numeric', day: 'numeric' });
const whenTxt = (t) => { const d = new Date(t), today = d.toDateString() === new Date().toDateString(); return `${today ? 'Today' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`; };
function sub(l, sport) {
  const t = ab(l), d = Date.parse(l.start || ''), day = Number.isFinite(d) ? md(d) : '', lv = l.mkt === 'prop' ? null : window.tbLive?.get(sport, l.gid), pair = t ? `${t.away} @ ${t.home}` : l.matchup || '';
  const sc = (a, h) => (t ? `${esc(t.away)} ${logo(l.al, 'sm')}<b>${esc(a)}</b><i>\u2013</i><b>${esc(h)}</b> ${logo(l.hl, 'sm')}${esc(t.home)}` : `<b>${esc(a)}</b><i>\u2013</i><b>${esc(h)}</b>`);
  if (l.final) return `${sc(l.final.a, l.final.h)}<i>\u00b7</i>Final ${day}`;
  if (l.got != null) return `Finished with <b>${esc(l.got)}</b><i>\u00b7</i>${esc(pair)}<i>\u00b7</i>${day}`;
  if (lv && lv.state === 'in') return `<u class="t-live">Live</u>${sc(lv.away.score, lv.home.score)}${lv.clock ? `<i>\u00b7</i>${esc(lv.clock)}` : ''}`;
  if (l.state && l.state !== 'open') return `${l.state === 'void' ? 'Void<i>\u00b7</i>' : l.state === 'push' ? 'Push<i>\u00b7</i>' : ''}${esc(pair)}${day ? `<i>\u00b7</i>${day}` : ''}`;
  return `${esc(pair)}${Number.isFinite(d) ? `<i>\u00b7</i>${d <= Date.now() ? 'In play' : esc(whenTxt(d))}` : ''}`;
}
function legsSay(b) {
  const n = (k) => b.legs.filter((l) => (k === 'open' ? !l.state || l.state === 'open' : l.state === k)).length, out = [];
  if (n('won')) out.push(plural(n('won'), 'win')); if (n('lost')) out.push(plural(n('lost'), 'loss', 'losses')); if (n('push')) out.push(plural(n('push'), 'push', 'pushes')); if (n('void')) out.push(`${n('void')} void`); if (n('open')) out.push(`${n('open')} open`);
  return `${out.join(', ')}<i>\u00b7</i>${esc(st.LEAGUE[b.sport] || '')}`;
}
const fairAm = (p) => am(Math.round(p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p));
// Why a ticket has its grade: the price taken against the fair one, margin removed, as it stood when the bet was tracked.
const why = (b, g, pc) => (g ? `<i class="b-g ${gcls(g)}">${g.letter}</i><span>Price grade: <b>${evTxt(g)}</b> at ${am(b.odds)} against a fair ${fairAm(pc)} when you tracked it${b.legs.length > 1 ? ', the legs\u2019 fair chances multiplied' : ''}.</span>` : `<i class="b-g g0">\u2013</i><span>No price grade: ${b.legs.length > 1 && b.legs.every((l) => l.p > 0) ? 'two legs share a game, so their chances do not multiply.' : 'no fair price was known for this bet when it was tracked.'}</span>`);

// ---------- loading and the whole page ----------
async function load() {
  try { const r = await fetch('/api/mybets', { cache: 'no-store' }); if (!r.ok) throw 0; S.bets = (await r.json()).bets; draw(); }
  catch { if (!S.bets) { $('#empty').hidden = false; $('#empty').innerHTML = '<div class="b-none"><b>Your bets did not load</b><p>Check the connection, then try again.</p><button type="button" class="b-go" data-retry>Try again</button></div>'; } }
}
function draw() {
  const has = S.bets.length > 0; $('#empty').hidden = has; $('#body').hidden = !has; $('.bt').classList.toggle('none', !has); $('#flip').hidden = !has; $('#per').disabled = !has;
  $('#perT').textContent = has ? st.periodName(S.per) : 'Bets';
  if (!has) { $('#empty').innerHTML = `<button type="button" class="b-add" data-add><i aria-hidden="true">${ICON.cam}</i><span><b>Quick pick</b><small>Add a picture of a slip, or type a bet. Each one gets a grade for its price.</small></span><em>Add</em></button><div class="b-none"><b>No bets yet</b><p>Add a slip you already placed with Quick pick, or tap any price on the site to put it in your slip. Your profit, return, record and price grades build up here, settled from the final scores.</p><div><a class="b-go" href="/edges">See today's edges</a><a class="b-alt" href="/board">Browse the odds</a></div></div>`; return; }
  const from = st.since(S.per); S.inPer = st.filter(S.bets, { from }); S.mine = st.filter(S.bets, { ...S.f, from }); S.sum = st.summary(S.mine);
  stats(S.sum); chart(st.series(S.mine)); calendar(); chips(); tiles(st.filter(S.bets, { ...S.f, beat: false, from }));
  $('#flip').innerHTML = S.cal ? ICON.line : ICON.cal; $('#flip').setAttribute('aria-pressed', S.cal); $('#flip').setAttribute('aria-label', S.cal ? 'Show the profit line' : 'Show the calendar'); $('#head').classList.toggle('cal', S.cal);
  $('#view').innerHTML = [['bets', 'Bets'], ['brk', 'Breakdowns']].map(([k, l]) => `<button type="button" role="tab" data-view="${k}" aria-selected="${S.view === k}">${l}</button>`).join('');
  $('#list').hidden = S.view !== 'bets'; $('#brk').hidden = S.view !== 'brk'; if (S.view === 'bets') list(); else slices();
}

// ---------- the three numbers, and the line under them ----------
function stats(s, p) {
  const v = p ? p.v : s.net, roi = p ? p.roi : s.roi, k = p ? null : st.streak(S.mine);
  $('#stats').innerHTML = `<div><dt>${p ? (p.b ? esc(new Date(p.t).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })) : 'Start') : 'Profit'}</dt><dd class="${cls(v)}">${cash(v, true)}</dd></div><div><dt>ROI</dt><dd class="${cls(roi || 0)}">${pct(roi)}</dd></div><div><dt>Record</dt><dd>${st.record(p || s)}${k && k.n > 1 ? `<i class="t-run ${k.status}" title="${k.status === 'won' ? 'Won' : 'Lost'} the last ${k.n}">${k.status === 'won' ? 'W' : 'L'}${k.n}</i>` : ''}</dd></div><div class="wide"><dt>Risked</dt><dd>${cash(p ? p.risk : s.risk)}</dd></div>`;
}
function chart(pts) {
  const el = $('#chart'); S.pts = pts; S.i = null;
  if (pts.length < 2) { el.innerHTML = `<p class="t-wait">${S.mine.length ? 'Your profit line starts with the first settled bet in this view.' : 'No bets in this view.'}</p>`; el.removeAttribute('tabindex'); el.removeAttribute('role'); el.removeAttribute('aria-label'); S.sig = ''; return; }
  const W = 600, H = 200, P = 6, vs = pts.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs), k = (H - 2 * P) / (hi - lo || 1), y = (v) => (hi === lo ? H / 2 : H - P - (v - lo) * k), x = (i) => i / (pts.length - 1) * W;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join(''), last = pts[pts.length - 1], tone = cls(last.v) || 'ev', sig = `${pts.length}:${last.v}:${lo}:${hi}`;
  const lab = (v, c) => { const i = vs.indexOf(v); return `<span class="t-lab ${c}" style="left:${Math.max(11, Math.min(89, x(i) / W * 100)).toFixed(1)}%;top:${(y(v) / H * 100).toFixed(1)}%">${cash(v, true)}</span>`; };
  S.y = (v) => y(v) / H * 100;
  el.innerHTML = `<div class="t-plot ${tone}${sig === S.sig ? ' still' : ''}"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="tArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path class="z" d="M0 ${y(0).toFixed(1)}H${W}"/><path class="a" d="${d}L${W} ${H}L0 ${H}Z" fill="url(#tArea)"/></svg><svg class="fg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="l" d="${d}"/></svg>${hi > lo ? lab(hi, 'hi') + lab(lo, 'lo') : ''}<i class="t-cur" hidden><u></u></i></div>`;
  S.sig = sig; el.tabIndex = 0; el.setAttribute('role', 'img'); el.setAttribute('aria-label', `Profit after each of ${plural(pts.length - 1, 'settled bet')}, now ${cash(last.v, true)}. Highest ${cash(hi, true)}, lowest ${cash(lo, true)}. Arrow keys step through the bets.`);
}
// A finger or the pointer on the line: the three numbers show where the log stood after that bet.
function scrub(i) {
  const el = $('#chart'), c = $('.t-cur', el); if (!c) return;
  if (i == null) { if (S.i == null) return; S.i = null; c.hidden = true; el.classList.remove('on'); return stats(S.sum); }
  i = Math.max(0, Math.min(S.pts.length - 1, i)); if (i === S.i) return; S.i = i; const p = S.pts[i];
  c.hidden = false; c.style.left = `${i / (S.pts.length - 1) * 100}%`; $('u', c).style.top = `${S.y(p.v)}%`; el.classList.add('on'); stats(S.sum, p);
}
{
  const el = $('#chart'), at = (e) => { const r = ($('.t-plot', el) || el).getBoundingClientRect(); return Math.round((e.clientX - r.left) / r.width * (S.pts.length - 1)); };
  el.addEventListener('pointerdown', (e) => { if (S.pts.length > 1) scrub(at(e)); });
  el.addEventListener('pointermove', (e) => { if (S.pts.length > 1 && (e.pointerType === 'mouse' || e.buttons || e.pressure > 0)) scrub(at(e)); });
  for (const k of ['pointerleave', 'pointercancel', 'blur']) el.addEventListener(k, () => scrub(null));
  el.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') scrub(null); });
  el.addEventListener('keydown', (e) => { if (S.pts.length < 2) return; const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (d) { e.preventDefault(); scrub((S.i ?? (d < 0 ? S.pts.length : -1)) + d); } else if (e.key === 'Escape') scrub(null); });
}

// ---------- a month of days ----------
function calendar() {
  const by = st.days(st.filter(S.bets, { ...S.f, from: 0 }), dayKey), m = S.month || (S.month = new Date(new Date().getFullYear(), new Date().getMonth(), 1)), n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), today = dayKey(Date.now()); let cells = '', sum = 0, any = false;
  for (let i = 0; i < m.getDay(); i++) cells += '<span></span>';
  for (let d = 1; d <= n; d++) {
    const date = new Date(m.getFullYear(), m.getMonth(), d), k = dayKey(date), o = by.get(k); if (!o) { cells += `<span class="${k === today ? 'now' : ''}">${d}</span>`; continue; }
    sum += o.net; any = any || o.n > o.open; const c = o.open === o.n ? 'op' : cls(o.net) || 'ev';
    cells += `<button type="button" data-day="${k}" class="${c}${k === today ? ' now' : ''}" aria-pressed="${S.day === k}" aria-label="${date.toLocaleDateString([], { month: 'long', day: 'numeric' })}, ${plural(o.n, 'bet')}${c === 'op' ? ', open' : `, ${cash(o.net, true)}`}"><b>${d}</b><small>${c === 'op' ? `${o.n} open` : short(o.net)}</small></button>`;
  }
  $('#cal').innerHTML = `<header><b>${m.toLocaleDateString([], { month: 'long', year: 'numeric' })}</b><em class="${cls(sum)}">${any ? cash(sum, true) : ''}</em><button type="button" data-mo="-1" aria-label="Previous month">\u2039</button><button type="button" data-mo="1" aria-label="Next month">\u203a</button></header><div class="t-days">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<i>${d}</i>`).join('')}${cells}</div>`;
}

// ---------- filters ----------
function chips() {
  const say = (dim, l) => { const v = S.f[dim]; return !v.length ? l : v.length === 1 ? labelOf(dim, v[0]) : `${v.length} ${l.toLowerCase()}`; }, drop = (k, l) => `<button type="button" data-drop="${k}" aria-pressed="true" aria-label="${esc(l)}, remove this filter">${esc(l)}${ICON.x}</button>`;
  $('#chips').innerHTML = `<button type="button" data-all aria-pressed="${!st.active(S.f) && !S.day}">All</button>${CHIPS.map(([d, l]) => `<button type="button" data-dim="${d}" aria-pressed="${S.f[d].length > 0}" aria-haspopup="dialog">${esc(say(d, l))}${ICON.plus}</button>`).join('')}${S.f.grade.length ? drop('grade', S.f.grade.length === 1 ? labelOf('grade', S.f.grade[0]) : `${S.f.grade.length} grades`) : ''}${S.f.band.length ? drop('band', S.f.band.length === 1 ? labelOf('band', S.f.band[0]) : `${S.f.band.length} price bands`) : ''}${S.f.beat ? drop('beat', 'Beat the fair price') : ''}${S.day ? drop('day', new Date(`${S.day}T12:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })) : ''}`;
}
function sheet(dim) {
  const el = $('#fSheet'); S.sheet = dim; $('#fScrim').hidden = el.hidden = !dim; document.documentElement.classList.toggle('t-open', !!dim); if (!dim) return;
  const opts = st.options(S.inPer, dim, TB.bookName);
  el.innerHTML = `<header><h2 id="fT">${SHEET[dim]}</h2><button type="button" class="ad-x" data-shut aria-label="Close">${ICON.x}</button></header><ul class="t-opts">${opts.map((o) => `<li><button type="button" role="checkbox" aria-checked="${S.f[dim].includes(o.key)}" data-opt="${esc(o.key)}">${dim === 'book' && o.key ? badge(o.key, o.label) : ''}<span><b>${esc(labelOf(dim, o.key))}</b><small>${plural(o.n, 'bet')}${o.open ? `, ${o.open} open` : ''}</small></span><em class="${cls(o.net)}">${o.n > o.open ? cash(o.net, true) : ''}</em><i class="t-tick" aria-hidden="true"></i></button></li>`).join('')}</ul><footer><button type="button" data-none>Clear</button><button type="button" class="t-done" data-shut>Done</button></footer>`;
  el.focus({ preventScroll: true });
}
function tiles(set) {
  const avg = average(set), bt = st.beat(set); $('#tiles').hidden = !avg; if (!avg) return;
  $('#tiles').innerHTML = `<button type="button" data-tile="grade" class="${gcls(avg)}"><span><i class="b-g ${gcls(avg)}">${avg.letter}</i><b>${evTxt(avg)}</b></span><small>Average price grade</small><u>${plural(avg.n, 'graded bet')}</u>${ICON.go}</button><button type="button" data-tile="beat" aria-pressed="${S.f.beat}" class="ga"><span><b>${Math.round(bt.pct)}%</b></span><small>Beat the fair price</small><u>${bt.k} of ${plural(bt.n, 'graded bet')}</u>${ICON.go}</button>`;
}

// ---------- every bet ----------
function row(b) {
  const L = b.legs, par = L.length > 1, g = ticketGrade(b), w = b.net || 0, fin = done(b), open = S.open === b.id, paid = b.status === 'won' || b.status === 'lost';
  return `<li class="t-it ${esc(b.status)}${open ? ' x' : ''}" data-id="${esc(b.id)}"><button type="button" class="t-row" aria-expanded="${open}">${mark(b)}<span class="t-w"><b><span>${par ? `${L.length}-Leg Parlay` : name(title(L[0]))}</span>${g ? `<i class="b-g ${gcls(g)}" title="Price grade ${g.letter}, ${evTxt(g)}">${g.letter}</i>` : ''}</b><small class="t-sub"${par || fin ? '' : ` data-lv="${esc(b.id)}:0"`}>${par ? legsSay(b) : sub(L[0], b.sport)}</small></span><span class="t-r"><b class="${fin ? cls(w) : ''}">${fin ? (paid ? cash(w, true) : RES[b.status]) : cash(b.stake)}</b><small>${am(b.odds)}<span class="t-x"><i>\u00b7</i>${fin ? `${cash(b.stake)} risked` : `to win ${cash(toWin(b))}`}</span></small></span></button><div class="t-more">${open ? more(b) : ''}</div></li>`;
}
function more(b) {
  const L = b.legs, par = L.length > 1, g = ticketGrade(b), fin = done(b), w = b.net || 0, paid = b.status === 'won' || b.status === 'lost';
  const legs = par ? `<ul class="t-legs">${L.map((x, i) => `<li class="${esc(x.state || 'open')}">${mark(b, [x], true)}<span class="t-w"><b><span>${name(title(x))}</span></b><small class="t-sub"${x.state && x.state !== 'open' ? '' : ` data-lv="${esc(b.id)}:${i}"`}>${sub(x, b.sport)}</small></span>${b.fixed ? '' : `<em>${am(x.odds)}</em>`}</li>`).join('')}</ul>` : '';
  const nums = `<dl class="t-nums"><div><dt>Risk</dt><dd>${cash(b.stake)}</dd></div><div><dt>${fin ? (b.status === 'won' ? 'Won' : b.status === 'lost' ? 'Lost' : 'Returned') : 'To win'}</dt><dd class="${fin ? cls(w) : ''}">${fin ? cash(paid ? Math.abs(w) : b.stake) : cash(toWin(b))}</dd></div><div><dt>${fin ? 'Paid out' : 'Payout'}</dt><dd>${cash(fin ? Math.max(0, b.stake + w) : b.stake + toWin(b))}</dd></div><div><dt>Book</dt><dd class="t-bk">${b.book ? esc(TB.bookName(b.book)) : '\u2013'}</dd></div></dl>`;
  return `<div>${legs}${nums}<p class="b-why">${why(b, g, ticketChance(L))}</p><p class="t-when">Tracked ${esc(new Date(b.created).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))} at ${esc(new Date(b.created).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}${b.fixed ? ', at the price printed on the ticket' : ''}.</p><div class="b-act"><span>${fin ? 'Result wrong?' : 'Set the result'}</span>${['won', 'lost', 'push', ...(fin ? ['open'] : [])].filter((k) => k !== b.status).map((k) => `<button type="button" data-res="${k}">${k === 'open' ? 'Reopen' : RES[k]}</button>`).join('')}<button type="button" data-del>Delete</button></div></div>`;
}
function list() {
  const all = S.day ? st.filter(S.bets, { ...S.f, from: 0 }).filter((b) => dayKey(at(b)) === S.day) : S.mine, open = S.day ? [] : all.filter((b) => !done(b)).sort((a, b) => at(a) - at(b) || a.created - b.created), rest = (S.day ? all : all.filter(done)).sort((a, b) => at(b) - at(a) || b.created - a.created);
  const head = (l, r, c = '') => `<h2 class="t-day"><span>${l}</span><em class="${c}">${r}</em></h2>`; let h = '', k0 = null;
  if (open.length) { const s = st.summary(open); h += `${head('Open', `${plural(open.length, 'bet')}<i>\u00b7</i>${cash(s.atRisk)} at risk<i>\u00b7</i>to win ${cash(s.toWin)}`)}<ul class="t-list">${open.map(row).join('')}</ul>`; }
  for (const b of rest) { const k = dayKey(at(b)); if (k !== k0) { if (k0) h += '</ul>'; const day = rest.filter((x) => dayKey(at(x)) === k), s = st.summary(day); h += `${head(esc(new Date(at(b)).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })), S.day ? `${plural(day.length, 'bet')}${s.n > s.open ? `<i>\u00b7</i>${cash(s.net, true)}` : ''}` : s.n > s.open ? cash(s.net, true) : '', S.day ? '' : cls(s.net))}<ul class="t-list">`; k0 = k; } h += row(b); }
  if (k0) h += '</ul>';
  $('#list').innerHTML = h || `<div class="t-void"><b>${S.day ? 'No bets that day in this view.' : 'No bets in this view.'}</b>${st.active(S.f) || S.day ? '<button type="button" data-all>Show every bet</button>' : ''}</div>`;
}
// One bet opens in place; the rest of the page stays as it is.
function toggle(id) {
  const next = S.open === id ? null : id; S.open = next;
  for (const li of $$('.t-it.x')) { li.classList.remove('x'); $('.t-row', li).setAttribute('aria-expanded', 'false'); const m = $('.t-more', li); setTimeout(() => { if (!li.classList.contains('x')) m.innerHTML = ''; }, 340); }
  const li = next && $(`.t-it[data-id="${CSS.escape(next)}"]`), b = next && S.bets.find((x) => x.id === next); if (!li || !b) return;
  $('.t-more', li).innerHTML = more(b); void li.offsetHeight; li.classList.add('x'); $('.t-row', li).setAttribute('aria-expanded', 'true');
}
// Scores move under open bets without the list being drawn again.
document.addEventListener('tb:live', () => { if (!S.bets) return; for (const el of $$('[data-lv]')) { const [id, i] = el.dataset.lv.split(':'), b = S.bets.find((x) => x.id === id), l = b?.legs[Number(i)]; if (!l) continue; const h = sub(l, b.sport); if (el.innerHTML !== h) el.innerHTML = h; } });

// ---------- breakdowns ----------
function slices() {
  const rows = st.breakdown(S.mine, S.dim, TB.bookName), top = Math.max(0.01, ...rows.map((r) => Math.abs(r.net)));
  $('#brk').innerHTML = `<div class="t-dims" role="group" aria-label="Break down by">${SLICES.map(([k, l]) => `<button type="button" data-bd="${k}" aria-pressed="${S.dim === k}">${l}</button>`).join('')}</div>${rows.length ? `<ul class="t-brk">${rows.map((r) => { const set = r.n - r.open; return `<li><button type="button" data-drill="${esc(r.key)}" aria-label="${esc(labelOf(S.dim, r.key))}: show these bets">${S.dim === 'book' && r.key ? badge(r.key, r.label) : S.dim === 'grade' ? `<i class="b-g ${r.key === 'none' ? 'g0' : gcls({ letter: r.key })}">${r.key === 'none' ? '\u2013' : esc(r.key)}</i>` : ''}<span class="t-bn"><b>${esc(S.dim === 'grade' ? GRADE_SAYS[r.key] || r.key : S.dim === 'band' ? r.label : labelOf(S.dim, r.key))}</b><small>${set ? st.record(r) : ''}${set && r.open ? '<i>\u00b7</i>' : ''}${r.open ? `${r.open} open` : ''}</small></span><span class="t-bar ${cls(r.net)}" aria-hidden="true"><i style="width:${(set ? Math.abs(r.net) / top * 50 : 0).toFixed(1)}%"></i></span><span class="t-bv"><b class="${cls(r.net)}">${set ? cash(r.net, true) : '\u2013'}</b><small>${set && r.roi != null ? `${pct(r.roi)} ROI` : ''}</small></span></button></li>`; }).join('')}</ul><p class="t-note">${S.dim === 'grade' ? 'A grade is the price you took against the fair price, the books\u2019 margin removed, when the bet was tracked. ' : ''}Tap a row to see its bets.</p>` : '<div class="t-void"><b>No bets in this view.</b></div>'}`;
}

// ---------- taps ----------
async function change(b, opt) { const r = await fetch(`/${b.sport}/api/bets/${b.id}`, opt).catch(() => null); if (!r?.ok) { const p = $(`[data-id="${CSS.escape(b.id)}"] .b-act span`); if (p) p.textContent = 'That did not save. Try again.'; return; } S.open = null; await load(); }
const menu = (show) => { const m = $('#perM'); m.hidden = !show; $('#per').setAttribute('aria-expanded', show); if (show) { m.innerHTML = PERIODS.map(([k, l]) => `<button type="button" role="menuitemradio" aria-checked="${S.per === k}" data-per="${k}">${l}</button>`).join(''); $('[aria-checked=true]', m)?.focus(); } };
document.addEventListener('click', (e) => {
  if (e.target.id === 'fScrim') return sheet(null);
  if (!$('#perM').hidden && !e.target.closest('#perM,#per')) menu(false);
  const t = e.target.closest('.bt button,#fSheet button'); if (!t) return; const d = t.dataset, id = t.closest('[data-id]')?.dataset.id, b = id && S.bets.find((x) => x.id === id);
  if ('retry' in d) return load();
  if ('add' in d) return openAdd();
  if (t.id === 'per') return S.bets?.length ? menu($('#perM').hidden) : null;
  if (d.per) { S.per = d.per; keep.set('tb.bets.per', S.per); S.day = null; menu(false); $('#per').focus(); return draw(); }
  if (t.id === 'flip') { S.cal = !S.cal; return draw(); }
  if ('all' in d) { for (const k of Object.keys(st.DIMS)) S.f[k] = []; S.f.beat = false; S.day = null; return draw(); }
  if (d.dim) return sheet(d.dim);
  if (d.drop) { if (d.drop === 'beat') S.f.beat = false; else if (d.drop === 'day') S.day = null; else S.f[d.drop] = []; return draw(); }
  if ('shut' in d) { const dim = S.sheet; sheet(null); return $(`#chips [data-dim="${dim}"]`)?.focus(); }
  if ('none' in d) { S.f[S.sheet] = []; for (const o of $$('#fSheet [data-opt]')) o.setAttribute('aria-checked', 'false'); return draw(); }
  if ('opt' in d) { const v = S.f[S.sheet], i = v.indexOf(d.opt); if (i < 0) v.push(d.opt); else v.splice(i, 1); t.setAttribute('aria-checked', i < 0); return draw(); }
  if (d.tile === 'grade') { S.view = 'brk'; S.dim = 'grade'; draw(); return $('#view').scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  if (d.tile === 'beat') { S.f.beat = !S.f.beat; S.view = 'bets'; return draw(); }
  if (d.view) { S.view = d.view; return draw(); }
  if (d.bd) { S.dim = d.bd; return slices(); }
  if ('drill' in d) { S.f[S.dim] = [d.drill]; S.view = 'bets'; draw(); return $('#chips').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  if (d.mo) { S.month = new Date(S.month.getFullYear(), S.month.getMonth() + Number(d.mo), 1); return calendar(); }
  if (d.day) { S.day = S.day === d.day ? null : d.day; S.view = 'bets'; return draw(); }
  if (b && d.res) return change(b, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: d.res }) });
  if (b && 'del' in d) { if (d.sure) return change(b, { method: 'DELETE' }); d.sure = '1'; t.textContent = 'Delete for good?'; return; }
  if (b && t.classList.contains('t-row')) toggle(id);
});
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (S.sheet) { const dim = S.sheet; sheet(null); $(`#chips [data-dim="${dim}"]`)?.focus(); } else if (!$('#perM').hidden) { menu(false); $('#per').focus(); } });
const shots = (list) => [...(list || [])].filter((f) => f.type.startsWith('image/')), shut = () => !document.documentElement.classList.contains('ad-open');
document.addEventListener('paste', (e) => { const f = shots(e.clipboardData?.files); if (f.length && shut()) { e.preventDefault(); openAdd(f); } });
document.addEventListener('dragover', (e) => { if (shut() && [...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
document.addEventListener('drop', (e) => { if (!shut()) return; const f = shots(e.dataTransfer?.files); if (f.length) { e.preventDefault(); openAdd(f); } });
if (location.hash === '#add') { history.replaceState(null, '', location.pathname); openAdd(); }
addEventListener('tb:tracked', load); document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
load();
