// The Bets page: this device's tracked bets, their profit over time, a month of days, a grade for each price and a
// result for each bet. Quick pick (add.js) adds bets from a picture or a typed line.
import { ticketGrade, ticketChance, average } from './grade.js';
import { openAdd, gcls, evTxt } from './add.js';
const $ = (s) => document.querySelector(s), TB = window.TB, { esc, am, badge } = TB;
const SP = { nfl: 'NFL', ncaaf: 'NCAAF', nhl: 'NHL', mlb: 'MLB' }, MK = { s: 'Spread', t: 'Total', ml: 'Moneyline', rl: 'Run line', f5: 'First five', tt: 'Team total', h1s: '1st half spread', h1t: '1st half total', prop: 'Player' };
const S = { bets: null, range: 'all', show: 'all', day: null, month: null, open: null };
const cash = (n, sign) => `${n < 0 ? '\u2212' : sign && n > 0 ? '+' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: Math.abs(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const done = (b) => b.status !== 'open', at = (b) => { const t = Math.max(...b.legs.map((l) => Date.parse(l.start || '') || 0)); return t || b.settled || b.created; };
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const inRange = (b) => S.range === 'all' || at(b) >= Date.now() - Number(S.range) * 864e5;
const toWin = (b) => b.stake * (b.odds > 0 ? b.odds / 100 : 100 / -b.odds), cls = (n) => (n > 0 ? 'up' : n < 0 ? 'dn' : '');
const seg = (id, opts, on) => { $(id).innerHTML = opts.map(([k, l]) => `<button type="button" data-k="${k}" aria-pressed="${k === on}">${l}</button>`).join(''); };

async function load() {
  try { const r = await fetch('/api/mybets', { cache: 'no-store' }); if (!r.ok) throw 0; S.bets = (await r.json()).bets; draw(); }
  catch { if (!S.bets) { $('#empty').hidden = false; $('#empty').innerHTML = '<div class="b-none"><b>Your bets did not load</b><p>Check the connection, then try again.</p><button type="button" class="b-go" data-retry>Try again</button></div>'; } }
}
function draw() {
  const has = S.bets.length > 0; $('#empty').hidden = has; $('#sum').hidden = $('#tools').hidden = $('#range').hidden = !has;
  if (!has) { $('#list').innerHTML = ''; $('#empty').innerHTML = `<div class="b-none"><b>No bets yet</b><p>Add a slip you already placed with Quick pick above, or tap any price on the site to put it in your slip. Your profit, record and price grades build up here, settled from the final scores.</p><div><a class="b-go" href="/edges">See today's edges</a><a class="b-alt" href="/board">Browse the odds</a></div></div>`; return; }
  seg('#range', [['7', '7 days'], ['30', '30 days'], ['all', 'All time']], S.range); seg('#show', [['all', 'All'], ['open', 'Open'], ['done', 'Settled']], S.show);
  const mine = S.bets.filter(inRange), set = mine.filter(done).sort((a, b) => at(a) - at(b)), net = set.reduce((s, b) => s + (b.net || 0), 0), risk = set.filter((b) => b.status === 'won' || b.status === 'lost').reduce((s, b) => s + b.stake, 0), n = (k) => set.filter((b) => b.status === k).length, op = S.bets.filter((b) => !done(b)), avg = average(mine);
  $('#nums').innerHTML = `<small>Profit</small><strong class="${cls(net)}">${cash(net, true)}</strong><dl><div><dt>Return</dt><dd class="${cls(net)}">${risk ? `${net < 0 ? '\u2212' : net > 0 ? '+' : ''}${Math.abs(net / risk * 100).toFixed(1)}%` : '\u2013'}</dd></div><div><dt>Record</dt><dd>${n('won')}-${n('lost')}${n('push') + n('void') ? `-${n('push') + n('void')}` : ''}</dd></div><div><dt>Risked</dt><dd>${cash(risk)}</dd></div>${avg ? `<div><dt>Price grade</dt><dd title="Average edge of ${avg.n} graded ${avg.n === 1 ? 'bet' : 'bets'}, weighed by stake"><i class="b-g ${gcls(avg)}">${avg.letter}</i>${evTxt(avg)}</dd></div>` : ''}</dl>`;
  line(set); calendar(); $('#risk').innerHTML = op.length ? `<b>${op.length}</b> open, ${cash(op.reduce((s, b) => s + b.stake, 0))} at risk` : ''; list(mine);
}
let pts = [];
function line(set) {
  const W = 600, H = 150; let sum = 0; pts = [{ v: 0 }, ...set.map((b) => ({ v: (sum += b.net || 0), b }))];
  if (pts.length < 2) { $('#line').innerHTML = '<p class="b-wait">Your profit line starts with the first settled bet.</p>'; return; }
  const lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v)), k = (H - 20) / (hi - lo || 1), y = (v) => H - 10 - (v - lo) * k, x = (i) => i / (pts.length - 1) * W, d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
  $('#line').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="${cls(sum)}" role="img" aria-label="Profit after each settled bet, now ${cash(sum, true)}"><path class="z" d="M0 ${y(0)}H${W}"/><path class="a" d="${d}L${W} ${y(0)}L0 ${y(0)}Z"/><path class="l" d="${d}"/></svg><i class="b-cur" hidden></i><span class="b-tip" hidden></span>`;
}
$('#line').addEventListener('pointermove', (e) => { const c = $('.b-cur'), t = $('.b-tip'); if (!c || pts.length < 2) return; const r = $('#line').getBoundingClientRect(), i = Math.max(0, Math.min(pts.length - 1, Math.round((e.clientX - r.left) / r.width * (pts.length - 1)))), x = i / (pts.length - 1) * 100, p = pts[i]; c.hidden = t.hidden = false; c.style.left = `${x}%`; t.style.left = `${Math.max(16, Math.min(84, x))}%`; t.innerHTML = `<b class="${cls(p.v)}">${cash(p.v, true)}</b> ${p.b ? esc(new Date(at(p.b)).toLocaleDateString([], { month: 'short', day: 'numeric' })) : 'start'}`; });
$('#line').addEventListener('pointerleave', () => { for (const s of ['.b-cur', '.b-tip']) if ($(s)) $(s).hidden = true; });

function calendar() {
  const by = new Map(); for (const b of S.bets) { const k = dayKey(at(b)), o = by.get(k) || { n: 0, net: 0, open: 0 }; o.n++; if (done(b)) o.net += b.net || 0; else o.open++; by.set(k, o); }
  const m = S.month || (S.month = new Date(new Date().getFullYear(), new Date().getMonth(), 1)), days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), today = dayKey(Date.now()); let cells = '', sum = 0;
  for (let i = 0; i < m.getDay(); i++) cells += '<span></span>';
  for (let d = 1; d <= days; d++) { const k = dayKey(new Date(m.getFullYear(), m.getMonth(), d)), o = by.get(k); if (o) sum += o.net; const c = !o ? '' : o.open === o.n ? 'op' : cls(o.net) || 'ev'; cells += o ? `<button type="button" data-day="${k}" class="${c}${k === today ? ' now' : ''}" aria-pressed="${S.day === k}" aria-label="${new Date(m.getFullYear(), m.getMonth(), d).toLocaleDateString([], { month: 'long', day: 'numeric' })}, ${o.n} ${o.n === 1 ? 'bet' : 'bets'}">${d}<small>${c === 'op' ? 'open' : `${o.net < 0 ? '\u2212' : o.net > 0 ? '+' : ''}${Math.abs(o.net) >= 1000 ? `${(Math.abs(o.net) / 1000).toFixed(1)}k` : Math.round(Math.abs(o.net))}`}</small></button>` : `<span class="${k === today ? 'now' : ''}">${d}</span>`; }
  $('#cal').innerHTML = `<header><button type="button" data-mo="-1" aria-label="Previous month">\u2039</button><b>${m.toLocaleDateString([], { month: 'long', year: 'numeric' })}</b><em class="${cls(sum)}">${sum ? cash(sum, true) : ''}</em><button type="button" data-mo="1" aria-label="Next month">\u203a</button></header><div class="b-days">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<i>${d}</i>`).join('')}${cells}</div>`;
}
const RES = { won: 'Won', lost: 'Lost', push: 'Push', void: 'Void', open: 'Open' };
const fairAm = (p) => am(Math.round(p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p));
// Why a ticket has its grade: the price taken against the fair one, margin removed, as it stood when the bet was tracked.
const why = (b, g, pc) => (g ? `<i class="b-g ${gcls(g)}">${g.letter}</i><span>Price grade: <b>${evTxt(g)}</b> at ${am(b.odds)} against a fair ${fairAm(pc)} when you tracked it${b.legs.length > 1 ? ', the legs\u2019 fair chances multiplied' : ''}.</span>` : `<i class="b-g g0">\u2013</i><span>No price grade: ${b.legs.length > 1 && b.legs.every((l) => l.p > 0) ? 'two legs share a game, so their chances do not multiply.' : 'no fair price was known for this bet when it was tracked.'}</span>`);
function item(b) {
  const L = b.legs, par = L.length > 1, l = L[0], live = !done(b) && window.tbLive?.text(b.sport, l.gid), w = b.net || 0, open = S.open === b.id, g = ticketGrade(b), pc = ticketChance(L);
  const legRow = (x) => `<li class="${esc(x.state)}"><i></i><span><b>${esc(x.label)}</b><small>${esc(x.matchup)}</small></span>${b.fixed ? '' : `<em>${am(x.odds)}</em>`}</li>`, fin = !par && (l.got != null ? `finished with ${l.got}` : l.final ? `final ${l.final.a}-${l.final.h}` : '');
  return `<li class="b-it ${b.status}" data-id="${esc(b.id)}"><button type="button" class="b-main" aria-expanded="${open}">${badge(b.book, TB.bookName(b.book))}<span class="b-w"><b>${esc(par ? `${L.length}-leg parlay` : l.label)}${g ? `<i class="b-g ${gcls(g)}" title="Price grade ${g.letter}, ${evTxt(g)}">${g.letter}</i>` : ''}</b><small>${esc(par ? `${SP[b.sport]}, ${TB.bookName(b.book)}` : [SP[b.sport], l.matchup || MK[l.mkt], fin].filter(Boolean).join(' \u00b7 '))}</small>${live ? `<small class="b-live">${esc(live)}</small>` : ''}</span><span class="b-o"><b>${am(b.odds)}</b><small>${cash(b.stake)}</small></span><span class="b-r ${done(b) ? cls(w) : ''}"><b>${done(b) ? (w ? cash(w, true) : RES[b.status]) : cash(toWin(b))}</b><small>${done(b) ? RES[b.status] : 'to win'}</small></span></button>${par ? `<ul class="b-legs">${L.map(legRow).join('')}</ul>` : ''}${open ? `<p class="b-why">${why(b, g, pc)}</p><div class="b-act"><span>${done(b) ? 'Result wrong?' : 'Set the result'}</span>${['won', 'lost', 'push', ...(done(b) ? ['open'] : [])].filter((k) => k !== b.status).map((k) => `<button type="button" data-res="${k}">${k === 'open' ? 'Reopen' : RES[k]}</button>`).join('')}<button type="button" data-del>Delete</button></div>` : ''}</li>`;
}
function list(mine) {
  const L = mine.filter((b) => (S.show === 'all' || (S.show === 'open') !== done(b)) && (!S.day || dayKey(at(b)) === S.day)).sort((a, b) => at(b) - at(a)); let h = S.day ? `<button type="button" class="b-clear" data-clear>Showing one day. Show every day</button>` : '', k0 = null;
  for (const b of L) { const k = dayKey(at(b)); if (k !== k0) { if (k0) h += '</ul>'; const net = L.filter((x) => done(x) && dayKey(at(x)) === k).reduce((s, x) => s + (x.net || 0), 0); h += `<h2 class="b-day">${new Date(at(b)).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}<em class="${cls(net)}">${net ? cash(net, true) : ''}</em></h2><ul class="b-list">`; k0 = k; } h += item(b); }
  $('#list').innerHTML = L.length ? `${h}</ul>` : `${h}<p class="b-wait">${S.show === 'open' ? 'No open bets.' : 'No bets in this view.'}</p>`;
}
async function change(b, opt) { const r = await fetch(`/${b.sport}/api/bets/${b.id}`, opt).catch(() => null); if (!r?.ok) { const p = $(`[data-id="${CSS.escape(b.id)}"] .b-act span`); if (p) p.textContent = 'That did not save. Try again.'; return; } S.open = null; await load(); }
document.addEventListener('click', (e) => {
  const t = e.target.closest('.bt button'); if (!t) return; const d = t.dataset, id = t.closest('[data-id]')?.dataset.id, b = id && S.bets.find((x) => x.id === id);
  if ('retry' in d) return load();
  if (t.id === 'add') return openAdd();
  if (d.k) { if (t.parentNode.id === 'range') S.range = d.k; else S.show = d.k; return draw(); }
  if (d.mo) { S.month = new Date(S.month.getFullYear(), S.month.getMonth() + Number(d.mo), 1); return calendar(); }
  if (d.day) { S.day = S.day === d.day ? null : d.day; S.range = 'all'; S.show = 'all'; return draw(); }
  if ('clear' in d) { S.day = null; return draw(); }
  if (b && d.res) return change(b, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: d.res }) });
  if (b && 'del' in d) { if (d.sure) return change(b, { method: 'DELETE' }); d.sure = '1'; t.textContent = 'Delete for good?'; return; }
  if (b) { S.open = S.open === id ? null : id; draw(); }
});
const pics = (list) => [...(list || [])].filter((f) => f.type.startsWith('image/')), shut = () => !document.documentElement.classList.contains('ad-open');
document.addEventListener('paste', (e) => { const f = pics(e.clipboardData?.files); if (f.length && shut()) { e.preventDefault(); openAdd(f); } });
document.addEventListener('dragover', (e) => { if (shut() && [...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
document.addEventListener('drop', (e) => { if (!shut()) return; const f = pics(e.dataTransfer?.files); if (f.length) { e.preventDefault(); openAdd(f); } });
if (location.hash === '#add') { history.replaceState(null, '', location.pathname); openAdd(); }
addEventListener('tb:tracked', load); document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
load();
