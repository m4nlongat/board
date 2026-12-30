// Quick pick: a picture of a slip, or a typed line, becomes bets found on the boards, each with a grade for its price.
// The picture is read on this device (the reader is fetched once, on first use); only the text it finds goes to the
// server, which matches it against the games and players on the boards now. Nothing is tracked until you say so.
import { grade, ticketChance } from './grade.js';

const TB = window.TB, { esc, am } = TB, $ = (s, r = document) => r.querySelector(s);
const X = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const CAM = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1-1.6A1.5 1.5 0 0 1 10 3.7h4a1.5 1.5 0 0 1 1.3.7l1 1.6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.500z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12.3" r="3.4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const S = { picks: [], res: null, stake: 25, book: '', parlay: false, podds: null, busy: false, msg: '', worker: null, pic: [1, 1], from: null };
try { const n = Number(JSON.parse(localStorage.getItem('tb.stake'))); if (n > 0) S.stake = n; } catch {}
let el = null, scrim = null;

export const gcls = (g) => (!g ? 'g0' : g.letter[0] === 'A' ? 'ga' : g.letter === 'D' || g.letter === 'F' ? 'gd' : 'gb');
export const evTxt = (g) => `${g.ev > 0 ? '+' : g.ev < 0 ? '\u2212' : ''}${Math.abs(g.ev).toFixed(1)}%`;
const valid = (o) => Number.isFinite(o) && Math.abs(o) >= 100 && Math.abs(o) <= 50000;
const when = (t) => { const d = new Date(t); return Number.isNaN(+d) ? '' : `${d.toLocaleDateString([], { weekday: 'short' })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`; };
const price = (o, label) => `<span class="ad-o${valid(o) ? '' : ' need'}"><button type="button" data-ad="sign" aria-label="Plus or minus">${o != null && o > 0 ? '+' : '\u2212'}</button><input inputmode="numeric" maxlength="5" autocomplete="off" value="${valid(o) ? Math.abs(o) : ''}" placeholder="110" aria-label="${esc(label)}"></span>`;
const gradeOfPick = (b) => (b.live ? null : grade(b.p, b.odds));
const chip = (g) => `<span class="ad-g ${gcls(g)}"><b>${g ? g.letter : '\u2013'}</b><small>${g ? evTxt(g) : 'no grade'}</small></span>`;
const asLeg = (b) => S.parlay && canParlay() && !b.oddsRead;
const legChip = (b) => (b.p > 0 && !b.live ? `<span class="ad-g g0 pc"><b>${Math.round(b.p * 100)}%</b><small>chance</small></span>` : chip(null));

function build() {
  scrim = document.createElement('div'); scrim.className = 'ad-scrim'; scrim.hidden = true;
  el = document.createElement('section'); el.className = 'ad'; el.hidden = true; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'adT');
  el.innerHTML = `<header><div><h2 id="adT">Quick pick</h2><p>Add a picture of a slip, or type a bet. Each pick is found on the boards and graded.</p></div><button type="button" class="ad-x" data-ad="close" aria-label="Close">${X}</button></header>
<div class="ad-body">
<label class="ad-drop" id="adDrop"><input type="file" id="adFile" accept="image/*" multiple>${CAM}<span><b>Add a picture</b><small>A screenshot or a photo of the slip. It is read on this device and never uploaded.</small><em>Add another picture</em></span></label>
<div class="ad-type"><textarea id="adText" rows="2" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Type a bet" placeholder="Or type it: Ravens +10.5 -110, Burrow over 280.5 passing yards -115"></textarea><button type="button" data-ad="read">Grade</button></div>
<div class="ad-prog" id="adProg" hidden><i><u></u></i><span></span></div>
<div id="adOut" aria-live="polite"></div>
</div>
<footer id="adFoot" hidden></footer>`;
  document.body.append(scrim, el);
  scrim.addEventListener('click', close);
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-ad]'); if (!t) return; const a = t.dataset.ad, li = t.closest('[data-i]'), b = li && S.picks[+li.dataset.i];
    if (a === 'close') return close();
    if (a === 'read') return read(false, 0);
    if (a === 'track') return track();
    if (a === 'rm' && b) { S.picks.splice(+li.dataset.i, 1); S.touched = true; return draw(); }
    if (a === 'sign') { const box = t.parentNode, inp = $('input', box), n = Number(inp.value), neg = t.textContent !== '+'; t.textContent = neg ? '+' : '\u2212'; setOdds(box, b, n ? (neg ? n : -n) : null); }
    if (a === 'text') { el.classList.add('edit'); $('#adText').focus(); }
  });
  el.addEventListener('input', (e) => {
    const t = e.target, box = t.closest('.ad-o');
    if (box) { t.value = t.value.replace(/\D/g, ''); const li = t.closest('[data-i]'), n = Number(t.value), neg = $('button', box).textContent !== '+'; return setOdds(box, li && S.picks[+li.dataset.i], n ? (neg ? -n : n) : null); }
    if (t.id === 'adStake') { S.stake = Number(t.value); return ready(); }
  });
  el.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'adFile') { const f = [...t.files]; t.value = ''; return pictures(f); }
    if (t.id === 'adBook') S.book = t.value;
    if (t.id === 'adPar') { S.parlay = t.checked; draw(); }
  });
  $('#adText', el).addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); read(false, 0); } });
  el.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])].filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); pictures(f); } });
  for (const k of ['dragenter', 'dragover']) el.addEventListener(k, (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); $('#adDrop').classList.add('over'); } });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) $('#adDrop').classList.remove('over'); });
  el.addEventListener('drop', (e) => { e.preventDefault(); $('#adDrop').classList.remove('over'); pictures([...(e.dataTransfer?.files || [])]); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.hidden) close(); });
}
// A typed price changes that pick's grade in place, so the field keeps its cursor.
function setOdds(box, b, o) {
  const ok = valid(o); box.classList.toggle('need', !ok); S.touched = true;
  if (b) { b.odds = ok ? o : null; b.oddsRead = true; const li = box.closest('[data-i]'), g = gradeOfPick(b); li.className = `ad-p ${gcls(g)}${b.sure ? '' : ' unsure'}`; $('.ad-g', li).outerHTML = chip(g); }
  else S.podds = ok ? o : null;
  if (!b || S.parlay) parlayLine();
  ready();
}
const legsOf = () => S.picks.map((b) => ({ p: b.live ? null : b.p, matchup: b.matchup, gid: b.gid }));
const canParlay = () => S.picks.length > 1 && new Set(S.picks.map((b) => b.sport)).size === 1;
function parlayLine() { const p = $('#adParG'); if (!p) return; const g = grade(ticketChance(legsOf()), S.podds); p.innerHTML = g ? `<b class="${gcls(g)}">${g.letter}</b> ${evTxt(g)} for the ticket` : esc(S.res?.parlay?.why || (new Set(S.picks.map((b) => b.matchup)).size !== S.picks.length ? 'Two legs share a game, so the ticket has no grade.' : 'Type the ticket\u2019s price to grade it.')); }
function ready() {
  const btn = $('.ad-track', el); if (!btn) return; const par = S.parlay && canParlay();
  const ok = !S.busy && S.stake >= 0.01 && (par ? valid(S.podds) : S.picks.every((b) => valid(b.odds)));
  btn.disabled = !ok; const m = $('.ad-msg', el); if (m && !S.msg) m.textContent = ok || S.busy ? '' : !(S.stake >= 0.01) ? 'Enter a stake.' : par ? 'Type the price of the parlay.' : 'Type the price you took on each pick.';
}
function foot() {
  const f = $('#adFoot'), n = S.picks.length; f.hidden = !n; if (!n) return;
  const par = S.parlay && canParlay(), books = S.res?.books || [], known = books.some(([k]) => k === S.book);
  f.innerHTML = `<div class="ad-row"><label><span>${par || n === 1 ? 'Stake' : 'Stake on each'}</span><span class="ad-in">$<input id="adStake" inputmode="decimal" autocomplete="off" value="${S.stake || ''}" aria-label="Stake"></span></label><label><span>Book</span><select id="adBook"><option value="">Not set</option>${books.map(([k, nm]) => `<option value="${esc(k)}"${k === S.book ? ' selected' : ''}>${esc(nm)}</option>`).join('')}${S.book && !known ? `<option selected value="${esc(S.book)}">${esc(S.book)}</option>` : ''}</select></label></div>
${canParlay() ? `<div class="ad-par"><label><input type="checkbox" id="adPar"${par ? ' checked' : ''}><span>One parlay${par ? ' at' : ''}</span></label>${par ? `${price(S.podds, 'Price of the parlay')}<small id="adParG"></small>` : ''}</div>` : ''}
<button type="button" class="ad-track" data-ad="track">${S.busy ? 'Saving\u2026' : par ? `Track the ${n}-leg parlay` : `Track ${n} ${n === 1 ? 'bet' : 'bets'}`}</button><p class="ad-msg" role="status">${esc(S.msg)}</p>`;
  parlayLine(); ready();
}
function pick(b, i) {
  const leg = asLeg(b), g = leg ? null : gradeOfPick(b), meta = [b.fair != null && !b.live ? `Fair ${am(b.fair)}` : '', b.best ? `best now ${am(b.best.odds)} ${esc(b.best.bookName || b.best.book)}` : ''].filter(Boolean).join(' \u00b7 ');
  if (leg) return `<li class="ad-p g0 leg${b.sure ? '' : ' unsure'}" data-i="${i}">${legChip(b)}<span class="ad-w"><b>${esc(b.label)}</b><small>${esc(b.matchup)}${when(b.start) ? ` \u00b7 ${esc(when(b.start))}` : ''}</small>${meta ? `<small class="ad-m">${meta}</small>` : ''}${b.note ? `<small class="ad-n">${esc(b.note)}</small>` : ''}</span><button type="button" class="ad-rm" data-ad="rm" aria-label="Remove ${esc(b.label)}">${X}</button></li>`;
  return `<li class="ad-p ${gcls(g)}${b.sure ? '' : ' unsure'}" data-i="${i}">${chip(g)}<span class="ad-w"><b>${esc(b.label)}</b><small>${esc(b.matchup)}${when(b.start) ? ` \u00b7 ${esc(when(b.start))}` : ''}</small>${meta ? `<small class="ad-m">${meta}</small>` : ''}${b.note ? `<small class="ad-n">${esc(b.note)}</small>` : !b.oddsRead && b.odds != null ? '<small class="ad-n">No price on the slip: this is the best one now. Change it to yours.</small>' : ''}</span>${price(b.odds, `Price you took on ${b.label}`)}<button type="button" class="ad-rm" data-ad="rm" aria-label="Remove ${esc(b.label)}">${X}</button></li>`;
}
function draw() {
  const r = S.res, out = $('#adOut'); if (!r) { el.classList.remove('has'); out.innerHTML = ''; return foot(); }
  const un = r.unread || [], n = S.picks.length; el.classList.toggle('has', n > 0);
  out.innerHTML = `${n ? `<h3>${n} ${n === 1 ? 'pick' : 'picks'} on the boards<small>${S.parlay && canParlay() ? 'One ticket, graded on its legs\u2019 fair chances' : 'Graded against the fair price right now'}</small></h3><ul class="ad-list">${S.picks.map(pick).join('')}</ul>` : r.bets.length ? '' : `<div class="ad-none"><b>No bet found in that</b><p>Nothing in the text matches a team or a player in a game on the boards now. ${S.from === 'pic' ? 'The text the reader saw is in the box above: fix what it got wrong, then grade it again.' : 'Try the team or the player, the number and the price: Ravens +10.5 -110.'}</p></div>`}
${un.length ? `<h3 class="ad-un">Not matched</h3><ul class="ad-miss">${un.map((u) => `<li><b>${esc(u.text)}</b><small>${esc(u.why)}</small></li>`).join('')}</ul>` : ''}${r.warming && (un.length || !n) ? '<p class="ad-warm">Player prices are still loading. This reads again on its own in a moment.</p>' : ''}${n ? '<button type="button" class="ad-fix" data-ad="text">Something wrong? Edit the text and grade again</button>' : ''}
${n ? '<p class="ad-key"><b class="ga">A</b> beats the fair price <b class="gb">B</b> close to it <b class="gb">C</b> the usual book margin <b class="gd">D F</b> worse</p>' : ''}`;
  foot();
}
function prog(frac, text) { const p = $('#adProg'); p.hidden = text == null; if (text == null) return; $('span', p).textContent = text; $('u', p).style.width = `${Math.round(100 * (frac ?? 0))}%`; p.classList.toggle('wait', frac == null); }
const say = (text) => { S.res = null; S.picks = []; draw(); $('#adOut').innerHTML = `<div class="ad-none"><p>${esc(text)}</p></div>`; };

// ---------- reading a picture, on this device ----------
const script = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('The reader did not load.')); document.head.append(s); });
const STEP = { 'loading tesseract core': [0, 0.35], 'initializing tesseract': [0.35, 0.4], 'loading language traineddata': [0.4, 0.9], 'initializing api': [0.9, 1] };
function heard(m) {
  if (m.status === 'recognizing text') return prog((S.pic[0] - 1 + m.progress) / S.pic[1], `Reading ${S.pic[1] > 1 ? `picture ${S.pic[0]} of ${S.pic[1]}` : 'the picture'}\u2026 ${Math.round(100 * m.progress)}%`);
  const s = STEP[m.status]; if (s && !S.worker) prog(s[0] + (s[1] - s[0]) * (m.progress || 0), 'Getting the reader, the first time only\u2026');
}
async function reader() {
  if (S.worker) return S.worker;
  if (!window.Tesseract) await script('/ui/ocr/tesseract.min.js');
  const w = await window.Tesseract.createWorker('eng', 1, { workerPath: '/ui/ocr/worker.min.js', corePath: '/ui/ocr', langPath: '/ui/ocr', workerBlobURL: false, logger: heard });
  await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });   // one block, read across: a slip keeps its price on the line of its pick
  return (S.worker = w);
}
const bitmap = (file) => (window.createImageBitmap ? createImageBitmap(file) : new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(file); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = no; i.src = u; }));
// Grey, large enough to read, and dark text on light: most slips are screenshots of a dark app.
export async function prep(file) {
  const b = await bitmap(file), long = Math.max(b.width, b.height), k = b.width < 1100 ? Math.min(3, 1100 / b.width) : long > 2800 ? 2800 / long : 1;
  const c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height);
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data; let sum = 0, n = 0;
  for (let i = 0; i < d.length; i += 4 * 41) { sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n++; }
  const dark = sum / n < 120;
  for (let i = 0; i < d.length; i += 4) { const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = dark ? 255 - v : v; }
  x.putImageData(im, 0, 0); return c;
}
async function pictures(files) {
  const list = files.filter((f) => f.type.startsWith('image/')).slice(0, 6); if (S.busy) return; if (!list.length) return say('That is not a picture. Add a screenshot or a photo of the slip.');
  S.busy = true; S.msg = ''; S.res = null; S.picks = []; draw(); let text = '';
  try {
    prog(0, 'Getting the reader\u2026'); const w = await reader();
    for (const [i, f] of list.entries()) { S.pic = [i + 1, list.length]; prog(i / list.length, `Reading ${list.length > 1 ? `picture ${i + 1} of ${list.length}` : 'the picture'}\u2026`); const { data } = await w.recognize(await prep(f)); text += `${data.text.trim()}\n`; }
  } catch { S.busy = false; prog(); return say('That picture could not be read on this device. Type the bet instead.'); }
  S.busy = false; prog(); $('#adText').value = text.trim(); S.from = 'pic';
  if (!text.trim()) return say('No text was found in that picture. Try a sharper one, or type the bet.');
  return read(true);
}

// ---------- finding the bets, then tracking them ----------
async function read(pic, tries) {
  const text = $('#adText').value.trim(); if (S.busy) return; if (!text) return say('Add a picture or type a bet first.');
  if (!pic) S.from = 'text'; S.busy = true; S.msg = ''; S.touched = false; el.classList.remove('edit'); prog(null, 'Finding the bets on the boards\u2026');
  try {
    const r = await fetch('/api/slip/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }), j = await r.json(); if (!r.ok) throw new Error(j.error || '');
    S.res = j; S.picks = j.bets.slice(); S.parlay = !!j.parlay; S.podds = j.parlay?.odds ?? null; if (j.stake) S.stake = j.stake; if (j.book) S.book = j.book;
  } catch (e) { S.busy = false; prog(); return say(e.message || 'That did not go through. Check the connection, then try again.'); }
  S.busy = false; prog(); draw();
  if (S.res.warming && S.res.unread?.length && (tries || 0) < 3) { const seen = S.res; setTimeout(() => { if (S.res === seen && !el.hidden && !S.busy && !S.touched) read(pic, (tries || 0) + 1); }, 6000); }
}
const post = (sport, body) => fetch(`/${sport}/api/bets`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'That did not save.'); });
const leg = (b) => ({ gid: b.gid, mkt: b.mkt, side: b.side, line: b.line, odds: b.odds, book: S.book, label: b.label, matchup: b.matchup, start: b.start, ...(b.p != null && !b.live ? { p: b.p } : {}), ...(b.mkt === 'prop' ? { who: b.who, stat: b.stat, name: b.name } : {}) });
async function track() {
  if (S.busy || !S.picks.length) return; const par = S.parlay && canParlay(), n = S.picks.length; S.busy = true; S.msg = ''; foot(); let done = 0;
  try {
    if (par) { await post(S.picks[0].sport, { stake: S.stake, odds: S.podds, fixed: true, book: S.book, legs: S.picks.map(leg) }); done = n; }
    else for (const b of S.picks.slice()) { await post(b.sport, { stake: S.stake, book: S.book, legs: [leg(b)] }); S.picks.splice(S.picks.indexOf(b), 1); done++; }
  } catch (e) { S.busy = false; S.msg = `${done ? `${done} saved. ` : ''}${e.message}`; if (done) dispatchEvent(new Event('tb:tracked')); return draw(); }
  S.busy = false; S.res = null; S.picks = []; $('#adText').value = ''; dispatchEvent(new Event('tb:tracked')); close();
}

let opener = null;
export function openAdd(files) {
  if (!el) build(); opener = document.activeElement; S.msg = ''; scrim.hidden = el.hidden = false; document.documentElement.classList.add('ad-open'); draw(); el.focus({ preventScroll: true });
  if (files?.length) pictures([...files]);
}
function close() {
  if (!el || el.hidden) return; scrim.hidden = el.hidden = true; document.documentElement.classList.remove('ad-open'); opener?.focus?.({ preventScroll: true });
  const w = S.worker; S.worker = null; w?.terminate?.();   // the reader holds tens of megabytes: let it go with the sheet
}
