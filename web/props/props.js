// The Props page. The server sends each game's prices already turned into expected amounts; the chance of going over or
// under, the curve reading and the joint price are worked out here with the same math file the server uses, so dragging a line needs no request.
const V = document.querySelector('.pp').dataset.v;
const P = await import(`/props/propmath.js?v=${V}`);
const $ = (s) => document.querySelector(s), esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SPORTS = { nfl: 'NFL', ncaaf: 'NCAAF', nhl: 'NHL', mlb: 'MLB' };
const FB = { game_points: ['Game total', 'points'], team_points: ['Team points', 'points'], passing_yards: ['Passing yards', 'yards'], passing_touchdowns: ['Passing touchdowns', 'touchdowns'], passing_completions: ['Completions', 'completions'], passing_attempts: ['Pass attempts', 'attempts'], passing_interceptions: ['Interceptions thrown', 'interceptions'], 'passing+rushing_yards': ['Passing + rushing yards', 'yards'], passing_longestCompletion: ['Longest completion', 'yards'], rushing_yards: ['Rushing yards', 'yards'], rushing_attempts: ['Rush attempts', 'attempts'], rushing_longestRush: ['Longest rush', 'yards'], receiving_yards: ['Receiving yards', 'yards'], receiving_receptions: ['Receptions', 'catches'], receiving_longestReception: ['Longest reception', 'yards'], 'rushing+receiving_yards': ['Rushing + receiving yards', 'yards'], touchdowns: ['Touchdowns', 'touchdowns'], kicking_totalPoints: ['Kicker points', 'points'], fieldGoals_made: ['Field goals', 'field goals'], defense_combinedTackles: ['Tackles + assists', 'tackles'], defense_sacks: ['Sacks', 'sacks'] };
const LABEL = {
  nfl: FB, ncaaf: FB,
  nhl: { game_points: ['Game total', 'goals'], team_points: ['Team goals', 'goals'], points: ['Goals', 'goals'], assists: ['Assists', 'assists'], 'goals+assists': ['Points', 'points'], shots_onGoal: ['Shots on goal', 'shots'], 'powerPlay_goals+assists': ['Power-play points', 'points'], blocks: ['Blocked shots', 'blocks'], goalie_saves: ['Saves', 'saves'] },
  mlb: { game_points: ['Game total', 'runs'], team_points: ['Team runs', 'runs'], batting_hits: ['Hits', 'hits'], batting_totalBases: ['Total bases', 'bases'], batting_homeRuns: ['Home runs', 'home runs'], batting_RBI: ['Runs batted in', 'RBI'], points: ['Runs', 'runs'], 'batting_hits+runs+rbi': ['Hits + runs + RBI', 'total'], batting_singles: ['Singles', 'singles'], batting_doubles: ['Doubles', 'doubles'], batting_stolenBases: ['Stolen bases', 'steals'], batting_basesOnBalls: ['Walks', 'walks'], batting_strikeouts: ['Batter strikeouts', 'strikeouts'], pitching_strikeouts: ['Pitcher strikeouts', 'strikeouts'], pitching_outs: ['Pitcher outs', 'outs'], pitching_hits: ['Hits allowed', 'hits'], pitching_basesOnBalls: ['Walks allowed', 'walks'], pitching_earnedRuns: ['Earned runs', 'runs'] },
};
const TEAM_STAT = new Set(['game_points', 'team_points']);
const pct = (p, d = 1) => `${(100 * p).toFixed(d)}%`, sgn = (x, d = 1) => `${x > 0 ? '+' : x < 0 ? '\u2212' : ''}${Math.abs(x).toFixed(d)}`;
const am = (o) => (o == null ? '\u2013' : o > 0 ? `+${o}` : `\u2212${Math.abs(o)}`), n0 = (x) => Number(x).toLocaleString('en-US');
const fairOdds = (p) => { const d = 1 / Math.max(1e-6, p); return d >= 2 ? Math.round((d - 1) * 100) : -Math.round(100 / (d - 1)); };
const usd = (v) => `${v >= 0 ? '+' : '\u2212'}$${Math.abs(100 * v).toFixed(2)}`;
// The best price on a prop is picked by the math file (bestPrice): the highest average return if the other books are right.
const bestOf = (r, line, side) => P.bestPrice(r.books, line, side);
const evCls = (v) => (v >= 0.02 ? ' up' : v < 0 ? ' dn' : '');
const when = (t, long) => { const d = new Date(t), today = d.toDateString() === new Date().toDateString(); return `${today && !long ? 'Today' : d.toLocaleDateString([], { weekday: 'short', ...(long || Math.abs(d - Date.now()) > 6 * 864e5 ? { month: 'short', day: 'numeric' } : {}) })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`; };
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

const S = { stand: new Map(), sport: 'nfl', slate: null, game: null, g: null, who: null, stat: null, line: null, filter: 'all', q: '', open: new Set(), form: new Map(), span: 10, legs: [], token: 0 };
const lab = (stat) => LABEL[S.sport][stat] || [stat.replace(/[_+]/g, ' '), ''];
const curveOf = (stat) => S.slate?.study?.stats?.[stat]?.curve;
const who = (w) => (S.g.players[w] || { name: w === 'home' ? S.g.home.name : w === 'away' ? S.g.away.name : `${S.g.away.abbr} at ${S.g.home.abbr}`, home: w === 'home' ? 1 : w === 'away' ? 0 : -1, role: null });
const teamAbbr = (p) => (p.home === 1 ? S.g.home.abbr : p.home === 0 ? S.g.away.abbr : '');
const row = (w, s) => S.g?.rows.find((r) => r.who === w && r.stat === s);
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };

function readHash() { const [sport, game, w, stat] = decodeURIComponent(location.hash.slice(1)).split('|'); if (SPORTS[sport]) S.sport = sport; S.game = game || null; S.who = w || null; S.stat = stat || null; }
function writeHash() { const parts = [S.sport, S.game, S.who, S.stat]; while (parts.length && !parts.at(-1)) parts.pop(); history.replaceState(null, '', `#${parts.map((x) => encodeURIComponent(x || '')).join('|')}`); }

async function loadSlate(first) {
  const t = ++S.token, sport = S.sport; let j;
  try { const r = await fetch(`/api/props/${sport}`); if (!r.ok) throw new Error(r.status); j = await r.json(); } catch { if (t === S.token && first) $('#sheet').innerHTML = '<p class="empty">Prices could not be read just now. Trying again in a moment.</p>'; if (first) setTimeout(() => loadSlate(true), 5000); return; }
  if (t !== S.token || sport !== S.sport) return; S.slate = j;
  if (S.game && S.game !== 'all' && !j.games.some((g) => g.id === S.game)) { S.game = S.who = S.stat = null; }
  if (!S.game && j.games.length) S.game = j.games[0].id;
  drawGames(); drawRecord();
  if (!j.games.length) { S.g = null; S.game = null; $('#detail').hidden = true; $('#work').style.gridTemplateColumns = '1fr'; const st = j.study;
    $('#sheet').innerHTML = `<div class="card"><p class="empty">${j.loading ? 'Reading the books\u2026' : !j.enabled ? 'The odds feed is not connected here, so there are no props to show.' : j.error ? 'The odds feed is not answering right now. This page keeps trying.' : `No book is posting ${SPORTS[sport]} player props right now. This page fills in as soon as they do.${st ? ` The curves below were fitted on ${n0(st.games)} ${SPORTS[sport]} games.` : ''}`}</p></div>`;
    drawDock(); if (j.loading || j.error) setTimeout(() => sport === S.sport && loadSlate(true), 3000); return; }
  $('#detail').hidden = false; $('#work').style.gridTemplateColumns = '';
  if (j.partial) setTimeout(() => sport === S.sport && loadSlate(false), 4000);
  await loadGame();
}
async function loadGame() {
  if (S.game === 'all') { S.g = null; $('#detail').hidden = true; $('#work').style.gridTemplateColumns = '1fr'; drawStandouts(); drawDock(); writeHash(); return; }
  $('#detail').hidden = false; $('#work').style.gridTemplateColumns = '';
  const id = S.game, sport = S.sport; let j; try { const r = await fetch(`/api/props/${sport}/${id}`); if (!r.ok) throw 0; j = await r.json(); } catch { return; }
  if (id !== S.game || sport !== S.sport) return; S.g = j; loadForm(sport, id); if (S.legs.length && S.legs[0].game !== id) S.legs = [];
  if (!row(S.who, S.stat)) { const best = order().map((s) => j.rows.filter((r) => r.stat === s && !TEAM_STAT.has(s)).sort((a, b) => b.mu - a.mu)[0]).find(Boolean) || j.rows[0]; S.who = best?.who; S.stat = best?.stat; S.line = null; }
  if (S.line == null) S.line = halfLine(row(S.who, S.stat)?.line);
  drawSheet(); drawDetail(); drawDock(); writeHash();
}
// Each player's real last games (lib/form.js). It arrives after the prices, and the page fills in when it does.
async function loadForm(sport, id) {
  const k = `${sport}|${id}`; if (S.form.has(k)) return; S.form.set(k, null);
  try { const r = await fetch(`/api/form/${sport}/${id}`); if (!r.ok) throw 0; S.form.set(k, await r.json()); } catch { S.form.delete(k); return; }
  if (S.g && S.game === id && sport === S.sport && !drag) { drawSheet(); drawDetail(); }
}
async function loadFormOf(L) {
  const sport = S.sport, need = L.filter((o) => !S.stand.has(`${sport}|${o.game}|${o.who}`)).slice(0, 48); if (!need.length) return;
  for (const o of need) S.stand.set(`${sport}|${o.game}|${o.who}`, null);
  try { const r = await fetch(`/api/form/${sport}?p=${encodeURIComponent(need.map((o) => `${o.game}:${o.who}`).join(','))}`); if (!r.ok) throw 0; const j = await r.json(); for (const [g, x] of Object.entries(j.games)) for (const [w, f] of Object.entries(x.players)) S.stand.set(`${sport}|${g}|${w}`, f); } catch { for (const o of need) S.stand.delete(`${sport}|${o.game}|${o.who}`); return; }
  if (S.game === 'all' && sport === S.sport) drawStandouts();
}
const formOf = (w, game = S.game) => S.form.get(`${S.sport}|${game}`)?.players?.[w] || S.stand.get(`${S.sport}|${game}|${w}`) || null;
const initials = (n) => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join('');
const face = (f, name, cls = '') => `<span class="face ${cls}" aria-hidden="true">${f?.head ? `<img src="${esc(f.head)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${esc(initials(name))}</i></span>`;
// The last ten results against a line: ten marks, oldest first, and how many cleared it.
function hits(f, stat, line, side) {
  const v = f?.v?.[stat]; if (!v) return '<span class="hx none"></span>'; const r = window.TB.rate(v, line, side, 10); if (!r.n) return '<span class="hx none"></span>';
  return `<span class="hx" title="${side === 'over' ? 'Over' : 'Under'} ${line} in ${r.hit} of his last ${r.n} games">${window.TB.strip(v, line, side, 10)}<small><b>${r.hit} of ${r.n}</b> ${side}</small></span>`;
}
const slipOf = (g, w, name, stat, side, line, book, odds, p, names) => ({ sport: S.sport, gid: g.id, mkt: 'prop', who: w, stat, name, side, line, odds, book, bookName: names[book], label: `${name} ${side} ${line} ${lab(stat)[0].toLowerCase()}`, matchup: `${g.away.name} @ ${g.home.name}`, start: g.start, p });
const halfLine = (x) => x ?? 0.5;
const order = () => Object.keys(LABEL[S.sport]).filter((s) => S.g.rows.some((r) => r.stat === s));

function drawGames() {
  document.querySelectorAll('#sports button').forEach((b) => { const on = b.dataset.s === S.sport; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  const G = S.slate.games; $('#games').hidden = !G.length;
  $('#games').innerHTML = `<button class="gchip" data-g="all" aria-current="${S.game === 'all'}"><b>All games</b><span>Prices that stand out</span></button>` + G.map((g) => `<button class="gchip" data-g="${esc(g.id)}" aria-current="${g.id === S.game}"><b>${esc(g.away.abbr)} at ${esc(g.home.abbr)}</b><span>${esc(when(g.start))} \u00b7 ${g.props}</span></button>`).join('');
}

// ---- adds up -----------------------------------------------------------------------------------------------------
function drawAdds() {
  const A = S.g.addsUp, sc = S.slate.study?.addsUp?.scoring, unit = lab('game_points')[1], rows = [{ w: 'away', n: S.g.away.abbr, ...A.teams[0] }, { w: 'home', n: S.g.home.abbr, ...A.teams[1] }, { w: 'all', n: 'Game total', ...A.total }].filter((r) => r.implied != null || r.market != null);
  if (!rows.length) return '';
  const T = A.total, gap = T.implied != null && T.market != null ? T.implied - T.market : null, track = (r) => { const v = [r.implied, r.market, r.model].filter((x) => x != null), c = (Math.min(...v) + Math.max(...v)) / 2, half = Math.max((Math.max(...v) - Math.min(...v)) / 2 + (r.usual || 0) * 1.6, (r.usual || 1) * 3), x = (t) => 6 + 88 * (t - c + half) / (2 * half);
    const pts = [['p', r.implied], ['m', r.market], ['y', r.model]].filter((p) => p[1] != null).sort((a, b) => a[1] - b[1]); const pos = pts.map(([k, t]) => [k, t, x(t), x(t)]), GAP = innerWidth < 860 ? 14 : 7; for (let it = 0; it < 6; it++) for (let i = 1; i < pos.length; i++) { const d = GAP - (pos[i][3] - pos[i - 1][3]); if (d > 0) { pos[i][3] += d / 2; pos[i - 1][3] -= d / 2; } }
    return `<div class="track">${r.implied != null ? `<div class="band" style="left:${x(r.implied - r.usual)}%;width:${x(r.implied + r.usual) - x(r.implied - r.usual)}%"></div>` : ''}${pos.map(([k, t, a, l]) => `<i class="${k}" style="left:${a}%"></i><span class="${k}" style="left:${l}%">${t.toFixed(1)}</span>`).join('')}</div>`; };
  const anyP = rows.some((r) => r.implied != null), anyY = rows.some((r) => r.model != null);
  const lead = gap == null ? (anyP ? '' : !sc ? 'Books price too few college scorers to add the players up to a team total, so there is nothing to check the game market against.' : `Too few scorer prices in this game to add the players up; it takes the top ${P.TOP[SPORTS[S.sport]]} on each team.`) : `<b>The players add up to ${T.implied.toFixed(1)} ${unit}; the game total says ${T.market.toFixed(1)}.</b> ${Math.abs(gap) < 0.05 ? 'They agree.' : Math.abs(gap) <= T.usual ? `A gap of ${Math.abs(gap).toFixed(1)} is normal: on settled games it is usually within ${T.usual.toFixed(1)}.` : `That gap of ${Math.abs(gap).toFixed(1)} is ${(Math.abs(gap) / T.usual).toFixed(1)} times the usual ${T.usual.toFixed(1)}, so one of the two is out of step.`}`;
  const H = A.pHome, mine = T.model != null ? `<b>My model predicted ${T.model.toFixed(1)} ${unit}</b>${H != null ? ` and ${esc(H >= 0.5 ? S.g.home.abbr : S.g.away.abbr)} to win ${pct(Math.max(H, 1 - H), 0)} of the time` : ''}.` : H != null ? `<b>My model predicted ${esc(H >= 0.5 ? S.g.home.abbr : S.g.away.abbr)} to win ${pct(Math.max(H, 1 - H), 0)} of the time.</b> It does not predict a total in this sport.` : esc(A.why || 'My model has no prediction for this game yet.');
  const pass = A.passing.map((p) => `${esc(who(p.who).name)}: books expect <b>${p.line.toFixed(0)}</b> passing yards, his top four receivers imply <b>${p.implied.toFixed(0)}</b>`).join('<br>');
  return `<section class="card adds"><h2>Do the players add up to the game?</h2><p class="lead">${lead ? `${lead}<br>` : ''}${mine}</p>${rows.map((r) => `<div class="arow"><button data-w="${r.w}" data-stat="${r.w === 'all' ? 'game_points' : 'team_points'}">${esc(r.n)}</button>${track(r)}</div>`).join('')}<div class="key">${anyP ? `<span><i class="p"></i>Players added up, with the usual gap shaded</span>` : ''}<span><i class="m"></i>The game market</span>${anyY ? '<span><i class="y"></i>My model predicted</span>' : ''}</div>${pass ? `<p class="passing">${pass}</p>` : ''}</section>`;
}

// ---- the sheet ---------------------------------------------------------------------------------------------------
// Small counts (one goal, one touchdown) read best as the chance of at least one; everything else at the books' line.
const isChance = (rows) => rows.filter((r) => r.line === 0.5).length > rows.length / 2;
const WORTH = 'What $100 at this price returns on average if the other books are right. A good price is not a proven edge.';
function section(stat, rows) {
  const c = curveOf(stat), chance = isChance(rows), key = `${stat}`, full = S.open.has(key) || S.q, list = rows.sort((a, b) => (b.books.length > 2) - (a.books.length > 2) || b.mu - a.mu), show = full ? list : list.slice(0, S.filter === stat ? 40 : 8);
  const lean = S.slate.study.stats[stat].lean, [O, U] = chance ? ['At least one', 'None'] : ['Over', 'Under'];
  const body = show.map((r) => { const p = who(r.who), L = chance ? 0.5 : r.line, s = P.split(c, r.mu, L), over = s.over / (s.over + s.under), o = Math.round(100 * over), best = bestOf(r, L) || bestOf(r), f = formOf(r.who), bk = best && (S.g.names[best.book] || best.book);
    const bp = best ? `<button type="button" class="pxb bp${evCls(best.ev)}" ${window.TB.attr(slipOf(S.g, r.who, p.name, stat, best.side, best.line, best.book, best.odds, best.p, S.g.names))} title="${esc(bk)}: ${best.side} ${best.line} at ${am(best.odds)}. ${WORTH}"><b><em>${chance && best.line === 0.5 ? (best.side === 'over' ? 'At least 1' : 'None') : `${best.side === 'over' ? 'Over' : 'Under'} ${best.line}`}</em></b><b>${am(best.odds)}</b><small>${window.TB.badge(best.book, bk)}<span>${esc(bk)}</span></small></button>` : '<span class="bp none">\u2013</span>';
    return `<div class="prw"><button class="pr" data-w="${esc(r.who)}" data-stat="${esc(stat)}" aria-current="${r.who === S.who && r.stat === S.stat}">${face(f, p.name)}<span class="who"><b>${esc(p.name)}</b><span>${esc([teamAbbr(p), f?.pos].filter(Boolean).join(' \u00b7 '))}${p.status ? ` <span class="q">${esc(p.status)}</span>` : ''}</span></span>${hits(f, stat, best ? best.line : L, best ? best.side : 'over')}<span class="ch" role="img" aria-label="${O} ${chance ? '' : L + ': '}${o}%. ${U}: ${100 - o}%."><b class="${o >= 50 ? 'fav' : ''}">${o}%</b><i class="chb ${o >= 50 ? 'fo' : 'fu'}"><i class="o" style="width:${(100 * over).toFixed(1)}%"></i><i class="u"></i></i><b class="${o < 50 ? 'fav' : ''}">${100 - o}%</b></span><span class="r">${chance ? '1+' : r.line}<small${r.books.length < 3 ? ' class="few"' : ''}>${r.books.length} book${r.books.length > 1 ? 's' : ''}</small></span></button>${bp}</div>`; }).join('');
  return `<section class="card sec"><div class="sh"><h2>${esc(lab(stat)[0])}</h2><span class="hxh">Last 10</span><div class="ax"><span>${O}</span><em>chance of hitting</em><span>${U}</span></div><span class="c">Line</span><span class="c bpc" title="${WORTH}">Best price</span>${lean?.holds ? `<p class="lean"><b>Leans ${lean.side}.</b> Over hits ${Math.abs(100 * lean.gap).toFixed(1)} points ${lean.gap < 0 ? 'less' : 'more'} often than priced across ${n0(lean.n)} settled props.</p>` : ''}</div>${body}${list.length > show.length ? `<button class="more" data-more="${esc(key)}">Show all ${list.length}</button>` : ''}</section>`;
}
function drawSheet() {
  const keep = $('#sheet input')?.matches(':focus'), stats = order().filter((s) => !TEAM_STAT.has(s)); if (S.filter !== 'all' && !stats.includes(S.filter)) S.filter = 'all';
  const q = S.q.toLowerCase(), scroll = $('.tools .chips')?.scrollLeft || 0;
  $('#sheet').innerHTML = `<div class="tools"><input id="q" type="search" placeholder="Find a player" aria-label="Find a player" value="${esc(S.q)}"><div class="chips" role="group" aria-label="Stat"><button data-f="all" aria-pressed="${S.filter === 'all'}">Every stat</button>${stats.map((s) => `<button data-f="${esc(s)}" aria-pressed="${S.filter === s}">${esc(lab(s)[0])}</button>`).join('')}</div></div><div id="secs"></div>${drawAdds()}`;
  $('.tools .chips').scrollLeft = scroll; drawSecs(); if (keep) { const i = $('#q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  function drawSecs() { const h = stats.filter((s) => S.filter === 'all' || S.filter === s).map((s) => { const R = S.g.rows.filter((r) => r.stat === s && (!q || who(r.who).name.toLowerCase().includes(q))); return R.length ? section(s, R) : ''; }).join(''); const st = S.slate.study; $('#secs').innerHTML = h && h + (h && st ? `<p class="how"><b>How the chance is worked out.</b> Each book\u2019s margin is taken out of its price, the books are averaged into one expected amount, and the chance of clearing the line is read off the spread of results in ${n0(st.games)} settled ${SPORTS[S.sport]} games. <button type="button" data-rec>See it checked against what happened</button></p>` : '') || `<div class="card"><p class="empty">No props match \u201c${esc(S.q)}\u201d in this game.</p></div>`; }
}

// ---- one player --------------------------------------------------------------------------------------------------
const W = 416, H = 210, BASE = 150;
let plot = null;
function drawDetail() {
  const el = $('#detail'), r = row(S.who, S.stat); if (!r) { el.innerHTML = '<p class="empty">Choose a player to see the full curve.</p>'; return; }
  const p = who(r.who), c = curveOf(r.stat), K = S.slate.study.stats[r.stat], [name, unit] = lab(r.stat), mine = S.g.rows.filter((x) => x.who === r.who).sort((a, b) => order().indexOf(a.stat) - order().indexOf(b.stat)), scroll = el.scrollTop;
  const lo = P.quantile(c, r.mu, 0.1), hi = P.quantile(c, r.mu, 0.9), one = 1 - P.cdf(c, r.mu, 0), sub = TEAM_STAT.has(r.stat) ? when(S.g.start, true) : `${esc(p.home === 1 ? S.g.home.name : p.home === 0 ? S.g.away.name : '')}${p.status ? ` \u00b7 <span style="color:var(--warn)">${esc(p.status)}</span>` : ''}`;
  const used = r.books.filter((b) => !b[7]), ls = used.map((b) => b[1]).sort((a, b) => a - b), books = [...r.books].sort((a, b) => a[7] - b[7] || a[4] - b[4]);
  const ev = (v) => (v == null ? '\u2013' : `<span class="${v >= 0.02 ? 'up' : 'dn'}">${sgn(100 * v)}%</span>`);
  const px = (b, i) => (b[i] == null ? `<td>${am(b[i])}</td>` : `<td><button type="button" class="pc" ${window.TB.attr(slipOf(S.g, r.who, p.name, r.stat, i === 2 ? 'over' : 'under', b[1], b[0], b[i], b[7] || b[1] % 1 === 0 ? null : (() => { const s = P.split(c, r.mu, b[1]); return i === 2 ? s.over : s.under; })(), S.g.names))}><span data-px="pp|${esc(S.game)}|${esc(r.who)}|${esc(r.stat)}|${esc(b[0])}|${i}" data-v="${b[1]}|${b[i]}">${am(b[i])}</span></button></td>`), fresh = plot?.key !== `${r.who}|${r.stat}`;
  const mdl = TEAM_STAT.has(r.stat) ? (r.who === 'all' ? S.g.addsUp.total.model : S.g.addsUp.teams[r.who === 'home' ? 1 : 0].model) : null;
  el.innerHTML = `<div class="dh">${TEAM_STAT.has(r.stat) ? '' : face(formOf(r.who), p.name, 'big')}<div><h2>${esc(p.name)}</h2><p>${sub}</p></div><button class="ibtn close" data-close aria-label="Close player detail"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3L3 13"/></svg></button></div>
  ${mine.length > 1 ? `<div class="chips" role="group" aria-label="Stat">${mine.map((x) => `<button data-w="${esc(x.who)}" data-stat="${esc(x.stat)}" aria-pressed="${x.stat === r.stat}">${esc(lab(x.stat)[0])}</button>`).join('')}</div>` : ''}
  <div class="hb" id="hb"></div>
  <div class="facts"><div><b>${r.mu < 3 ? r.mu.toFixed(2) : r.mu.toFixed(1)}</b><span>${esc(unit)} expected, ${r.n} book${r.n > 1 ? 's' : ''} averaged</span></div><div><b>${r.line === 0.5 && r.mu < 1.6 ? pct(one, 0) : `${lo}\u2013${hi}`}</b><span>${r.line === 0.5 && r.mu < 1.6 ? 'chance of at least one' : '8 games in 10 land here'}</span></div><div><b>${ls[0] === ls.at(-1) ? ls[0] : `${ls[0]}\u2013${ls.at(-1)}`}</b><span>${ls[0] === ls.at(-1) ? 'every book\u2019s line' : 'lines across the books'}</span></div></div>
  <div class="plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Range of results for ${esc(p.name)}, ${esc(name)}"></svg><input id="cut" type="range" aria-label="Line to read"></div><div class="sides" id="read"></div>
  ${mdl != null ? `<p class="note"><b>My model predicted ${mdl.toFixed(1)} ${esc(unit)}.</b> The market expects ${r.mu.toFixed(1)}.</p>` : ''}
  ${K.lean?.holds ? `<p class="note l"><b>${esc(name)} have leaned ${K.lean.side} this season.</b> On ${n0(K.lean.n)} settled props the over came in ${Math.abs(100 * K.lean.gap).toFixed(1)} points ${K.lean.gap < 0 ? 'less' : 'more'} often than the prices said, in both halves of the season. The ${K.lean.side} at the best price returned ${sgn(100 * K.lean.paid)}% (likely between ${sgn(100 * K.lean.paidCi[0])}% and ${sgn(100 * K.lean.paidCi[1])}%). ${K.lean.also ? ` The same lean held separately in ${K.lean.also.league}: ${sgn(100 * K.lean.also.paid)}% on ${n0(K.lean.also.n)} props.` : ''} The chances above do not include it.</p>` : ''}
  ${K.borrowed ? `<p class="note">College has too few settled ${esc(name.toLowerCase())} props to fit its own curve, so this one uses the shape fitted on NFL games.</p>` : ''}
  ${r.sides === 1 ? '<p class="note">No book posts both sides here, so the usual margin on this stat was taken out of the over price. Treat it as rougher than the rest.</p>' : ''}
  <table class="bt"><thead><tr><th>Book</th><th>Line</th><th>Over</th><th>Under</th><th>Book<br>expects</th><th>Over vs<br>others</th><th>Under vs<br>others</th></tr></thead><tbody>${mdl != null ? (() => { const mb = r.who === 'all' ? S.g.addsUp.mine : null; return `<tr class="minerow" title="My model as a book: its own number${mb ? ' and its price there with no margin' : '. It has no spread of results for one team\u2019s points, so it posts no price there'}. Nobody can bet it, so it is left out of every average."><td>My model</td><td>${mb ? mb.over.line : Math.round(mdl * 2) / 2}</td><td>${mb ? am(mb.over.odds) : '\u2013'}</td><td>${mb ? am(mb.under.odds) : '\u2013'}</td><td>${mdl.toFixed(1)}</td><td colspan="2" class="nb">not a book</td></tr>`; })() : ''}${books.map((b) => `<tr data-line="${b[1]}" class="${b[7] ? 'off' : ''}"><td title="${esc(S.g.names[b[0]] || b[0])}">${esc(S.g.names[b[0]] || b[0])}</td><td>${b[1]}</td>${px(b, 2)}${px(b, 3)}<td>${b[4] < 3 ? b[4].toFixed(2) : b[4].toFixed(1)}</td><td>${ev(b[7] ? null : b[5])}</td><td>${ev(b[7] ? null : b[6])}</td></tr>`).join('')}</tbody></table>
  <p class="note">\u201cVs others\u201d is the average return if the other books are right. ${r.books.some((b) => b[7]) ? 'Faded rows sit far from the rest and are left out of the average.' : ''}</p>`;
  const max = Math.max(P.quantile(c, r.mu, 0.985), ls.at(-1) + 1, r.line + 1, 3); plot = { r, c, max, unit, name, name0: p.name, key: `${r.who}|${r.stat}` };
  const inp = $('#cut'); inp.min = 0.5; inp.max = max - (max % 1 ? 0 : 0.5); inp.step = 0.5; S.line = Math.max(0.5, Math.min(S.line ?? r.line, +inp.max)); inp.value = S.line; el.scrollTop = scroll;
  drawPlot(); if (fresh) window.UI?.draw($('.plot svg'));
}
function drawPlot() {
  const { r, c, max } = plot, svg = $('.plot svg'), L = S.line, bars = max <= 32, n = max, x = (v) => 6 + (W - 12) * (v + 0.5) / (n + 1), z = P.cdf(c, r.mu, 0);
  const pm = Array.from({ length: n + 1 }, (_, k) => P.cdf(c, r.mu, k) - P.cdf(c, r.mu, k - 1)); let top, shape = '';
  if (bars) { top = Math.max(...pm); const w = Math.max(2, (W - 12) / (n + 1) - 2); shape = pm.map((v, k) => `<rect class="${k > L ? 'hot' : 'area'}" x="${(x(k) - w / 2).toFixed(1)}" y="${(BASE - 118 * v / top).toFixed(1)}" width="${w.toFixed(1)}" height="${(118 * v / top).toFixed(1)}" rx="2"/>`).join(''); }
  else { const step = Math.max(1, Math.round(n / 90)), sm = []; for (let k = 1; k <= n; k += step) { const a = Math.max(0, k - step), b = Math.min(n, k + step); sm.push([k, (P.cdf(c, r.mu, b) - P.cdf(c, r.mu, a)) / (b - a)]); }
    top = Math.max(...sm.map((s) => s[1])); const y = (v) => BASE - 112 * v / top, path = (S2) => S2.map(([k, v], i) => `${i ? 'L' : 'M'}${x(k).toFixed(1)} ${y(v).toFixed(1)}`).join(''), at = (k) => { const i = sm.findIndex((s) => s[0] >= k); if (i <= 0) return sm[0][1]; const [a, b] = [sm[i - 1], sm[i]]; return a[1] + (b[1] - a[1]) * (k - a[0]) / (b[0] - a[0]); };
    const cut = Math.max(1, Math.min(n, L)), left = [...sm.filter((s) => s[0] < cut), [cut, at(cut) ?? 0]], right = [[cut, at(cut) ?? 0], ...sm.filter((s) => s[0] > cut)], fill = (S2, cls) => `<path class="${cls}" d="${path(S2)}L${x(S2.at(-1)[0]).toFixed(1)} ${BASE}L${x(S2[0][0]).toFixed(1)} ${BASE}Z"/>`;
    shape = `${fill(left, 'area')}${fill(right, 'hot')}<path class="line" d="${path(sm)}"/>${z > 0.02 ? `<rect class="area" x="2" y="${BASE - 112 * Math.min(1, z * 4)}" width="6" height="${112 * Math.min(1, z * 4)}" rx="2"/><text x="12" y="${Math.max(26, BASE - 112 * Math.min(1, z * 4) + 9)}">${pct(z, 0)} finish on zero</text>` : ''}`; }
  const stack = {}, dots = r.books.map((b) => { if (b[1] > n + 0.5) return ''; const k = b[1], i = (stack[k] = (stack[k] || 0) + 1) - 1; if (i > 7) return ''; return `<circle class="bk${b[7] ? ' far' : ''}" cx="${x(k).toFixed(1)}" cy="${BASE + 24 + i * 4.6}" r="2"><title>${esc(S.g.names[b[0]] || b[0])} ${k}</title></circle>`; }).join('');
  const every = [1, 2, 5, 10, 20, 25, 50, 100].find((s) => n / s <= 7) || 200, ticks = []; for (let k = 0; k <= n; k += every) ticks.push(`<text x="${x(k).toFixed(1)}" y="${BASE + 14}" text-anchor="middle">${k}</text>`);
  svg.innerHTML = `${shape}<line class="axis" x1="0" x2="${W}" y1="${BASE}" y2="${BASE}"/>${ticks.join('')}${dots}<line class="cut" x1="${x(L).toFixed(1)}" x2="${x(L).toFixed(1)}" y1="16" y2="${BASE}"/><circle class="grab" cx="${x(L).toFixed(1)}" cy="16" r="5"/><text x="${W}" y="${H - 2}" text-anchor="end">each dot is a book\u2019s line</text>`;
  drawHits(); drawRead();
}
// His last games as bars, green where he cleared the line being read. Drag up or down to try another line.
function drawHits() {
  const { r } = plot, el = $('#hb'), f = formOf(r.who), all = f?.v?.[r.stat]; if (!all?.some((x) => x != null)) { el.innerHTML = ''; el.hidden = true; return; } el.hidden = false;
  const R = [5, 10, 20].map((n) => [n, window.TB.rate(all, S.line, 'over', n)]), n = Math.min(S.span, all.length), G = f.games.slice(0, n).map((g, i) => ({ ...g, v: all[i] })).reverse(), top = Math.max(S.line * 1.25, ...G.map((g) => g.v ?? 0), 1), at = (v) => 100 * v / top;
  plot.top = top;
  el.innerHTML = `<div class="hbt" role="group" aria-label="How many games">${R.map(([k, x]) => `<button type="button" data-span="${k}" aria-pressed="${S.span === k}"><b class="${2 * x.hit >= x.n ? 'up' : 'dn'}">${x.n ? `${Math.round(100 * x.hit / x.n)}%` : '\u2013'}</b><span>last ${x.n < k ? x.n : k}</span></button>`).join('')}</div><div class="hbc n${S.span}">${G.map((g) => `<div class="hbg" title="${esc(`${new Date(g.d).toLocaleDateString([], { month: 'short', day: 'numeric' })} ${g.at ? 'at' : 'vs'} ${g.opp}, ${g.res} ${g.score}`)}"><i class="${g.v == null ? 'na' : g.v > S.line ? 'w' : g.v < S.line ? 'l' : 'p'}" style="height:${g.v == null ? 0 : Math.max(2, at(g.v)).toFixed(1)}%"><em>${g.v ?? '\u2013'}</em></i><small>${esc(g.opp)}</small></div>`).join('')}<div class="hbl"><u style="bottom:${at(S.line).toFixed(1)}%"><b>${S.line}</b></u></div></div>`;
}
function drawRead() {
  const { r, c } = plot, s = P.split(c, r.mu, S.line), half = s.push > 0, fl = (v) => Math.max(0, Math.round(1000 * v));
  const side = (k, p) => { const on = S.legs.some((l) => l.who === r.who && l.stat === r.stat && l.side === k && l.line === S.line), b = bestOf(r, S.line, k);
    return `<div class="side ${k}"><h3>${k === 'over' ? 'Over' : 'Under'} ${S.line}</h3><div class="big">${pct(p)}<small>${half ? '' : `fair ${am(fairOdds(p))}`}</small></div><p class="bst">${b ? `<button type="button" class="pxb sadd" ${window.TB.attr(slipOf(S.g, r.who, plot.name0, r.stat, k, S.line, b.book, b.odds, b.p, S.g.names))}>${window.TB.badge(b.book, S.g.names[b.book])}<b>${am(b.odds)}</b></button><span class="w${evCls(b.ev)}" title="${WORTH}">${sgn(100 * b.ev)}% at ${esc(S.g.names[b.book] || b.book)}</span>` : 'No book posts this line'}</p><button data-add="${k}" ${on ? 'disabled' : ''}>${on ? 'In the combination' : 'Combine with others'}</button></div>`; };
  $('#read').innerHTML = `<div class="split" role="img" aria-label="Over ${S.line}: ${pct(s.over)}. Under: ${pct(s.under)}.${half ? ` Lands exactly on ${S.line}: ${pct(s.push)}.` : ''}"><i class="o" style="flex-grow:${fl(s.over)}"></i>${half ? `<i class="p" style="flex-grow:${fl(s.push)}"></i>` : ''}<i class="u" style="flex-grow:${fl(s.under)}"></i></div>${half ? `<p class="push">Lands exactly on ${S.line} ${pct(s.push)} of the time, and the bet is returned.</p>` : ''}` + side('over', s.over) + side('under', s.under); $('#cut').value = S.line; $('#cut').setAttribute('aria-valuetext', `${S.line}: over ${pct(s.over)}, under ${pct(s.under)}`);
  document.querySelectorAll('.bt tbody tr').forEach((t) => t.classList.toggle('at', +t.dataset.line === S.line));
}

// ---- several results together ------------------------------------------------------------------------------------
function joint() {
  const L = S.legs, ps = L.map((l) => { const s = P.split(curveOf(l.stat), row(l.who, l.stat).mu, l.line), t = s.over + s.under; return (l.side === 'over' ? s.over : s.under) / t; });
  const key = (l) => { const p = who(l.who); return p.role ? `${l.stat}@${p.role}` : l.stat; }; let linked = 0, asked = 0; const notes = [];
  const R = L.map((a, i) => L.map((b, j) => { if (i === j) return 1; const same = a.who === b.who, rel = P.relation(who(a.who).home, who(b.who).home, same), e = S.slate.links[P.pairKey(rel, key(a), key(b))], v = e ? e[0] : 0; const r = v * (a.side === b.side ? 1 : -1); if (i < j) { asked++; if (e) linked++; notes.push(r); } return r; }));
  return { ps, both: P.together(ps, R), apart: ps.reduce((x, p) => x * p, 1), linked, asked, notes };
}
function drawDock() {
  const el = $('#dock'); S.legs = S.legs.filter((l) => S.g && row(l.who, l.stat)); const room = () => document.documentElement.style.setProperty('--dock', el.hidden ? '0px' : `${el.offsetHeight + 12}px`); if (!S.legs.length) { el.hidden = true; room(); return; } el.hidden = false; requestAnimationFrame(room);
  const J = S.legs.length > 1 ? joint() : null, legs = S.legs.map((l, i) => `<span class="leg">${esc(who(l.who).name)} ${l.side} ${l.line} ${esc(lab(l.stat)[0].toLowerCase())}<button data-drop="${i}" aria-label="Remove ${esc(who(l.who).name)}">\u2715</button></span>`).join('');
  const lift = J ? J.both / J.apart - 1 : 0;
  el.innerHTML = `<div><div class="legs">${legs}</div><p class="why">${!J ? 'Add another result from this game to price them together.' : `${J.linked === 0 ? 'Settled games show no real link between these, so they are treated as separate.' : `${Math.abs(lift) < 0.01 ? 'The links between these cancel out.' : `On settled games these ${lift > 0 ? 'tend to happen together' : 'work against each other'}, so the real chance is ${Math.abs(100 * lift).toFixed(0)}% ${lift > 0 ? 'higher' : 'lower'} than multiplying.`}${J.linked < J.asked ? ` ${J.linked} of the ${J.asked} pairs ${J.linked > 1 ? 'have' : 'has'} a clear link; the rest are treated as separate.` : ''}`}`} <button class="clear" data-clear>Clear</button></p></div>${J ? `<div class="out"><div><b>${pct(J.apart)}</b><span>multiplied, ${am(fairOdds(J.apart))}</span></div><div class="t"><b>${pct(J.both)}</b><span>together, fair ${am(fairOdds(J.both))}</span></div></div>` : ''}`;
}

// ---- all games ---------------------------------------------------------------------------------------------------
function drawStandouts() {
  loadFormOf(S.slate.standouts); const j = S.slate, gm = Object.fromEntries(j.games.map((g) => [g.id, g])), paid = (j.study?.gaps || []).filter((g) => g.paid != null && g.band !== '0-2');
  $('#sheet').innerHTML = `<section class="card sec"><div class="adds"><h2>Prices that stand out from the other books</h2><p class="lead">Each compares one book\u2019s price with the average of the others. A stand-out is not a proven edge: ${paid.length ? `on settled ${SPORTS[S.sport]} games, ${paid.map((g, i) => `gaps ${g.band === '10+' ? 'over 10%' : `of ${g.band.replace('-', ' to ')}%`} ${i ? '' : 'returned '}${sgn(100 * g.paid)}% (${sgn(100 * g.ci[0])} to ${sgn(100 * g.ci[1])})`).join(', ')}. The widest gaps are often one book that has not caught up with news, or a price that is about to go.` : 'the settled record below shows how often such gaps paid.'}</p></div>${j.standouts.map((o) => { const g = gm[o.game]; const f = formOf(o.who, o.game); return `<div class="prw sow"><button class="so" data-go="${esc(o.game)}" data-w="${esc(o.who)}" data-stat="${esc(o.stat)}" data-line="${o.line}">${face(f, o.name)}<span class="n"><b>${esc(o.name)}</b> ${o.side} ${o.line} ${esc(lab(o.stat)[0].toLowerCase())}<span>${esc(g ? `${g.away.abbr} at ${g.home.abbr}` : '')} \u00b7 ${o.n} books averaged</span></span>${hits(f, o.stat, o.line, o.side)}<span class="hit" role="img" aria-label="${pct(o.p, 0)} chance it hits"><b>${pct(o.p, 0)}</b><i class="chb one"><i class="o" style="width:${(100 * o.p).toFixed(1)}%"></i><i class="u"></i></i><span>chance it hits</span></span><span class="g">${sgn(100 * o.ev)}%<span>fair ${am(fairOdds(o.p))}</span></span></button>${g ? `<button type="button" class="pxb bp" ${window.TB.attr(slipOf(g, o.who, o.name, o.stat, o.side, o.line, o.book, o.odds, o.p, j.names))}><b>${am(o.odds)}</b><small>${window.TB.badge(o.book, j.names[o.book])}<span>${esc(j.names[o.book] || o.book)}</span></small></button>` : ''}</div>`; }).join('') || '<p class="empty">Every price sits close to the others right now.</p>'}</section>`;
}

// ---- the record --------------------------------------------------------------------------------------------------
function drawRecord() {
  const K = S.slate.study, el = $('#record'); if (!K) { el.innerHTML = ''; return; }
  const c = K.calibration || [], x = (p) => 30 + 200 * p, y = (p) => 210 - 200 * p, J = K.jointTest || {}, leans = Object.entries(K.stats).filter(([, s]) => s.lean?.holds);
  const cal = `<svg viewBox="0 0 250 236" role="img" aria-label="What the chances said against what happened"><path d="M${x(0)} ${y(0)}L${x(1)} ${y(1)}" stroke="var(--line)" stroke-width="2"/><path d="M${x(0)} ${y(0)}V${y(1)}M${x(0)} ${y(0)}H${x(1)}" stroke="var(--line)"/>${[0, 0.5, 1].map((v) => `<text x="${x(v)}" y="226" text-anchor="middle">${100 * v}%</text><text x="24" y="${y(v) + 3}" text-anchor="end">${100 * v}</text>`).join('')}${c.map((b) => `<circle cx="${x(b.said)}" cy="${y(b.happened)}" r="${Math.max(3, Math.min(8, Math.sqrt(b.n) / 12))}" fill="var(--best)"><title>Said ${pct(b.said)}, happened ${pct(b.happened)}, ${n0(b.n)} props</title></circle>`).join('')}</svg>`;
  const gapRow = (g) => `<tr><td>${g.band === '10+' ? 'Over 10%' : `${g.band.replace('-', ' to ')}%`}<small>${n0(g.n)} prices</small></td><td>${g.paid == null ? 'too few' : `${sgn(100 * g.paid)}%<small>${sgn(100 * g.ci[0])} to ${sgn(100 * g.ci[1])}</small>`}</td></tr>`;
  const clear = (K.gaps || []).filter((g) => g.ci && g.ci[0] > 0).length, REL = { same: 'Same player', mate: 'Teammates', opp: 'Opponents', game: 'Player and the game' };
  el.innerHTML = `<h2>What settled games say about these numbers</h2><p>${n0(K.games)} ${SPORTS[S.sport]} games, ${day(K.from)} to ${day(K.to)}, with every book\u2019s closing price. The tests use the later 40% of games, priced by curves fitted on the earlier 60%.</p>
  <div class="rgrid">${c.length ? `<div class="card cal"><h3>When it says 30%, does it happen 30% of the time?</h3><p>Dots on the line mean yes.</p>${cal}</div>` : ''}
  ${(K.gaps || []).some((g) => g.paid != null) ? `<div class="card"><h3>Did gaps between books pay?</h3><p>${clear ? 'One size of gap did, on its own not enough to call it a rule.' : 'Not in a way that clears the noise.'} Average return at closing prices, with the likely range.</p><table class="mini"><thead><tr><th>Gap to the other books</th><th>Returned</th></tr></thead><tbody>${K.gaps.map(gapRow).join('')}</tbody></table></div>` : ''}
  ${J.all ? `<div class="card"><h3>Do linked prices beat multiplying?</h3><p>How much closer the joint chance came to what happened (log loss saved, in thousandths; zero is no help).</p><table class="mini"><thead><tr><th>Results from</th><th>Improvement</th></tr></thead><tbody>${['same', 'mate', 'opp', 'game'].filter((k) => J[k]).map((k) => `<tr><td>${REL[k]}<small>${n0(J[k].n)} pairs</small></td><td>${(-1000 * J[k].gain).toFixed(1)}<small>${(-1000 * J[k].ci[1]).toFixed(1)} to ${(-1000 * J[k].ci[0]).toFixed(1)}</small></td></tr>`).join('')}</tbody></table></div>` : ''}
  ${leans.length ? `<div class="card"><h3>Stats that lean one way</h3><p>Out of ${Object.values(K.stats).filter((s) => s.lean).length} checked, these missed by a wide margin in both halves of the season.${leans.some(([, v]) => v.lean.also) ? '' : ' One season is not proof it lasts.'}</p><table class="mini"><thead><tr><th>Stat</th><th>Best price returned</th></tr></thead><tbody>${leans.map(([s, v]) => `<tr><td>${esc(lab(s)[0])}, ${v.lean.side}<small>${n0(v.lean.n)} props${v.lean.also ? `, and it held in ${v.lean.also.league} too` : ''}</small></td><td>${sgn(100 * v.lean.paid)}%<small>${sgn(100 * v.lean.paidCi[0])} to ${sgn(100 * v.lean.paidCi[1])}</small></td></tr>`).join('')}</tbody></table></div>` : ''}
  ${K.addsUp?.scoring ? `<div class="card"><h3>Do players add up to their team?</h3><p>Scorer prices alone explain ${pct(K.addsUp.scoring.r2, 0)} of the differences between closing team totals, usually within ${K.addsUp.scoring.sd.toFixed(1)} ${lab('team_points')[1]}. They add no information the closing total lacks, so this is a cross-check, not a forecast.</p></div>` : ''}
  ${K.vsBooks?.tested ? `<div class="card"><h3>Is the average better than any one book?</h3><p>Against ${K.vsBooks.tested} books, the average of the others was clearly closer to the results than ${K.vsBooks.better}, clearly worse than ${K.vsBooks.worse}, and level with the rest.</p></div>` : ''}</div>`;
}

// ---- events ------------------------------------------------------------------------------------------------------
function pick(w, stat, line, open = true) { S.who = w; S.stat = stat; S.line = line ?? halfLine(row(w, stat)?.line); document.querySelectorAll('.pr').forEach((b) => b.setAttribute('aria-current', b.dataset.w === w && b.dataset.stat === stat)); drawDetail(); $('#detail').scrollTop = 0; if (open && matchMedia('(max-width:860px)').matches) { $('#detail').classList.add('open'); document.body.classList.add('sheet-open'); $('#detail [data-close]').focus(); } writeHash(); }
function shut() { $('#detail').classList.remove('open'); document.body.classList.remove('sheet-open'); document.querySelector('.pr[aria-current=true]')?.focus({ preventScroll: true }); }
document.addEventListener('click', (e) => {
  const b = e.target.closest('button,tr[data-line]'); if (!b) return; const d = b.dataset;
  if (d.s) { if (d.s === S.sport) return; S.sport = d.s; S.game = S.who = S.stat = S.line = S.g = null; S.legs = []; S.filter = 'all'; S.q = ''; store('props.sport', S.sport); shut(); writeHash(); $('#sheet').innerHTML = '<div class="card"><p class="empty">Reading the books\u2026</p></div>'; $('#detail').innerHTML = ''; document.querySelectorAll('#sports button').forEach((x) => x.classList.toggle('on', x === b)); loadSlate(true); }
  else if (d.g) { S.game = d.g; S.who = S.stat = S.line = null; S.legs = S.legs.filter((l) => l.game === d.g); document.querySelectorAll('.gchip').forEach((x) => x.setAttribute('aria-current', x === b)); loadGame(); }
  else if (d.go) { S.game = d.go; S.who = d.w; S.stat = d.stat; S.line = +d.line; drawGames(); loadGame().then(() => pick(d.w, d.stat, +d.line)); scrollTo({ top: 0 }); }
  else if (d.span) { S.span = +d.span; drawHits(); }
  else if (d.f) { S.filter = d.f; drawSheet(); }
  else if (d.more) { S.open.add(d.more); drawSheet(); }
  else if (d.stat && d.w) pick(d.w, d.stat);
  else if ('rec' in d) $('#record').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  else if ('close' in d) shut();
  else if (d.add) { S.legs = S.legs.filter((l) => !(l.who === S.who && l.stat === S.stat)); if (S.legs.length >= 6) S.legs.shift(); S.legs.push({ game: S.game, who: S.who, stat: S.stat, side: d.add, line: S.line }); drawRead(); drawDock(); }
  else if (d.drop) { S.legs.splice(+d.drop, 1); drawDock(); if (plot) drawRead(); }
  else if ('clear' in d) { S.legs = []; drawDock(); if (plot) drawRead(); }
  else if (d.line) { S.line = +d.line; drawPlot(); $('#detail').scrollTo?.({ top: 0, behavior: 'smooth' }); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'cut') { S.line = +e.target.value; drawPlot(); } else if (e.target.id === 'q') { S.q = e.target.value; drawSheet(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('sheet-open')) shut(); });
let drag = false, pull = false; const fromBars = (e) => { const b = $('.hbl').getBoundingClientRect(), v = (b.bottom - e.clientY) / b.height * plot.top; S.line = Math.max(0.5, Math.min(+$('#cut').max, Math.round(v - 0.5) + 0.5)); drawPlot(); };
document.addEventListener('pointerdown', (e) => { if (e.target.closest('.hbc')) { pull = true; fromBars(e); } }); document.addEventListener('pointermove', (e) => { if (pull) fromBars(e); }); for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, () => { pull = false; });
const fromPoint = (e) => { const svg = $('.plot svg'), b = svg.getBoundingClientRect(), v = ((e.clientX - b.left) / b.width * W - 6) / (W - 12) * (plot.max + 1) - 0.5; S.line = Math.max(0.5, Math.min(+$('#cut').max, Math.floor(v) + 0.5)); drawPlot(); };
document.addEventListener('pointerdown', (e) => { if (e.target.closest('.plot svg')) { drag = true; fromPoint(e); } }); document.addEventListener('pointermove', (e) => { if (drag) fromPoint(e); }); for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, () => { drag = false; });
addEventListener('hashchange', () => { const was = S.sport; readHash(); if (was !== S.sport) { S.g = null; S.legs = []; S.filter = 'all'; } S.line = null; loadSlate(true); });

if (!location.hash && SPORTS[store('props.sport')]) S.sport = store('props.sport');
readHash(); await loadSlate(true);
setInterval(() => { if (!document.hidden && !drag && !$('.tools input')?.matches(':focus')) loadSlate(false); }, 60_000);
