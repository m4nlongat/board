// The news page. One stream (/api/wire/stream) carries every new line; nothing here is made up or reordered by taste:
// newest first, by the time the source posted it.
const $ = (q) => document.querySelector(q);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const SPORTS = [['all', 'All'], ['nfl', 'NFL'], ['ncaaf', 'NCAAF'], ['nhl', 'NHL'], ['mlb', 'MLB']], KINDS = [['all', 'Everything'], ['injury', 'Injuries'], ['news', 'Headlines'], ['move', 'Moves']];
const st = { items: [], sport: 'all', kind: 'all', soon: false, fresh: new Set(), sources: [] };
try { const s = JSON.parse(localStorage.getItem('tb:news') || '{}'); if (SPORTS.some(([k]) => k === s.sport)) st.sport = s.sport; if (KINDS.some(([k]) => k === s.kind)) st.kind = s.kind; st.soon = !!s.soon; } catch { /* first visit */ }
const save = () => { try { localStorage.setItem('tb:news', JSON.stringify({ sport: st.sport, kind: st.kind, soon: st.soon })); } catch { /* private mode */ } };

const order = (x) => (x.day || (x.seenAt && x.seenAt - x.at > 6 * 3600e3) ? x.seenAt || x.at : x.at);
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const dayName = (ms) => (sameDay(ms, Date.now()) ? 'Today' : sameDay(ms, Date.now() - 864e5) ? 'Yesterday' : new Date(ms).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }));
const span = (ms) => (ms < 90e3 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 90 * 60e3 ? `${Math.round(ms / 60e3)} min` : `${Math.round(ms / 3600e3)} h`);
const TONE = { Out: 'bad', 'Injured Reserve': 'bad', Doubtful: 'bad', Suspension: 'bad', Questionable: 'warn', 'Day-To-Day': 'warn', Active: 'good' };
const tone = (s) => TONE[s] || (/out|reserve|suspen/i.test(s) ? 'bad' : /question|day/i.test(s) ? 'warn' : /active|probable/i.test(s) ? 'good' : 'warn');

// How long the line took to get here, said only when it was measured and believable.
function reached(x) {
  if (!x.seenAt) return 'posted before this server began watching';
  if (x.day) return `seen here ${clock(x.seenAt)}`;
  const lag = x.seenAt - x.at;
  return lag >= 0 && lag < 6 * 3600e3 ? `here ${span(lag)} after the source posted it` : `seen here ${clock(x.seenAt)}`;
}
function gameTag(g) { if (!g) return ''; return `<span class="gm${g.live ? ' on' : ''}"><i></i>${g.live ? 'Playing now' : `Plays ${sameDay(Date.parse(g.start), Date.now()) ? '' : new Date(g.start).toLocaleDateString([], { weekday: 'short' }) + ' '}${clock(Date.parse(g.start))}`} ${esc(g.opp)}</span>`; }
function pill(x) {
  if (x.kind === 'news') return '<span class="pill">Headline</span>';
  if (x.kind === 'move') return `<span class="pill">${esc(x.title)}</span>`;
  if (x.change === 'cleared') return `<span class="pill good">${x.from ? esc(x.from) + ' → ' : ''}Active</span>`;
  if (x.change === 'status') return `<span class="pill ${tone(x.status)}"><s>${esc(x.from)}</s> → ${esc(x.status)}</span>`;
  if (x.status === 'Active') return '<span class="pill ghost">Player note</span>';
  return `<span class="pill ${tone(x.status)}">${esc(x.status)}</span>${x.change === 'note' ? '<span class="pill ghost">New note</span>' : ''}`;
}
function row(x) {
  const who = x.kind === 'news' ? (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title)) : esc(x.player || x.title);
  const meta = x.kind === 'news' ? esc((x.teams?.length ? x.teams : [x.team]).filter(Boolean).slice(0, 2).join(' · ')) : esc([x.pos, x.team].filter(Boolean).join(' · '));
  const extra = x.kind === 'injury' ? [x.part, x.back && x.status !== 'Active' ? `expected back ${new Date(x.back + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' })}` : ''].filter(Boolean).join(' · ') : '';
  return `<li class="it ${x.kind}${st.fresh.has(x.id) ? ' in' : ''}${x.game ? ' tied' : ''}" data-id="${esc(x.id)}">
    <div class="t"><b>${x.day ? '' : clock(x.at)}</b><span>${esc(x.sport.toUpperCase())}</span></div>
    <div class="b"><div class="h">${pill(x)}<strong>${who}</strong>${meta ? `<span class="m">${meta}</span>` : ''}${gameTag(x.game)}</div>
    ${x.text ? `<p>${esc(x.text)}</p>` : ''}<div class="f">${esc(x.src)}${extra ? ' · ' + esc(extra) : ''} · ${esc(reached(x))}</div></div></li>`;
}
function paint() {
  const bySport = st.items.filter((x) => (st.kind === 'all' || x.kind === st.kind) && (!st.soon || x.game)), list = bySport.filter((x) => st.sport === 'all' || x.sport === st.sport);
  $('#sports').innerHTML = SPORTS.map(([k, l]) => `<a href="#" data-s="${k}"${k === st.sport ? ' class="on" aria-current="true"' : ''}>${l}<span>${k === 'all' ? bySport.length : bySport.filter((x) => x.sport === k).length}</span></a>`).join('');
  $('#kinds').innerHTML = KINDS.map(([k, l]) => `<a href="#" data-k="${k}"${k === st.kind ? ' class="on" aria-current="true"' : ''}>${l}</a>`).join('');
  $('#today').setAttribute('aria-pressed', String(st.soon));
  let day = '', out = '';
  for (const x of list) { const d = dayName(order(x)); if (d !== day) { day = d; out += `<li class="day">${esc(d)}</li>`; } out += row(x); }
  $('#feed').innerHTML = out || `<li class="empty">${st.items.length ? 'Nothing on the wire matches these filters.' : 'Nothing on the wire yet. The reports are being read.'}</li>`;
  $('#src').innerHTML = st.sources.map((s) => `<div class="s${s.checkedAt ? (s.down.length ? ' part' : ' ok') : ''}"><i></i><b>${esc(s.name)}</b><span>${s.checkedAt ? `read ${new Date(s.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` : 'not read yet'} · every ${s.every} s${s.down.length ? ` · ${esc(s.down.map((d) => d.toUpperCase()).join(', '))} not answering` : ''}</span></div>`).join('');
}
function take(d) {
  const known = new Set(st.items.map((x) => x.id)); st.fresh = new Set();
  if (d.full) st.items = d.items; else for (const x of d.items) if (!known.has(x.id)) { st.items.push(x); st.fresh.add(x.id); }
  st.items.sort((a, b) => order(b) - order(a)); if (d.sources) st.sources = d.sources;
  paint();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-s],[data-k],#today'); if (!a) return; e.preventDefault();
  if (a.dataset.s) st.sport = a.dataset.s; else if (a.dataset.k) st.kind = a.dataset.k; else st.soon = !st.soon;
  st.fresh = new Set(); save(); paint();
});
const es = new EventSource('/api/wire/stream');
es.addEventListener('wire', (e) => { try { take(JSON.parse(e.data)); document.documentElement.classList.remove('nw-off'); } catch { /* skip a bad frame */ } });
es.onerror = () => document.documentElement.classList.add('nw-off');
