// The wire: injury reports, headlines and roster moves, read straight from the sources and diffed on every pass, so a
// status change shows up as a line of its own ("Questionable → Out") the moment the report changes.
// Every line keeps two times: when the source posted it (`at`) and when this server first saw it (`seenAt`). Lines that
// were already on the reports when the server first looked carry no `seenAt`, because nobody measured it.
import fsp from 'node:fs/promises'; import path from 'node:path';
import { fetchJson } from './fetch.js'; import { SseHub } from './sse.js'; import { json, html, send, MIME } from './http.js';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports';
const LEAGUE = { nfl: 'football/nfl', ncaaf: 'football/college-football', nhl: 'hockey/nhl', mlb: 'baseball/mlb' };
const MLB_TEAM = (id) => (id >= 108 && id <= 121) || (id >= 133 && id <= 147) || id === 158;
const KEEP = 600, SEED_MS = 36 * 3600e3, HOUR = 3600e3;
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

// ESPN's injury report, flattened to one entry a player.
export function readInjuries(sport, js) {
  const out = [];
  for (const team of js?.injuries || []) for (const x of team.injuries || []) {
    const a = x.athlete || {}, name = a.displayName; if (!name || !x.status) continue;
    const aid = String((a.links || []).map((l) => l.href).join(' ').match(/\/id\/(\d+)/)?.[1] || '');
    out.push({ key: aid || `${team.id}:${norm(name)}`, team: team.displayName || '', player: name, pos: a.position?.abbreviation || '', status: x.status, date: Date.parse(x.date) || 0,
      text: ((c) => (c.length < 25 ? '' : c))(clip(x.longComment || x.shortComment, 420)), part: x.details?.type || '', back: x.details?.returnDate || '', url: (a.links || [])[0]?.href || '' });
  }
  return out;
}

// What changed between two readings of a sport's report. `prev` is { key: [status, date] }; null means this is the first
// reading, which only brings in what the report dated inside the last day and a half, marked as not timed.
export function diffInjuries(sport, prev, cur, t) {
  const next = {}, items = [];
  for (const c of cur) {
    next[c.key] = [c.status, c.date]; const p = prev?.[c.key]; let change = null;
    // "Active" on this report means a healthy player with a fresh note about him; moving to Active from anything else is a clearing.
    const active = c.status === 'Active';
    if (!prev) { if (t - c.date < SEED_MS && c.date <= t + HOUR) change = active ? 'note' : 'listed'; }
    else if (!p) change = active ? 'note' : 'listed';
    else if (p[0] !== c.status) change = active ? 'cleared' : 'status';
    else if (c.date > p[1]) change = 'note';
    if (change === 'note' && !c.text) change = null;
    if (!change) continue;
    items.push({ id: `inj:${sport}:${c.key}:${c.date}:${norm(c.status)}`, kind: 'injury', sport, change, team: c.team, player: c.player, pos: c.pos, status: c.status, from: prev && p && p[0] !== c.status ? p[0] : null,
      part: c.part, back: c.back, text: c.text, at: c.date || t, seenAt: prev ? t : null, url: c.url, src: 'ESPN injury report' });
  }
  return { items, next };
}

// ESPN's news list: headlines and stories only (video clips, recaps and features are left out).
export function readNews(sport, js) {
  return (js?.articles || []).filter((a) => (a.type === 'HeadlineNews' || a.type === 'Story') && a.headline && a.published).map((a) => {
    const cats = a.categories || [];
    return { id: `news:${sport}:${a.id || a.dataSourceIdentifier || norm(a.headline)}`, kind: 'news', sport, title: clip(a.headline, 200), text: clip(a.description, 320),
      team: cats.find((c) => c.type === 'team')?.description || '', teams: cats.filter((c) => c.type === 'team').map((c) => c.description).filter(Boolean).slice(0, 4),
      player: cats.find((c) => c.type === 'athlete')?.description || '', at: Date.parse(a.published) || 0, url: a.links?.web?.href || '', src: 'ESPN' };
  });
}

// MLB's official transactions, big-league clubs only. The league dates them by day, not by minute.
export function readMoves(js) {
  return (js?.transactions || []).filter((x) => x.description && MLB_TEAM(Number(x.toTeam?.id ?? x.fromTeam?.id))).map((x) => ({ id: `move:mlb:${x.id}`, kind: 'move', sport: 'mlb', title: x.typeDesc || 'Transaction', text: clip(x.description, 320),
    team: x.toTeam?.name || x.fromTeam?.name || '', player: x.person?.fullName || '', at: Date.parse(x.date) || 0, day: true, url: '', src: 'MLB transactions' }));
}

export function createWire({ store, engines = {}, ui = null, root = '', ownerPath = '', now = () => Date.now(), timer = true, fetcher = fetchJson }) {
  const hub = new SseHub();
  const doc = store.get('wire', { items: [], inj: {}, news: {}, moves: null });
  doc.items ||= []; doc.inj ||= {}; doc.news ||= {};
  const have = new Set(doc.items.map((x) => x.id));
  const order = (x) => (x.day || (x.seenAt && x.seenAt - x.at > 6 * HOUR) ? x.seenAt || x.at : x.at);

  function add(items) {
    const fresh = items.filter((x) => x && !have.has(x.id)); if (!fresh.length) return [];
    for (const x of fresh) { have.add(x.id); doc.items.push(x); }
    doc.items.sort((a, b) => order(b) - order(a));
    for (const x of doc.items.splice(KEEP)) have.delete(x.id);
    store.save('wire'); return fresh.filter((x) => have.has(x.id));
  }

  // Each source, how often it is read while someone has the page open and while nobody does (seconds).
  const JOBS = [
    ...['nfl', 'nhl', 'mlb'].map((s) => ({ id: `inj:${s}`, group: 'inj', watched: s === 'nfl' ? 45 : 30, idle: 120, run: async (t) => {
      const r = await fetcher(`${ESPN}/${LEAGUE[s]}/injuries`, { retries: 0, timeoutMs: 20000 }); if (!r.ok) throw r.error || new Error('no answer');
      const { items, next } = diffInjuries(s, doc.inj[s] || null, readInjuries(s, r.json), t); doc.inj[s] = next; store.save('wire'); return items; } })),
    ...['nfl', 'ncaaf', 'nhl', 'mlb'].map((s) => ({ id: `news:${s}`, group: 'news', watched: 40, idle: 120, run: async (t) => {
      const r = await fetcher(`${ESPN}/${LEAGUE[s]}/news?limit=50`, { retries: 0 }); if (!r.ok) throw r.error || new Error('no answer');
      const first = !doc.news[s], known = new Set(doc.news[s] || []), list = readNews(s, r.json), out = [];
      for (const a of list) { if (known.has(a.id)) continue; known.add(a.id); if (first ? t - a.at < SEED_MS : true) out.push({ ...a, seenAt: first ? null : t }); }
      doc.news[s] = [...known].slice(-400); store.save('wire'); return out; } })),
    { id: 'moves:mlb', group: 'moves', watched: 300, idle: 600, run: async (t) => {
      const d = (ms) => new Date(ms).toISOString().slice(0, 10);
      const r = await fetcher(`https://statsapi.mlb.com/api/v1/transactions?startDate=${d(t - 3 * 864e5)}&endDate=${d(t + 864e5)}`, { retries: 0 }); if (!r.ok) throw r.error || new Error('no answer');
      const first = !doc.moves, known = new Set(doc.moves || []), out = [];
      for (const m of readMoves(r.json)) { if (known.has(m.id)) continue; known.add(m.id); out.push({ ...m, seenAt: first ? null : t }); }
      doc.moves = [...known].slice(-1500); store.save('wire'); return out; } },
  ];
  const state = Object.fromEntries(JOBS.map((j) => [j.id, { ranAt: 0, okAt: 0, err: null }]));
  const GROUPS = { inj: 'ESPN injury reports', news: 'ESPN headlines', moves: 'MLB transactions' };
  const sources = () => Object.entries(GROUPS).map(([g, name]) => { const js = JOBS.filter((j) => j.group === g), ok = js.map((j) => state[j.id].okAt).filter(Boolean);
    return { id: g, name, checkedAt: ok.length ? Math.min(...ok) : null, every: Math.max(...js.map((j) => (hub.size ? j.watched : j.idle))), down: js.filter((j) => state[j.id].err).map((j) => j.id.split(':')[1]) }; });

  // Which teams play in the next day and a half, so a line about one of them can say so.
  let slateAt = 0, slateMap = new Map();
  function slate() {
    const t = now(); if (t - slateAt < 30e3) return slateMap; slateAt = t; const m = new Map();
    for (const [sport, eng] of Object.entries(engines)) {
      let gs = []; try { gs = (typeof eng.scan === 'function' && eng.scan()) || []; } catch { /* an engine that is still loading has no games yet */ }
      for (const g of gs) {
        const st = Date.parse(g.start); if (g.state === 'post' || !(st - t < SEED_MS) || (g.state !== 'in' && t - st > 6 * HOUR)) continue;
        const nm = (x) => (typeof x === 'string' ? x : x?.name), ab = (x, k) => g[k] || x?.abbr || nm(x);
        for (const [me, opp, word, k] of [[g.home, g.away, 'vs', 'awayAbbr'], [g.away, g.home, 'at', 'homeAbbr']]) if (nm(me)) m.set(`${sport}:${norm(nm(me))}`, { id: String(g.id), start: g.start, live: g.state === 'in', opp: `${word} ${ab(opp, k)}` });
      }
    }
    return (slateMap = m);
  }
  const tag = (x) => { const m = slate(); let game = null; for (const tm of x.teams?.length ? x.teams : [x.team]) { game = (tm && m.get(`${x.sport}:${norm(tm)}`)) || null; if (game) break; } return { ...x, game }; };

  let busy = false;
  async function pass() {
    if (busy) return; busy = true;
    try {
      const t = now(), due = JOBS.filter((j) => t - state[j.id].ranAt >= (hub.size ? j.watched : j.idle) * 1000).sort((a, b) => state[a.id].ranAt - state[b.id].ranAt)[0];
      if (!due) return; const s = state[due.id]; s.ranAt = t;
      try { const fresh = add(await due.run(now())); s.okAt = now(); s.err = null; if (hub.size) hub.broadcast('wire', { at: s.okAt, items: fresh.map(tag), sources: sources() }); }
      catch (err) { s.err = String(err?.message || err).slice(0, 120); }
    } finally { busy = false; }
  }
  const snapshot = (limit = 200) => ({ at: now(), full: true, items: doc.items.slice(0, limit).map(tag), sources: sources() });
  let iv = null; if (timer) { iv = setInterval(pass, 2500); iv.unref?.(); setTimeout(pass, 4000).unref?.(); }

  const files = { 'news.js': 'web/news/news.js', 'news.css': 'web/news/news.css' };
  async function handle(req, res, ctx) {
    const p = ctx.url.pathname; let m;
    if (p === '/api/wire') return json(req, res, 200, snapshot(Math.min(KEEP, Number(ctx.url.searchParams.get('limit')) || 200))), true;
    if (p === '/api/wire/stream') { hub.add(req, res, { onOpen: (c) => hub.sendTo(c, 'wire', snapshot()) }); return true; }
    if (p === '/news' || p === '/news/') {
      const [page, ...ss] = await Promise.all([fsp.readFile(path.join(root, 'web/news/index.html'), 'utf8'), ...Object.values(files).map((f) => fsp.stat(path.join(root, f)))]);
      const v = ss.map((x) => Math.round(x.mtimeMs).toString(36)).join('');
      return html(req, res, 200, ui.dress(page, 'news', { admin: ctx.owner && ownerPath ? `/owner-${ownerPath}` : '' }).replace(/(\/news\/news\.(?:js|css))"/g, `$1?v=${v}"`)), true;
    }
    if ((m = p.match(/^\/news\/(news\.js|news\.css)$/))) { send(req, res, 200, await fsp.readFile(path.join(root, files[m[1]]), 'utf8'), m[1].endsWith('.js') ? MIME['.js'] : MIME['.css'], { 'Cache-Control': 'no-cache' }); return true; }
    return false;
  }
  return { handle, pass, snapshot, sources, clientCount: () => hub.size, close: () => { clearInterval(iv); hub.close(); } };
}
