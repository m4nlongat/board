// The Live page: scores on one side, one game on stage, his numbers on the other. Changing game never reloads the page.
// The stage shows play `at`, `part` of the way through. Replay moves them; so does the slider; a live game adds to the end.
import { createScene, lengthOf } from '/live/scene.js';
import { legNow, askOf } from '/live/sweat.js';

const $ = (q) => document.querySelector(q), root = document.documentElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)'), still = () => calm.matches || root.classList.contains('ux-still');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const scene = createScene($('#cv')), store = new Map(), asked = new Map(), ICON = { play: '<svg viewBox="0 0 24 24"><path d="M8 5.2v13.6L19 12z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/></svg>' };
let games = [], G = null, key = '', at = 0, part = 1, playing = false, speed = 1, mode = 'all', big = [], follow = false, last = 0, raf = 0, team = 'a', only = null;
const css = (c, a = 1) => `rgb(${c.map(Math.round).join(' ')}/${a})`, id = (g) => `${g.sport}/${g.id}`;

/* ---------- getting games ---------- */
async function load(k) {
  if (asked.has(k)) return asked.get(k); const had = store.get(k);
  const p = (async () => { const r = await fetch(`/api/games/${k}${had ? `?rev=${had.rev}` : ''}`); if (!r.ok) throw new Error(String(r.status)); const j = await r.json(); if (!j.same) store.set(k, j); return store.get(k); })().finally(() => asked.delete(k));
  asked.set(k, p); return p;
}
const ahead = (k) => { if (!store.has(k)) load(k).catch(() => {}); };

/* ---------- scores ---------- */
const when = (g) => { const d = new Date(g.start), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { weekday: 'short' })} ${t}`; };
// The list sits on the page, so it wants the logo drawn for the page's theme; the stage always wants the one for dark.
const light = () => getComputedStyle(root).colorScheme.trim() === 'light';
const logo = (t) => (t.logo ? `<img src="${esc(light() ? t.logo.replace('500-dark', '500') : t.logo)}" alt="" width="22" height="22" loading="lazy">` : '<i></i>');
function rail() {
  const NAME = { in: 'On now', post: 'Final', pre: 'Up next' }, row = (g, s, o) => `<span class="t${g.state === 'post' && s.score < o.score ? ' lost' : ''}">${logo(s)}<b>${esc(s.abbr)}</b><em>${g.state === 'pre' ? '' : s.score ?? ''}</em></span>`;
  $('#rail').innerHTML = ['in', 'post', 'pre'].map((st) => { const l = games.filter((g) => g.state === st); return l.length ? `<h2>${NAME[st]}</h2>${l.map((g) => `<a href="#${id(g)}" data-k="${id(g)}"${id(g) === key ? ' aria-current="true"' : ''} class="g ${st}"><small${g.clock === 'Final' ? ' class="fin"' : ''}>${esc(st === 'pre' ? when(g) : g.clock)}</small>${row(g, g.away, g.home)}${row(g, g.home, g.away)}</a>` ).join('')}` : ''; }).join('') || '<p class="quiet">No games today or tomorrow.</p>';
}
let first = true;
async function scores() {
  try { const r = await fetch('/api/games'); if (!r.ok) throw new Error(String(r.status)); games = (await r.json()).games; const s = $('#rail').scrollLeft, y = $('#rail').scrollTop; rail(); $('#rail').scrollLeft = s; $('#rail').scrollTop = y; if (first) { first = false; route(); setTimeout(() => games.filter((g) => g.state !== 'pre').slice(0, 4).forEach((g) => ahead(id(g))), 600); } else if (G && follow && part >= 1) top(); }
  catch { if (first) $('#rail').innerHTML = '<p class="quiet">Scores did not load. Trying again.</p>'; }
  setTimeout(scores, document.hidden ? 30000 : games.some((g) => g.state === 'in') || first ? 5000 : 60000);
}

/* ---------- one game ---------- */
function route() {
  const h = decodeURIComponent(location.hash.slice(1)), g = games.find((x) => id(x) === h || (x.key && `${x.sport}/${x.key}` === h)), k = g ? id(g) : /^(nhl|nfl|ncaaf|mlb)\/\d+$/.test(h) ? h : games[0] ? id(games[0]) : '';
  if (k && k !== key) open(k);
}
async function open(k) {
  key = k; only = null; playing = false; document.querySelectorAll('#rail a').forEach((a) => { const on = a.dataset.k === k; on ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'); if (on && innerWidth < 1000) a.scrollIntoView({ block: 'nearest', inline: 'center' }); });
  const have = store.get(k); if (have) take(have, true); else $('#show').classList.add('wait');
  try { const g = await load(k); if (key === k) take(g, !have); } catch { if (key === k && !have) { $('#show').classList.remove('wait'); G = null; $('#score').innerHTML = ''; $('#cap').innerHTML = '<p>This game did not load. Pick it again to retry.</p>'; key = ''; } }
}
function take(g, fresh) {
  const wasEnd = !G || at >= G.plays.length - 1, pid = G?.plays[at]?.id, n = G?.plays.length || 0; if (!fresh && g === G) return;
  G = g; scene.set(g); big = moments(g); const live = g.state === 'in';
  if (fresh) { $('#show').classList.remove('wait'); scene.size(); follow = live; part = 1; team = 'a'; speed = live ? 1 : 2; mode = 'all'; const end = Math.max(0, g.plays.length - 1); at = live || still() ? end : 0; if (g.plays.length && !still()) { part = 0; playing = true; } }
  else { if (pid) { const i = g.plays.findIndex((p) => p.id === pid); at = i < 0 ? Math.min(at, g.plays.length - 1) : i; } if (follow && wasEnd && g.plays.length > n) { if (still()) at = g.plays.length - 1; else if (part >= 1) { at = Math.min(at + 1, g.plays.length - 1); part = 0; playing = true; } } }
  $('#seek').max = Math.max(0, g.plays.length - 1); $('#show').dataset.sport = g.sport; $('#show').classList.toggle('empty', !g.plays.length); root.style.setProperty('--h', css(scene.colors().h)); root.style.setProperty('--a', css(scene.colors().a));
  graph(); men(); list(); market(); paint(); kick(true);
}
const isBig = (i) => big.includes(i);
// Scoring plays, and where there is a win chance, the plays that moved it most.
function moments(g) {
  const s = new Set(g.plays.flatMap((p, i) => (p.sc ? [i] : [])));
  if (g.hasWp) g.plays.map((p, i) => [Math.abs((p.wp ?? 0.5) - (g.plays[i - 1]?.wp ?? p.wp ?? 0.5)), i]).filter(([d]) => d >= 0.07).sort((a, b) => b[0] - a[0]).slice(0, 6).forEach(([, i]) => s.add(i));
  return [...s].sort((a, b) => a - b);
}

/* ---------- the clock that runs it ---------- */
function kick(snap) { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } if (snap) frameSnap = true; }
let frameSnap = false, shown = -1, half = false;
function frame(now) {
  raf = 0; if (!G) return; const dt = last ? Math.min(60, now - last) : 16; last = now;
  if (playing) {
    const p = G.plays[at]; part += (dt * speed) / lengthOf(G.sport, p || {});
    if (part >= 1) { const next = mode === 'big' ? big.find((i) => i > at) : at + 1 < G.plays.length ? at + 1 : null; if (next == null) { part = 1; playing = false; if (G.state === 'in') follow = true; paint(); } else { at = next; part = 0; } }
  }
  if (at !== shown) { shown = at; half = false; paint(); }
  if (!half && part > 0.3) { half = true; call(); }
  const moving = scene.draw(at, part, frameSnap || still()); frameSnap = false;
  if ((playing || moving) && !document.hidden) raf = requestAnimationFrame(frame); else last = 0;
}
const go = (i, run) => { if (!G) return; at = Math.max(0, Math.min(G.plays.length - 1, i)); part = run && !still() ? 0 : 1; playing = !!run && !still(); follow = G.state === 'in' && at === G.plays.length - 1; shown = -1; paint(); kick(); };

/* ---------- what is on screen for this play ---------- */
const roll = (el, v) => { const s = String(v ?? ''); if (el.dataset.v === s) return; const had = el.dataset.v; el.dataset.v = s; el.innerHTML = `<b${had != null && !still() ? ' class="up"' : ''}>${esc(s)}</b>`; };
function top() {
  const p = G.plays[at], end = at >= G.plays.length - 1, row = games.find((g) => id(g) === key), t = end && row?.state === 'in' ? row : null, el = $('#score');
  if (el.dataset.k !== key) { el.dataset.k = key; const side = (s, c) => `<div class="s ${c}"><img src="${esc(s.logo)}" alt="" width="44" height="44"><span>${esc(s.abbr)}<small>${esc(s.record || '')}</small></span><strong></strong></div>`; el.innerHTML = `${side(G.away, 'aw')}<div class="c"><b></b><small></small></div>${side(G.home, 'ho')}`; el.querySelectorAll('img').forEach((i) => { i.onerror = () => i.remove(); }); }
  const pre = G.state === 'pre'; roll(el.querySelector('.aw strong'), pre ? '' : end ? t?.away.score ?? G.away.score : p?.as); roll(el.querySelector('.ho strong'), pre ? '' : end ? t?.home.score ?? G.home.score : p?.hs);
  const P = { nhl: (n) => (n > 4 ? 'SO' : n > 3 ? 'OT' : `P${n}`), mlb: () => '' }[G.sport] || ((n) => (n > 4 ? 'OT' : `Q${n}`));
  el.querySelector('.c b').textContent = pre ? when(G) : end && G.state !== 'pre' ? t?.clock || G.clock : `${P(p.per)} ${p.clk}`.trim(); el.querySelector('.c small').textContent = pre ? 'Starts' : end ? (G.state === 'in' ? 'Live' : '') : 'Replay'; el.classList.toggle('isnow', end && G.state === 'in');
}
const TAG = { goal: 'Goal', shot: 'Save', miss: 'Missed', block: 'Blocked', hit: 'Hit', give: 'Giveaway', take: 'Takeaway', pen: 'Penalty', rush: 'Run', pass: 'Catch', inc: 'Incomplete', sack: 'Sack', int: 'Interception', fum: 'Fumble', kick: 'Kickoff', punt: 'Punt', fg: 'Field goal', hr: 'Home run', out: 'Out', k: 'Strikeout', bb: 'Walk' };
const tag = (p) => (p.td ? 'Touchdown' : p.k === 'hit' && G.sport === 'mlb' ? 'Hit' : p.k === 'fg' && !p.good ? 'No good' : TAG[p.k] || '');
function call() { const p = G.plays[at], el = $('#call'), loud = p && !still() && playing && (p.sc || p.td || /^(int|fum|hr)$/.test(p.k)); el.className = 'call'; if (!loud) return; void el.offsetWidth; el.textContent = tag(p); el.style.setProperty('--c', css(scene.colors()[p.t] || [255, 255, 255])); el.classList.add('on'); }
function paint() {
  if (!G) return; const p = G.plays[at]; top();
  const who = p && (G.people.find((x) => x.id === p.who[0]) || null), tm = p?.t === 'h' ? G.home : p?.t === 'a' ? G.away : null;
  $('#cap').innerHTML = p ? `${who?.img ? `<img src="${esc(who.img)}" alt="" width="46" height="46" onerror="this.remove()">` : ''}<p><small style="--c:${css(scene.colors()[p.t] || [200, 200, 200])}">${[tm?.abbr, tag(p), p.dd, p.mph ? `${p.mph} mph ${p.pitch || ''}` : ''].filter(Boolean).map(esc).join(' · ')}</small>${esc(p.text)}</p>` : `<p>${G.state === 'pre' ? `${esc(`Starts ${when(G)}${G.venue ? ` at ${G.venue}` : ''}.`)} Every play lands here once it does.` : 'The source has no play-by-play for this game.'}</p>`;
  $('#seek').value = at; $('#seek').setAttribute('aria-valuetext', p ? p.text : ''); $('#graph').style.setProperty('--p', G.plays.length > 1 ? at / (G.plays.length - 1) : 1);
  const b = $('#play'); b.innerHTML = playing ? ICON.pause : ICON.play; b.setAttribute('aria-label', playing ? 'Pause' : 'Play'); $('#speed').textContent = `${speed}×`; document.querySelectorAll('#mode button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.m === mode)); $('#head').hidden = G.state !== 'in' || follow;
  mine();
  document.querySelectorAll('#big li').forEach((l) => { l.toggleAttribute('data-on', +l.dataset.i === at); l.toggleAttribute('data-past', +l.dataset.i < at); }); facts();
}

/* ---------- the numbers up to this play ---------- */
const SHOTS = /^(goal|shot|miss)$/, other = (t) => (t === 'h' ? 'a' : 'h');
function facts() {
  const L = G.plays.slice(0, at + 1), n = (t, f) => L.reduce((s, p) => s + (p.t === t && f(p) ? 1 : 0), 0), sum = (t, f) => L.reduce((s, p) => s + (p.t === t ? f(p) || 0 : 0), 0); let rows = [], say = ''; const nm = (t) => (t === 'h' ? G.home : G.away).short;
  if (G.sport === 'nhl') {
    const close = (p) => /goal|shot/.test(p.k) && p.x != null && Math.hypot(89 - Math.abs(p.x), p.y) <= 25; rows = [['Shots on goal', (t) => n(t, (p) => /goal|shot/.test(p.k))], ['Shots from close in', (t) => n(t, close)], ['Hits', (t) => n(t, (p) => p.k === 'hit')]];
    const tries = L.filter((p) => SHOTS.test(p.k) || p.k === 'block').slice(-10).map((p) => (p.k === 'block' ? other(p.t) : p.t)), h = tries.filter((t) => t === 'h').length; if (tries.length === 10 && Math.max(h, 10 - h) >= 7) say = `${nm(h >= 7 ? 'h' : 'a')} took ${Math.max(h, 10 - h)} of the last 10 shot attempts.`;
  } else if (G.sport === 'mlb') { rows = [['Hits', (t) => n(t, (p) => p.k === 'hit' || p.k === 'hr')], ['Strikeouts at bat', (t) => n(t, (p) => p.k === 'k')], ['Walks', (t) => n(t, (p) => p.k === 'bb')]]; }
  else { const run = (p) => /rush|pass|sack/.test(p.k); rows = [['Yards', (t) => sum(t, (p) => (run(p) ? p.yds : 0))], ['Plays of 15+ yards', (t) => n(t, (p) => run(p) && p.yds >= 15)], ['Turnovers', (t) => n(t, (p) => p.turn && /int|fum/.test(p.k))]]; const p = L.at(-1), d = p ? L.filter((q) => q.d === p.d && q.t === p.t && /rush|pass|sack|inc/.test(q.k)) : []; if (d.length > 1) say = `${nm(p.t)} drive: ${d.length} plays, ${d.reduce((s, q) => s + (q.yds || 0), 0)} yards.`; }
  const wp = L.at(-1)?.wp, w = wp == null || (at === G.plays.length - 1 && G.state === 'post') ? '' : Math.round(wp * 100) === 50 ? 'Even chances.' : `${nm(wp >= 0.5 ? 'h' : 'a')} ${Math.min(99, Math.round(Math.max(wp, 1 - wp) * 100))}% to win.`;
  $('#say').textContent = [w, say].filter(Boolean).join(' '); $('#bars').innerHTML = L.length ? rows.map(([l, f]) => { const a = f('a'), h = f('h'), s = Math.max(1, Math.max(0, a) + Math.max(0, h)); return `<div><b>${a}</b><span>${l}</span><b>${h}</b><i style="--w:${Math.max(0, a) / s}"></i><i style="--w:${Math.max(0, h) / s}"></i></div>`; }).join('') : '';
}
function graph() {
  const n = G.plays.length, el = $('#graph'); if (n < 2) { el.innerHTML = ''; return; } const W = 1000, x = (i) => ((i / (n - 1)) * W).toFixed(1), v = [];
  if (G.hasWp) for (const p of G.plays) v.push(p.wp == null ? 0 : (p.wp - 0.5) * 2);
  else { let m = 0, s = 0; for (const p of G.plays) { m *= Math.exp(-Math.max(0, (p.sec || 0) - s) / 200); s = p.sec || s; const t = SHOTS.test(p.k) ? p.t : p.k === 'block' ? other(p.t) : null; if (t) m += t === 'h' ? 1 : -1; v.push(m); } const top = Math.max(3, ...v.map(Math.abs)); v.forEach((q, i) => { v[i] = q / top; }); }
  const y = (q) => (50 - q * 44).toFixed(1), d = v.map((q, i) => `${i ? 'L' : 'M'}${x(i)} ${y(q)}`).join(''), per = G.plays.flatMap((p, i) => (i && p.per !== G.plays[i - 1].per ? [i] : []));
  el.innerHTML = `<span class="k">${G.hasWp ? 'Chance to win' : 'Who is shooting more'}</span><span class="tm"><i style="background:var(--h)"></i>${esc(G.home.abbr)} above <i style="background:var(--a)"></i>${esc(G.away.abbr)} below</span><svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><defs><clipPath id="cu"><rect width="1000" height="50"/></clipPath><clipPath id="cd"><rect y="50" width="1000" height="50"/></clipPath></defs>${per.map((i) => `<path class="per" d="M${x(i)} 0V100"/>`).join('')}<path d="M0 50H1000" class="mid"/><g fill="var(--h)" stroke="var(--h)" clip-path="url(#cu)"><path class="f" d="${d}V50H0Z"/><path class="l" d="${d}"/></g><g fill="var(--a)" stroke="var(--a)" clip-path="url(#cd)"><path class="f" d="${d}V50H0Z"/><path class="l" d="${d}"/></g></svg>${G.plays.map((p, i) => (p.sc && p.t ? `<i class="dot" style="left:${(i / (n - 1)) * 100}%;top:${y(v[i])}%;background:var(--${p.t})"></i>` : '')).join('')}<i class="now"></i>`;
}
function list() { $('#bigh').hidden = !big.length; $('#big').innerHTML = big.map((i) => { const p = G.plays[i], d = G.hasWp && p.wp != null && G.plays[i - 1]?.wp != null ? Math.round((p.wp - G.plays[i - 1].wp) * 100) : 0; return `<li data-i="${i}"><button type="button" style="--c:var(--${p.t || 'h'})"><small>${esc(G.sport === 'mlb' ? p.clk : `${G.sport === 'nhl' ? 'P' : 'Q'}${p.per} ${p.clk}`)}</small><span>${esc(p.text)}</span><b>${p.sc ? `${p.as}-${p.hs}` : ''}${Math.abs(d) >= 7 ? `<em>${esc(d > 0 ? G.home.abbr : G.away.abbr)} +${Math.abs(d)}%</em>` : ''}</b></button></li>`; }).join(''); }

/* ---------- prices ---------- */
// The Odds page's prices for this game: the best book on each side and the fair price, the way the board works them out.
const AM = (n) => (n == null ? '' : n > 0 ? `+${n}` : String(n)), SL = (n) => (n == null ? '' : n > 0 ? `+${n}` : String(n));
function market() {
  const o = G.odds, el = $('#mkt'); if (!o || G.state === 'post') { el.hidden = true; return; } el.hidden = false;
  const side = (lab, b, fair) => (b ? `<div class="r"><span>${lab}</span><b>${esc(AM(b.odds))}</b><small>${esc(b.book)}${b.ev > 0 ? ` <em>+${b.ev.toFixed(1)}%</em>` : ''}</small><i>fair ${esc(AM(fair))}</i></div>` : '');
  const box = (name, m, rows) => (m ? `<div class="m"><h3>${name}</h3>${rows(m)}</div>` : '');
  el.innerHTML = `<header><h2>${G.state === 'in' ? 'Live prices' : 'Prices'}</h2><a href="/board#${esc(G.sport)}">Every book</a></header><div class="ms">${
    box('Spread', o.s, (m) => side(`${esc(G.away.abbr)} ${esc(SL(m.best.away?.line ?? -m.line))}`, m.best.away, m.fair?.away) + side(`${esc(G.home.abbr)} ${esc(SL(m.best.home?.line ?? m.line))}`, m.best.home, m.fair?.home))
  }${box('Total', o.t, (m) => side(`Over ${esc(m.best.over?.line ?? m.line)}`, m.best.over, m.fair?.over) + side(`Under ${esc(m.best.under?.line ?? m.line)}`, m.best.under, m.fair?.under))
  }${box('Winner', o.ml, (m) => side(esc(G.away.abbr), m.best.away, m.fair?.away) + side(esc(G.home.abbr), m.best.home, m.fair?.home))}</div>`;
}

/* ---------- your bets on this game ---------- */
// This device's tracked bets with a leg in this game. Their standing follows the play on stage, so a replay shows when a
// bet was covering and when it was not.
let BETS = null, propNow = new Map();
const nm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
async function bets() { try { const r = await fetch('/api/mybets'); if (r.ok) { BETS = (await r.json()).bets || []; if (G) { askProps(); mine(); } } } catch { /* no bets shown */ } }
const legsHere = () => (BETS || []).flatMap((b) => b.legs.map((l, i) => ({ b, l, i }))).filter(({ b, l }) => { if (b.sport !== G.sport) return false; const [a, h] = String(l.matchup || '').split(' @ '); return (nm(a) === nm(G.away.name) && nm(h) === nm(G.home.name)) || (l.aa === G.away.abbr && l.ha === G.home.abbr && Math.abs(Date.parse(l.start || 0) - Date.parse(G.start)) < 18 * 3600e3); });
async function askProps() { const k = key, asks = legsHere().filter(({ l }) => l.mkt === 'prop').map(({ b, l }) => askOf(b.sport, l)).filter(Boolean); if (!asks.length || G.state === 'pre') return; try { const j = await (await fetch(`/api/games/now?q=${asks.join(',')}`)).json(); if (k !== key) return; asks.forEach((a, i) => j.got[i] && propNow.set(a, j.got[i])); mine(); } catch { /* left out */ } }
function mine() {
  const el = $('#mine'), here = BETS ? legsHere() : []; if (!here.length) { el.hidden = true; return; } el.hidden = false;
  const p = G.plays[at], end = at >= G.plays.length - 1, sc = G.state === 'pre' ? null : end ? { a: G.away.score, h: G.home.score } : { a: p?.as, h: p?.hs };
  el.innerHTML = `<h2>Your bets on this game</h2>${here.map(({ b, l }) => { const settled = l.state && l.state !== 'open', n = settled ? null : l.mkt === 'prop' ? legNow(l, null, propNow.get(askOf(b.sport, l))) : sc && legNow(l, sc); const say = settled ? { say: l.state === 'won' ? 'Won' : l.state === 'lost' ? 'Lost' : l.state === 'push' ? 'Push' : 'Void', tone: l.state === 'won' ? 'up' : l.state === 'lost' ? 'dn' : 'eq' } : n; return `<a href="/bets" class="bt"><span><b>${esc(l.label || l.name)}</b><small>${esc(AM(l.odds))}${b.legs.length > 1 ? ` · ${b.legs.length}-leg parlay` : ''} · $${esc(b.stake)}</small></span>${say ? `<em class="${say.tone}">${esc(say.say)}</em>` : `<em class="eq">${G.state === 'pre' ? 'Not started' : ''}</em>`}</a>`; }).join('')}`;
}
addEventListener('focus', bets); document.addEventListener('tb:tracked', bets);

/* ---------- players ---------- */
function men() {
  const el = $('#men'); if (!G.box.length) { el.innerHTML = G.state === 'pre' ? '<p class="quiet">Player stats start with the game.</p>' : ''; return; } const P = new Map(G.people.map((p) => [p.id, p])), y = el.scrollTop;
  el.innerHTML = `<div class="two" role="group" aria-label="Team">${['a', 'h'].map((t) => `<button type="button" data-team="${t}" aria-pressed="${t === team}">${esc((t === 'h' ? G.home : G.away).short)}</button>`).join('')}</div>${only ? `<button type="button" class="only" data-p="${only}">Only ${esc(P.get(only)?.short)}'s plays are drawn. Show all</button>` : ''}${G.box.map((g) => { const rows = g.rows.filter((r) => P.get(r.id)?.t === team); return rows.length ? `<table><thead><tr><th>${esc(g.name)}</th>${g.cols.map((c) => `<td>${esc(c)}</td>`).join('')}</tr></thead><tbody>${rows.map((r) => { const p = P.get(r.id); return `<tr data-p="${r.id}"${r.id === only ? ' data-on' : ''}><th><button type="button">${esc(p.short)}</button><small>${esc(p.pos)}</small></th>${r.v.map((v) => `<td${/^(0|--|0\.0|0\/0)$/.test(v) ? ' class="z"' : ''}>${esc(v)}</td>`).join('')}</tr>`; }).join('')}</tbody></table>` : ''; }).join('')}`; el.scrollTop = y;
}

/* ---------- hands ---------- */
$('#men').addEventListener('click', (e) => { const t = e.target.closest('[data-team]'), p = e.target.closest('[data-p]'); if (t) { team = t.dataset.team; men(); } else if (p) { only = only === p.dataset.p ? null : p.dataset.p; scene.only(only); if (only) { playing = false; at = G.plays.length - 1; part = 1; paint(); if (innerWidth < 1000) $('#stage').scrollIntoView({ block: 'start', behavior: still() ? 'auto' : 'smooth' }); } men(); kick(); } });
$('#rail').addEventListener('pointerover', (e) => { const a = e.target.closest('a'); if (a) ahead(a.dataset.k); }); $('#rail').addEventListener('touchstart', (e) => { const a = e.target.closest('a'); if (a) ahead(a.dataset.k); }, { passive: true });
$('#big').addEventListener('click', (e) => { const l = e.target.closest('li'); if (l) { go(+l.dataset.i, true); if (mode === 'all') stopAfter(); $('#stage').scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }); } });
function stopAfter() { const i = at, w = () => { if (at !== i || !playing) { if (playing && at === i + 1) { playing = false; at = i; part = 1; paint(); kick(); } return; } requestAnimationFrame(w); }; requestAnimationFrame(w); }
$('#seek').addEventListener('input', (e) => go(+e.target.value, false)); $('#head').addEventListener('click', () => go(G.plays.length - 1, true));
$('#play').addEventListener('click', () => { if (!G?.plays.length) return; if (playing) playing = false; else if (still()) return go(at + 1 >= G.plays.length ? 0 : mode === 'big' ? big.find((i) => i > at) ?? 0 : at + 1, false); else { if (at >= G.plays.length - 1 && part >= 1) { at = 0; part = 0; follow = false; } playing = true; } paint(); kick(); });
$('#speed').addEventListener('click', () => { speed = speed >= 4 ? 1 : speed * 2; paint(); });
$('#mode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || !G) return; mode = b.dataset.m; if (mode === 'big' && big.length) { speed = 1; go(isBig(at) && part < 1 ? at : big.find((i) => i > at) ?? big[0], true); } else paint(); });
addEventListener('keydown', (e) => { if (!G || e.target.closest('input,button,a') || e.metaKey || e.ctrlKey) return; if (e.key === ' ') { e.preventDefault(); $('#play').click(); } else if (e.key === 'ArrowRight') go(at + 1, false); else if (e.key === 'ArrowLeft') go(at - 1, false); });
addEventListener('hashchange', route); new MutationObserver(rail).observe(root, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme:light)').addEventListener('change', rail); new ResizeObserver(() => { scene.size(); kick(true); }).observe($('#cv')); document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
(async function poll() { if (G && !document.hidden && G.state !== 'post') { const k = key; try { const g = await load(k); if (key === k && G) take(g, false); } catch { /* the next one may answer */ } } setTimeout(poll, G?.state === 'in' ? 3000 : 20000); })();
scores(); bets();
