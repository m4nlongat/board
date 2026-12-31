/* The live line under the top bar: every game that is on, in any sport, on one stream (/api/live/stream), one slim
   pill each. Nothing here runs on a clock of its own. A pill changes only when the server sends a changed row, and a score
   lights up only when the score really changed. */
(() => {
  const root = document.documentElement, bar = document.getElementById('tbn');
  if (!root.classList.contains('ui') || !bar || !window.EventSource) return;
  const SPORT = { nfl: 'NFL', ncaaf: 'NCAAF', nhl: 'NHL', mlb: 'MLB' }, ORDER = { in: 0, pre: 1, post: 2 }, EVENT_MS = 45000;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const rows = new Map(), cards = new Map(), timers = new Map();
  const rail = document.createElement('div'); rail.id = 'lvr'; rail.hidden = true; rail.setAttribute('role', 'region'); rail.setAttribute('aria-label', 'Live games');
  bar.insertAdjacentElement('afterend', rail);
  const startAt = (r) => new Date(r.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const top = (r) => (r.state === 'in' ? `<i></i>${esc(r.clock || 'Live')}` : r.state === 'post' ? esc(r.note || 'Final') : esc(startAt(r)));
  const line = (r) => (r.state === 'pre' ? 'Starting soon' : r.state === 'post' ? '' : r.sit || '');
  const team = (r, sd) => { const t = r[sd], o = r[sd === 'home' ? 'away' : 'home'], sc = r.state === 'pre' ? '' : t.score ?? '';
    return `<div class="lv-t${r.poss === sd ? ' ball' : ''}${r.state !== 'pre' && Number(t.score) > Number(o.score) ? ' lead' : ''}" data-sd="${sd}"><b>${esc(t.abbr || t.name)}</b><em aria-hidden="true"></em><span class="lv-s">${esc(sc)}</span></div>`; };
  const label = (r) => `${SPORT[r.sport]}: ${r.away.name} ${r.state === 'pre' ? 'at' : r.away.score + ','} ${r.home.name}${r.state === 'pre' ? '' : ' ' + r.home.score}, ${r.state === 'in' ? r.clock : r.state === 'post' ? 'final' : 'starts ' + startAt(r)}`;
  function paint(r, fresh) {
    let el = cards.get(r.key); const old = el?._r;
    if (!el) { el = document.createElement('a'); el.className = 'lv'; el.href = `/live#${r.sport}/${r.id}`; cards.set(r.key, el); }
    el.className = `lv ${r.state}${r.hot ? ' hot' : ''}`; el.setAttribute('aria-label', label(r)); el.style.setProperty('--tc', r.home.color || 'var(--line)');
    // One slim pill a game: the clock, both scores, where the ball is. The last play is the pill's tooltip.
    el.title = r.last || '';
    el.innerHTML = `<span class="lv-c">${top(r)}</span>${team(r, 'away')}${team(r, 'home')}<span class="lv-x">${esc(line(r))}</span><span class="lv-g">${SPORT[r.sport] || ''}</span><div class="lv-e" aria-live="polite"></div>`;
    el._r = r;
    // A score that changed since the last paint rolls in; the card says what happened for as long as the server keeps the event.
    if (fresh && old && r.state !== 'pre') for (const sd of ['home', 'away']) if (Number(r[sd].score) !== Number(old[sd].score)) el.querySelector(`[data-sd="${sd}"] .lv-s`).classList.add('roll');
    const ev = r.ev, left = ev ? EVENT_MS - (Date.now() - ev.at) : 0;
    clearTimeout(timers.get(r.key));
    if (ev && left > 0) {
      el.classList.add('ev'); if (fresh && old) el.classList.add('flash');
      el.querySelector('.lv-e').textContent = `${ev.label} · ${ev.team} +${ev.delta}`;
      timers.set(r.key, setTimeout(() => { el.classList.remove('ev', 'flash'); el.querySelector('.lv-e').textContent = ''; }, left));
    }
  }
  function order() {
    const list = [...rows.values()].sort((a, b) => ORDER[a.state] - ORDER[b.state] || String(a.start).localeCompare(String(b.start)) || a.key.localeCompare(b.key));
    list.forEach((r, i) => { const el = cards.get(r.key); if (rail.children[i] !== el) rail.insertBefore(el, rail.children[i] || null); });
    rail.hidden = !list.length; root.classList.toggle('has-live', list.some((r) => r.state === 'in'));
  }
  function take(d) {
    rail.classList.remove('stale');
    if (d.full) { for (const k of [...rows.keys()]) if (!d.rows.some((r) => r.key === k)) drop(k); }
    for (const k of d.gone || []) drop(k);
    for (const r of d.rows) { const known = rows.has(r.key); rows.set(r.key, r); paint(r, known && !d.full); }
    order(); document.dispatchEvent(new CustomEvent('tb:live'));
  }
  function drop(k) { rows.delete(k); clearTimeout(timers.get(k)); cards.get(k)?.remove(); cards.delete(k); }
  // Other pages ask for a game's live line by sport and id (the odds page shows it in the game's row).
  window.tbLive = { get: (sport, id) => rows.get(`${sport}-${id}`) || null, text: (sport, id) => { const r = rows.get(`${sport}-${id}`); return r && r.state === 'in' ? `${r.away.score}-${r.home.score} · ${r.clock || 'Live'}` : null; } };
  const es = new EventSource('/api/live/stream');
  es.addEventListener('live', (e) => { try { take(JSON.parse(e.data)); } catch { /* a bad frame is skipped; the next one repaints */ } });
  es.onerror = () => rail.classList.add('stale');
})();
