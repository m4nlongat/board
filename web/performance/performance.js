// Performance page: draws /api/performance/<sport>. All grading happens on the server (lib/performance.js).
const $ = (s, el = document) => el.querySelector(s), main = $('main.pf'), sport = main.dataset.sport, app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (x, d = 1) => (x == null ? '-' : `${(100 * x).toFixed(d)}%`), sg = (x, d = 1) => `${x > 0 ? '+' : x < 0 ? '-' : ''}${Math.abs(x).toFixed(d)}`, n0 = (n) => Number(n).toLocaleString('en-US');
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const TONE = { good: 'Held up', flat: 'No edge shown', bad: 'Behind the market', thin: 'Too little to say', plain: '' };
let D = null, scope = 'season';
try { localStorage.setItem('ui.sport', JSON.stringify(sport)); } catch { /* private mode */ }
for (const a of document.querySelectorAll('#sports a')) if (a.dataset.s === sport) { a.classList.add('on'); a.setAttribute('aria-current', 'page'); }

const card = (m) => `<article class="card mk t-${m.tone}"><h3>${esc(m.label)}</h3><p class="big">${esc(m.big)}</p><p class="bn">${esc(m.bigNote)}</p>
  ${TONE[m.tone] ? `<p class="chip">${TONE[m.tone]}</p>` : ''}<p class="vd">${esc(m.verdict)}</p>
  ${m.facts?.length ? `<dl>${m.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}</article>`;

// The trust dial: how much of my model's disagreement with the closing line showed up in results. 0 = none, 1 = all of it.
function dial(m) {
  const d = m.dial, x = (v) => `${(100 * clamp(v)).toFixed(1)}%`, w = Math.round(100 * clamp(d.b));
  const say = d.hi < 0 ? 'When the two disagreed, the closing line was right and my model pointed the wrong way. Side with the closing line.'
    : d.lo > 0.05 ? `Worth a small say. The best mix puts about ${w}% of the weight on my model and the rest on the closing line.`
      : d.hi < 0.1 ? 'The closing line already knew what my model knows. Where the two disagree, side with the closing line.'
        : `Not proven either way. The range runs from ${sg(d.lo, 2)} to ${sg(d.hi, 2)}, so the true figure could be zero.`;
  return `<div class="dial"><h3>${esc(m.label.replace(/^Against the /, '').replace(/^./, (c) => c.toUpperCase()))}</h3>
    <div class="track" role="img" aria-label="Trust dial at ${d.b.toFixed(2)}, range ${d.lo.toFixed(2)} to ${d.hi.toFixed(2)}"><i class="band" style="left:${x(d.lo)};width:calc(${x(d.hi)} - ${x(d.lo)})"></i><i class="pin" style="left:${x(d.b)}"></i></div>
    <div class="ends"><span>0 · the closing line knew it all</span><span>1 · my model was right</span></div>
    <p><b>${d.b.toFixed(2)}</b> of every ${m.zoneKind === 'return' ? 'step' : 'point'} my model disagreed with the closing line showed up in the result (${n0(d.n)} games, range ${sg(d.lo, 2)} to ${sg(d.hi, 2)}). ${say}</p></div>`;
}
function zone(m) {
  const ret = m.zoneKind === 'return', lo = ret ? -0.4 : 0.3, hi = ret ? 0.4 : 0.7, x = (v) => `${(100 * clamp((v - lo) / (hi - lo))).toFixed(1)}%`, f = (v) => (ret ? `${sg(100 * v)}%` : pct(v));
  return `<div class="zone"><h4>When to listen: by how far my model was from the closing line</h4>
    ${m.zone.map((z) => `<div class="zr"><span class="zl">${esc(z.label)}</span><div class="zt"><i class="need" style="left:${x(m.zoneNeed)}"></i>${z.n ? `<i class="wh" style="left:${x(z.lo)};width:calc(${x(z.hi)} - ${x(z.lo)})"></i><i class="dot ${z.lo > m.zoneNeed ? 'g' : z.hi < (ret ? 0 : 0.5) ? 'b' : ''}" style="left:${x(z.value)}"></i>` : ''}</div><span class="zv">${z.n ? `${f(z.value)} <small>${esc(z.text)}</small>` : 'none'}</span></div>`).join('')}
    <p class="note">The dot is what happened, the bar is the range luck alone allows, the line is ${ret ? 'break-even at the no-margin price' : `the ${pct(m.zoneNeed)} a standard price needs`}. A bar that crosses the line proves nothing.</p></div>`;
}
const calib = (rows, title, lab) => { const R = rows.filter((c) => c.n); return R.length ? `<section class="card sec"><h2>${title}</h2><div class="cal">${R.map((c) => `<div class="cr"><span class="zl">${esc(lab(c))}</span><div class="ct"><i class="said" style="width:${pct(c.said)}"></i><i class="hap" style="left:${pct(c.happened)}"></i></div><span class="zv">said ${pct(c.said)} · happened ${pct(c.happened)} <small>${n0(c.n)}</small></span></div>`).join('')}</div><p class="note">The bar is the chance given, the gold mark is how often it happened. The closer the two, the more honest the chance.</p></section>` : ''; };
function trend(t) {
  const R = t.rows.filter((r) => r.w + r.l); if (R.length < 2) return '';
  return `<section class="card sec"><h2>${esc(t.label)}</h2><div class="tr">${R.map((r) => { const p = r.w / (r.w + r.l); return `<div class="tc" title="${r.w}-${r.l}"><div class="tb"><i class="${p > 0.5 ? 'g' : p < 0.5 ? 'b' : ''}" style="height:${(100 * p).toFixed(0)}%"></i></div><b>${r.w}-${r.l}</b><span>${esc(r.k)}</span></div>`; }).join('')}</div><p class="note">Each column is one stretch of games; the line across is 50%.</p></section>`;
}
const recent = (R) => `<section class="card sec"><h2>The last ${R.length} games graded</h2><div class="scroll"><table class="rt"><thead><tr><th>Game</th><th>Final</th><th>My model</th><th>Closing line</th>${R[0].marks.map(([k]) => `<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>
  ${R.map((r) => `<tr><td><b>${esc(r.game)}</b><small>${esc(r.date)}</small></td><td class="num">${esc(r.score)}</td><td class="num mine">${esc(r.mine)}</td><td class="num">${esc(r.close)}</td>${r.marks.map(([, v]) => `<td><i class="mk-${v || 'n'}">${v === 'W' ? 'Right' : v === 'L' ? 'Wrong' : v === 'P' ? 'Push' : '-'}</i></td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
function props(p) {
  if (!p) return `<section class="card sec" id="props"><h2>Player props</h2><p class="vd">No settled props are on record for this sport yet.</p></section>`;
  const mx = Math.max(...p.gaps.map((g) => Math.max(Math.abs(g.promised), Math.abs(g.paid))), 0.05), w = (v) => `${(100 * Math.abs(v) / mx).toFixed(0)}%`;
  return `<section class="card sec" id="props"><h2>Player props</h2><p class="lead">${esc(p.headline)}</p><p class="note">${esc(p.from)} to ${esc(p.to)}. My fair price for each prop comes from curves fitted on the earlier 60% of games, then graded on the later 40%, against every book's closing price.</p>
    ${p.vsBooks ? `<p class="vd">Tested against ${p.vsBooks.tested} books one at a time, my fair price was clearly closer to the results than ${p.vsBooks.better} of them and clearly worse than ${p.vsBooks.worse}.</p>` : ''}
    <h4>What a gap really paid</h4><div class="gaps">${p.gaps.map((g) => `<div class="gr"><span class="zl">Looked ${esc(g.band)}% better</span><div class="gb"><i class="pr" style="width:${w(g.promised)}"></i><i class="pd ${g.paid < 0 ? 'b' : ''}" style="width:${w(g.paid)}"></i></div><span class="zv">promised ${sg(100 * g.promised)}% · paid ${sg(100 * g.paid)}% <small>${n0(g.n)}</small></span></div>`).join('')}</div>
    ${p.warning ? `<p class="vd warn">${esc(p.warning)}</p>` : ''}
    <div class="scroll"><table class="rt"><thead><tr><th>Stat</th><th>Settled</th><th>Landed inside my 80% range</th><th>Lean</th><th>Passed every check</th></tr></thead><tbody>
    ${p.stats.map((s) => `<tr><td><b>${esc(s.stat)}</b></td><td class="num">${n0(s.n)}</td><td class="num">${pct(s.inside)}</td><td class="num">${s.lean ? `${esc(s.lean.side)} by ${Math.abs(100 * s.lean.gap).toFixed(1)} pts` : '-'}</td><td>${s.lean?.holds ? '<i class="mk-W">Yes</i>' : '<i class="mk-n">No</i>'}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">A lean is how much more often one side came in than a fair price allows. It only counts when it is three standard errors wide, points the same way in both halves of the season, and paid at the best price.</p></section>
    ${calib(p.calibration, 'Props: when my fair price says a chance, does it happen that often?', (c) => `${Math.round(100 * c.from)}%+`)}`;
}
function posted(p) {
  if (!p) return '';
  const day = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const lead = !p.recorded ? 'Nothing is on record yet. The site notes the last number my model shows before each game starts, then grades it when the game ends.'
    : `Recording began ${day(p.since)}. ${n0(p.recorded)} ${p.recorded === 1 ? 'game' : 'games'} noted, ${n0(p.settled)} finished${p.waiting ? `, ${n0(p.waiting)} still to finish` : ''}.${p.settled && p.settled < 50 ? ' Too few to read anything into yet.' : ''}`;
  return `<section class="card sec live" id="live"><h2>Graded on what the site showed</h2><p class="lead">${esc(lead)}</p>${p.lines.length ? `<div class="scroll"><table class="rt"><tbody>${p.lines.map((l) => `<tr><td><b>${esc(l.label)}</b></td><td class="num mine">${esc(l.value)}</td><td>${esc(l.note)}</td></tr>`).join('')}</tbody></table></div>` : ''}<p class="note">The record above replays my model over past games. This one is kept as it happens: the number on the site when the game started, against the market number at that moment.</p></section>`;
}
// The secret sauce: every edge the Edges page shows, graded at the close (lib/receipts.js), with this season's history.
function edges(E) {
  if (!E) return '';
  const day = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }), m = (v) => (v == null ? '-' : `${v < 0 ? '−' : '+'}$${Math.abs(v).toFixed(2)}`);
  const band = (b) => (b.hi > 5 ? `${b.lo}% or more` : `${b.lo} to ${b.hi}%`), S = E.site, T = E.trial, H = E.history, L = H?.site?.byLeague?.[E.league], LT = H?.trial?.byLeague?.[E.league];
  const bars = (rows) => { const R = rows.filter((b) => b.picks || b.priced); if (!R.length) return ''; const mx = Math.max(...R.map((b) => Math.max(Math.abs(b.shown || 0), Math.abs(b.kept || 0))), 1), w = (v) => `${(100 * Math.min(1, Math.abs(v || 0) / mx)).toFixed(0)}%`;
    return `<div class="gaps">${R.map((b) => `<div class="gr"><span class="zl">Shown ${band(b)}</span><div class="gb"><i class="pr" style="width:${w(b.shown)}"></i><i class="pd ${b.kept < 0 ? 'b' : ''}" style="width:${w(b.kept)}"></i></div><span class="zv">shown ${m(b.shown)} · kept ${m(b.kept)} <small>${n0(b.priced ?? b.picks)}</small></span></div>`).join('')}</div>`; };
  const lead = !S.recorded ? `Recording has started. Every ${esc(E.league)} edge the Edges page shows is noted the moment it appears, with the time and the sharp price, then graded when the game starts: did the sharp price move toward it, and what was it worth against the closing number.`
    : `Since ${day(E.since)}: ${n0(S.recorded)} ${esc(E.league)} ${S.recorded === 1 ? 'edge' : 'edges'} noted, ${n0(S.graded)} graded at the start${S.waiting ? `, ${n0(S.waiting)} waiting for their game` : ''}.${S.graded && S.graded < 100 ? ' Too few to read much into yet.' : ''}`;
  const facts = S.graded ? `<dl class="kv"><div><dt>Moved toward the bet</dt><dd>${S.known ? `${n0(S.toward)} of ${n0(S.known)} · ${pct(S.towardShare)}` : '-'}</dd><small>${S.known ? `range ${pct(S.towardRange[0])} to ${pct(S.towardRange[1])}; a coin flip is 50%` : ''}</small></div>
    <div><dt>Worth at the closing price</dt><dd>${m(S.kept)} per $100</dd><small>${S.keptRange ? `range ${m(S.keptRange[0])} to ${m(S.keptRange[1])}, ${n0(S.priced)} at the same number; shown ${m(S.shown)}` : `${n0(S.priced)} at the same number`}</small></div>
    <div><dt>Results so far</dt><dd>${S.won + S.lost ? `${S.won}-${S.lost}${S.push ? `-${S.push}` : ''}` : '-'}</dd><small>${S.ret != null ? `${S.ret > 0 ? '+' : ''}${S.ret.toFixed(1)}% at the price shown; results swing far more than the close` : 'none finished yet'}</small></div></dl>${bars(E.bands)}` : '';
  const verdict = { waiting: `It needs 200 priced edges in each lane before it can decide${S.priced || T.priced ? ` (now ${n0(S.priced)} and ${n0(T.priced)})` : ''}.`, level: 'No clear winner yet: the ranges overlap.', 'trial-ahead': 'The median is ahead and its range clears zero. It replaces Pinnacle alone in the Edges math next.', 'site-ahead': 'Pinnacle alone is ahead, so it stays.' }[E.verdict];
  const trial = `<div class="trial"><h3><span class="tag">On trial</span>The median of six sharp books instead of Pinnacle alone</h3>
    <p>It won on this season's history${LT && L ? ` (${esc(E.league)}: ${m(LT.kept)} kept per $100 against ${m(L.kept)})` : ''}, but that history has no times, so it runs here beside the live math and is graded by the same yardstick. ${T.graded ? `So far: ${m(T.kept)} kept per $100 on ${n0(T.priced)} priced, against ${m(S.kept)} on ${n0(S.priced)}.` : ''} ${verdict}</p></div>`;
  const hist = H && L ? `<div class="hist"><h3>This season's history, later half</h3><p>${esc(E.league)} ${esc(L.from)} to ${esc(L.to)}: ${n0(L.picks)} prices that beat Pinnacle's opener kept ${m(L.kept)} per $100 at Pinnacle's close (range ${m(L.keptRange[0])} to ${m(L.keptRange[1])}); the close moved toward ${n0(L.toward)} of ${n0(L.known)}. Every sport together, by the size of the edge shown:</p>${bars(H.site.bands.filter((b) => b.lo >= 1))}
    <p class="note">SportsGameOdds keeps each book's first and last price, not when the first one was posted. A book that opened late can look like an edge it never offered, so these figures run high. The live record above carries the times. Edges under 1% kept ${m(H.site.bands[0]?.kept)} here, so the Edges page no longer shows them.</p></div>` : '';
  return `<section class="card sec sauce" id="close"><h2><i class="dm"></i>Secret sauce: every edge graded at the close</h2><p class="lead">${lead}</p>${facts}${trial}${hist}</section>`;
}
function draw() {
  if (!D) return;
  if (D.status !== 'OK') { app.innerHTML = `<section class="card sec"><p class="lead">${esc(D.why)}</p></section>${edges(D.edges)}${posted(D.posted)}${props(D.props)}`; return; }
  const V = D.views[scope] || D.views.season, dials = V.markets.filter((m) => m.dial), win = V.markets.find((m) => m.calib);
  app.innerHTML = `<div class="bar"><div class="seg" role="tablist" aria-label="Games covered"><button role="tab" data-v="season" class="${scope === 'season' ? 'on' : ''}" aria-selected="${scope === 'season'}">This season</button>${D.views.all ? `<button role="tab" data-v="all" class="${scope === 'all' ? 'on' : ''}" aria-selected="${scope === 'all'}">Every tested season, ${D.seasons[0]} to ${D.seasons[1]}</button>` : ''}</div><span class="meta">${n0(V.games)} finished games · ${esc(V.from)} to ${esc(V.to)}</span><a class="jump" href="#props">Player props</a></div>
    <section class="card sec verdict"><h2>The short answer</h2><p class="lead">${esc(V.headline)}</p></section>
    <div class="grid">${V.markets.map(card).join('')}</div>
    ${edges(D.edges)}
    ${dials.length ? `<section class="card sec dialsec"><h2>How much to trust my model</h2><p class="lead">One number for how much to believe my model when it disagrees with the closing line.</p><div class="dials">${dials.map((m) => `<div>${dial(m)}${zone(m)}</div>`).join('')}</div></section>` : ''}
    ${win ? calib(win.calib, 'When my model gives its favourite a chance, does it win that often?', (c) => c.label) : ''}
    ${trend(V.trend)}${recent(V.recent)}${posted(D.posted)}${props(D.props)}
    <section class="card sec"><details><summary>How this was graded</summary><ul>${D.how.map((h) => `<li>${esc(h)}</li>`).join('')}<li>Ranges are 90% ranges: what luck alone could do to a record this size.</li><li>None of this promises a profit. A record is what happened, not what will.</li></ul></details></section>`;
}
app.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b && b.dataset.v !== scope) { scope = b.dataset.v; draw(); } });
async function load(again = 0) {
  try { const r = await fetch(`/api/performance/${sport}`); if (!r.ok) throw new Error(r.status); D = await r.json(); draw(); if ((D.status === 'LOADING' || /still loading/.test(JSON.stringify(D.views || ''))) && again < 20) setTimeout(() => load(again + 1), 15000); }
  catch { app.innerHTML = '<section class="card sec"><p class="lead">The record could not be loaded. Reload to try again.</p></section>'; }
}
load();
