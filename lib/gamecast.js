// A whole game as a list of plays with places on the ice, the field or the diamond, for the Live page to draw and replay.
// Source: ESPN's scoreboard and game summary. Positions, scores, stats and win chance are the source's own; a play it gives
// no place for is kept in the list and gets no mark. Nothing here fills a gap with a guess.
// Serves GET /live, /live/*, GET /api/games (scores) and GET /api/games/:sport/:id[?rev=] (one game).
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { json, html, notFound, send, MIME } from './http.js';
import { cached, fetchJson } from './fetch.js';
import { teamScore, norm } from './match.js';
import { valueOf, COLUMNS } from './form.js';

const API = 'https://site.api.espn.com/apis/site/v2/sports';
const LEAGUE = { nhl: 'hockey/nhl', nfl: 'football/nfl', ncaaf: 'football/college-football', mlb: 'baseball/mlb' };
export const SPORTS = Object.keys(LEAGUE);
const HOUR = 3600e3, BACK = 40 * HOUR, AHEAD = 48 * HOUR;
const num = (v) => { const n = Number(v); return v == null || v === '' || !Number.isFinite(n) ? null : n; };
const elapsed = (s) => { const m = String(s || '').match(/^(\d+):(\d+)/); return m ? +m[1] * 60 + +m[2] : null; };

const team = (c, sport) => ({ id: String(c.team?.id ?? c.id), abbr: c.team?.abbreviation || '', name: c.team?.displayName || '', short: c.team?.shortDisplayName || c.team?.name || c.team?.displayName || '', color: c.team?.color || null, alt: c.team?.alternateColor || null, logo: c.team?.id ? `https://a.espncdn.com/i/teamlogos/${sport === 'ncaaf' ? 'ncaa/500-dark/' + c.team.id : `${sport}/500-dark/${String(c.team.abbreviation).toLowerCase()}`}.png` : null, score: num(c.score), rank: c.curatedRank?.current <= 25 ? c.curatedRank.current : null, record: c.records?.[0]?.summary || c.record?.[0]?.summary || null });
// "4:40 - 3rd" and "End of 2nd" become what the live scores say: "P3 4:40", "End P2".
const tidy = (c, P) => c.replace(/^([\d:.]+) - (\d)\w\w$/, (_, t, n) => `${P}${n} ${t}`).replace(/^End of (\d)\w\w$/, (_, n) => `End ${P}${n}`);
const status = (s, sport) => ({ state: s?.type?.state || 'pre', clock: tidy(s?.type?.shortDetail || '', sport === 'nhl' ? 'P' : 'Q') });

export function readBoard(sport, j, now) {
  const all = (j?.events || []).map((e) => { const c = e.competitions?.[0], h = c?.competitors?.find((x) => x.homeAway === 'home'), a = c?.competitors?.find((x) => x.homeAway === 'away'); return h && a ? { sport, id: String(e.id), start: e.date, ...status(e.status, sport), home: team(h, sport), away: team(a, sport) } : null; }).filter(Boolean);
  const near = all.filter((g) => { const t = Date.parse(g.start); return g.state === 'in' || (t > now - BACK && t < now + AHEAD && (g.state !== 'post' || t < now)); });
  return near;
}

/* ---------- one sport's plays -> { id, per, clk, sec, t, k, text, as, hs, sc, who, ... } ---------- */
const NHL = { goal: 'goal', shot: 'shot', missed: 'miss', blocked: 'block', hit: 'hit', giveaway: 'give', takeaway: 'take' };
const other = (t) => (t === 'h' ? 'a' : 'h');
export function hockey(j, side) {
  const raw = (j.plays || []).filter((p) => p.type?.text && !/^(stoppage|face off|period start)$/i.test(p.type.text));
  const at = (p) => (p.coordinate && Math.abs(p.coordinate.x) <= 100 && Math.abs(p.coordinate.y) <= 43 ? p.coordinate : null);
  // Teams change ends each period. The end a team shoots at is the end most of its own shots came from.
  const lean = {};
  for (const p of raw) { const k = NHL[p.type.text.toLowerCase()], c = at(p), t = side(p.team?.id); if (c && t && (k === 'goal' || k === 'shot' || k === 'miss')) lean[p.period.number] = (lean[p.period.number] || 0) + Math.sign(c.x) * (t === 'h' ? 1 : -1); }
  return raw.map((p) => {
    const t = side(p.team?.id), per = p.period?.number || 1, c = at(p), ty = p.type.text.toLowerCase();
    const k = NHL[ty] || (/period end|end of|game end|shootout complete/.test(ty) ? 'end' : /penalty|ing$|minor|major|misconduct|too many/.test(ty) ? 'pen' : 'note');
    const so = per > 4 && (k === 'goal' || k === 'shot' || k === 'miss'), s = so ? Math.sign(c?.x || 1) * (t === 'h' ? 1 : -1) : lean[per] < 0 ? -1 : 1;
    return { id: String(p.id), per, clk: p.clock?.displayValue || '', sec: (per - 1) * 1200 + (elapsed(p.clock?.displayValue) || 0), t, k, text: p.text || p.type.text, sc: !!p.scoringPlay, as: num(p.awayScore), hs: num(p.homeScore), who: (p.participants || []).map((x) => String(x.athlete?.id)).filter((x) => x !== 'undefined'), ...(c && k !== 'end' ? { x: c.x * s, y: c.y * s } : {}) };
  });
}

const KICK = /kickoff|punt|field goal|extra point/i;
export function football(j, side, people = []) {
  const seen = new Set(), out = [];
  const drives = [...(j.drives?.previous || []), ...(j.drives?.current ? [j.drives.current] : [])];
  const byName = new Map();
  for (const p of people) { const m = p.name.match(/^(\S)\S*\s+(.+)$/); if (!m) continue; const k = `${m[1]}.${m[2]}`.replace(/\s+(Jr|Sr|II|III|IV)\.?$/i, '').toLowerCase(); (byName.get(k) || byName.set(k, []).get(k)).push(p); }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length);
  const who = (text, t) => {
    const s = String(text).toLowerCase(), ids = [];
    for (const k of names) {
      const i = s.indexOf(k); if (i < 0 || /[a-z]/.test(s[i + k.length] || '')) continue;
      const list = byName.get(k), no = s.slice(Math.max(0, i - 5), i).match(/#(\d+)\s*$/)?.[1];
      const hit = list.length === 1 ? list : list.filter((p) => no && p.no === no); if (hit.length === 1) ids.push(hit[0].id);
    }
    return ids;
  };
  for (const [di, d] of drives.entries()) for (const p of d.plays || []) {
    if (seen.has(p.id)) continue; seen.add(p.id);
    const ty = p.type?.text || '', t = side(p.start?.team?.id ?? d.team?.id), dir = t === 'h' ? 1 : -1, x0 = num(p.start?.yardLine), xe = num(p.end?.yardLine), yds = num(p.statYardage);
    const text = String(p.text || ty).replace(/^\(\d+:\d+\)\s*/, ''), td = /touchdown/i.test(ty);
    const k = /timeout|end |two-minute|coin/i.test(ty) ? (/^end/i.test(ty) ? 'end' : 'note') : /kickoff/i.test(ty) ? 'kick' : /punt/i.test(ty) ? 'punt' : /field goal/i.test(ty) ? 'fg' : /intercept/i.test(ty) ? 'int' : /penalty/i.test(ty) ? 'pen' : /incompletion/i.test(ty) ? 'inc' : /sack/i.test(ty) ? 'sack' : /fumble/i.test(ty) ? 'fum' : /pass|reception/i.test(ty) ? 'pass' : /rush|run/i.test(ty) ? 'rush' : 'note';
    let x1 = null; const own = side(p.end?.team?.id);
    if (x0 != null && t) {
      if (k === 'fg') x1 = t === 'h' ? 110 : -10;
      else if (k === 'inc') x1 = x0;
      else if (td && (k === 'pass' || k === 'rush')) x1 = t === 'h' ? 103 : -3;
      else if (/rush|pass|sack/.test(k) && yds != null) x1 = x0 + dir * yds;
      else if (xe != null) x1 = xe;
    }
    out.push({ id: String(p.id), per: p.period?.number || 1, clk: p.clock?.displayValue || '', t, k, d: di, text, sc: !!p.scoringPlay, td, as: num(p.awayScore), hs: num(p.homeScore), who: who(text, t), yds, turn: !!own && own !== t && !KICK.test(ty), dd: p.start?.shortDownDistanceText || p.start?.downDistanceText || '', good: k === 'fg' ? /good/i.test(ty) && !/no good/i.test(ty) : undefined, need: num(p.start?.distance), side: /\bleft\b/i.test(text) ? -1 : /\bright\b/i.test(text) ? 1 : 0, deep: /\bdeep\b/i.test(text), ...(x1 != null ? { x0, x1: Math.max(-10, Math.min(110, x1)) } : {}) });
  }
  return out;
}

export function baseball(j, side) {
  const by = new Map((j.plays || []).map((p) => [String(p.id), p]));
  return (j.plays || []).filter((p) => p.type?.type === 'play-result' && p.text).map((p) => {
    const ball = by.get(String(p.alternativePlay)) || {}, c = p.hitCoordinate || ball.hitCoordinate, ty = p.alternativeType?.text || '', tx = p.text;
    const k = /home run/i.test(ty) || /homered|grand slam/i.test(tx) ? 'hr' : /single|double$|triple/i.test(ty) && !/play/i.test(ty) ? 'hit' : /struck out/i.test(tx) ? 'k' : /walked|hit by pitch/i.test(tx) ? 'bb' : c ? 'out' : 'note';
    return { id: String(p.id), per: p.period?.number || 1, clk: `${p.period?.type === 'Bottom' ? 'Bot' : 'Top'} ${p.period?.number || 1}`, t: side(p.team?.id), k, text: tx, sc: !!p.scoringPlay || num(p.scoreValue) > 0, as: num(p.awayScore), hs: num(p.homeScore), who: ['batter', 'pitcher'].flatMap((r) => (p.participants || []).filter((x) => x.type === r)).map((x) => String(x.athlete?.id)), outs: num(p.outs), on: [!!p.onFirst, !!p.onSecond, !!p.onThird], mph: num(ball.pitchVelocity), pitch: ball.pitchType?.text || null, ...(c ? { x: c.x, y: c.y, tr: ball.trajectory || p.trajectory || null } : {}) };
  });
}

const COLS = { nhl: { skater: ['G', 'A', 'S', 'HT', 'BS', 'TOI'], goalies: ['SV', 'SA', 'SV%', 'GA', 'TOI'] }, mlb: { batting: ['H-AB', 'R', 'RBI', 'HR', 'BB', 'K'], pitching: ['IP', 'H', 'ER', 'BB', 'K', 'PC'] } };
const LABEL = { nhl: { skater: 'Skaters', goalies: 'Goalies' } };
const DROP = new Set(['kickReturns', 'puntReturns']);
export function boxscore(j, sport, side) {
  const groups = [], people = new Map();
  for (const tm of j.boxscore?.players || []) {
    const t = side(tm.team?.id); if (!t) continue;
    for (const g of tm.statistics || []) {
      const name = g.name || g.type || '', key = sport === 'nhl' ? (name === 'goalies' ? 'goalies' : 'skater') : name; if (DROP.has(name) || !g.athletes?.length) continue;
      const want = COLS[sport]?.[key] || (g.labels || []).slice(0, 5), at = want.map((l) => g.labels.indexOf(l));
      let G = groups.find((x) => x.key === key); if (!G) groups.push(G = { key, name: LABEL[sport]?.[key] || key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()), cols: want, rows: [] });
      for (const a of g.athletes) {
        const p = a.athlete; if (!p?.id || !a.stats?.length || a.didNotPlay) continue; const id = String(p.id);
        if (!people.has(id)) people.set(id, { id, name: p.displayName, short: p.shortName || p.displayName, t, pos: p.position?.abbreviation || '', no: p.jersey ? String(p.jersey) : null, img: p.headshot?.href || null });
        G.rows.push({ id, v: at.map((i) => (i < 0 ? '' : a.stats[i] ?? '')) });
      }
    }
  }
  const S = groups.find((g) => g.key === 'skater'); if (S) S.rows.sort((a, b) => (+b.v[0] + +b.v[1]) - (+a.v[0] + +a.v[1]) || b.v[2] - a.v[2]);
  return { groups, people: [...people.values()] };
}

// Every player's box-score line as column names and values, the way his game log names them, so a prop's stat reads the
// same way during the game as it does after. "22/29" under "completions/passingAttempts" becomes two columns.
export function statLines(j) {
  const out = new Map();
  for (const tm of j?.boxscore?.players || []) for (const g of tm.statistics || []) for (const a of g.athletes || []) {
    const id = String(a.athlete?.id ?? ''); if (!id || !a.stats?.length) continue; const names = [], stats = [];
    (g.keys || []).forEach((k, i) => { const v = a.stats[i], m = k.match(/^(\w+)[/-](\w+)$/); if (m) { const [x, y] = String(v ?? '').split(/[/-]/); names.push(m[1], m[2]); stats.push(x, y); } else { names.push(k === 'fullInnings.partInnings' ? 'innings' : k); stats.push(v); } });
    (out.get(id) || out.set(id, []).get(id)).push({ names, stats });
  }
  return out;
}
// A prop's number right now: the first of the player's box-score groups that carries the stat.
export function statNow(sport, stat, lines) { for (const L of lines || []) { const v = valueOf(sport, stat, L.names, L.stats); if (v != null) return v; } return null; }
const same = (a, b) => { const A = norm(a), B = norm(b); if (A === B) return true; const w = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\.?$/, '').trim().split(/[\s.'-]+/).filter(Boolean); const p = w(a), q = w(b); return p.length > 1 && q.length > 1 && p.at(-1) === q.at(-1) && p[0][0] === q[0][0] && (p[0].length === 1 || q[0].length === 1 || p[0] === q[0]); };
export const samePlayer = same;
// A board's prices for one game, cut to what a fan reads: fair and the best book on each side, for spread, total, winner.
export function marketOf(bg, names = {}) {
  if (!bg?.markets) return null; const out = { id: String(bg.id) };
  for (const k of ['s', 't', 'ml']) { const m = bg.markets[k]; if (!m?.best) continue; out[k] = { line: m.line ?? null, fair: m.fair || null, best: Object.fromEntries(Object.entries(m.best).filter(([, b]) => b).map(([side, b]) => [side, { book: names[b.book] || b.book, odds: b.odds, line: b.line ?? null, ev: b.ev ?? null }])) }; }
  return out.s || out.t || out.ml ? out : null;
}

export function readGame(sport, j) {
  const c = j?.header?.competitions?.[0], H = c?.competitors?.find((x) => x.homeAway === 'home'), A = c?.competitors?.find((x) => x.homeAway === 'away'); if (!H || !A) return null;
  const home = team(H, sport), away = team(A, sport), side = (id) => (String(id) === home.id ? 'h' : String(id) === away.id ? 'a' : null);
  const lines = (x) => (x.linescores || []).map((l) => l.displayValue ?? ''), box = boxscore(j, sport, side);
  const plays = sport === 'nhl' ? hockey(j, side) : sport === 'mlb' ? baseball(j, side) : football(j, side, box.people);
  const wp = new Map((j.winprobability || []).map((w) => [String(w.playId), num(w.homeWinPercentage)])); let last = null, any = false;
  for (const p of plays) { const v = wp.get(p.id); if (v != null) { last = v; any = true; } if (last != null) p.wp = Math.round(last * 1000) / 1000; }
  const g = { sport, id: String(j.header.id), start: c.date, ...status(c.status, sport), home, away, lines: { h: lines(H), a: lines(A) }, venue: j.gameInfo?.venue?.fullName || null, hasWp: any, plays, box: box.groups, people: box.people };
  Object.defineProperty(g, 'stat', { value: statLines(j), enumerable: false });
  return g;
}

export function createGamecast({ ui = null, root = '', ownerPath = '', live = null, board: odds = null, now = () => Date.now(), fetcher = fetchJson }) {
  const files = { 'cast.js': 'web/live/cast.js', 'scene.js': 'web/live/scene.js', 'sweat.js': 'web/live/sweat.js', 'cast.css': 'web/live/cast.css' };
  const get = async (u) => { const r = await fetcher(u, { timeoutMs: 8000 }); if (!r.ok) throw r.error || new Error(`HTTP ${r.status}`); return r.json; };
  const board = (sport) => cached(`cast:${sport}`, 5000, async () => readBoard(sport, await get(`${API}/${LEAGUE[sport]}/scoreboard`), now()));
  // The live stream is a few seconds fresher than the scoreboard, and its ids are not ESPN's: match on the teams.
  const overlay = (g, rows) => { const r = rows.find((x) => x.sport === g.sport && x.state === 'in' && x.home?.name === g.home.name && x.away?.name === g.away.name); if (!r) return g; return { ...g, key: r.id, state: 'in', clock: r.clock || g.clock, home: { ...g.home, score: r.home.score ?? g.home.score }, away: { ...g.away, score: r.away.score ?? g.away.score } }; };
  async function scores() {
    const got = await Promise.allSettled(SPORTS.map(board)), rows = live?.rows?.() || [], rank = { in: 0, post: 1, pre: 2 };
    const games = got.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).map((g) => overlay(g, rows));
    games.sort((a, b) => rank[a.state] - rank[b.state] || (a.state === 'post' ? Date.parse(b.start) - Date.parse(a.start) : Date.parse(a.start) - Date.parse(b.start)));
    return { at: now(), games, down: SPORTS.filter((s, i) => got[i].status === 'rejected') };
  }
  const ttl = new Map(), TTL = { in: 2500, pre: 60_000, post: 120_000 };
  const game = (sport, id) => cached(`cast:${sport}:${id}`, TTL[ttl.get(id)] || 2500, async () => { const g = readGame(sport, await get(`${API}/${LEAGUE[sport]}/summary?event=${id}`)); if (!g) return null; ttl.set(id, g.state); if (ttl.size > 500) ttl.delete(ttl.keys().next().value); g.rev = crypto.createHash('sha1').update(JSON.stringify(g)).digest('hex').slice(0, 10); return g; });

  // The ESPN game for two team names, from the scores list (on now, done lately or soon).
  const pro = (sport) => sport !== 'ncaaf';
  async function find(sport, home, away) {
    const { games } = await scores(); let best = null, top = 3;
    for (const g of games) { if (g.sport !== sport) continue; const k = Math.min(teamScore(home, g.home.name, { pro: pro(sport) }), teamScore(away, g.away.name, { pro: pro(sport) })); if (k >= 2 && k >= top - 1 && (!best || k > top)) { best = g; top = k; } }
    return best;
  }
  function market(sport, g) {
    const snap = odds?.snapshot?.(sport); if (!snap?.games) return null;
    const bg = snap.games.find((x) => teamScore(x.home, g.home.name, { pro: pro(sport) }) >= 2 && teamScore(x.away, g.away.name, { pro: pro(sport) }) >= 2 && Math.abs(Date.parse(x.start) - Date.parse(g.start)) < 18 * HOUR);
    return marketOf(bg, snap.names);
  }
  // Each asked prop's number in its game right now: q = "sport|home|away|player|stat" joined by commas, at most 60.
  async function now_(q) {
    const asks = String(q || '').split(',').slice(0, 60).map((x) => x.split('|').map(decodeURIComponent));
    return Promise.all(asks.map(async ([sport, home, away, name, stat]) => {
      if (!LEAGUE[sport] || !COLUMNS[sport]?.[stat] || !name) return null;
      const s = await find(sport, home, away).catch(() => null); if (!s || s.state === 'pre') return null;
      const g = await game(sport, s.id).catch(() => null); if (!g) return null;
      const who = g.people.filter((p) => same(p.name, name)); if (who.length !== 1) return null;
      const v = statNow(sport, stat, g.stat?.get(who[0].id)); return { v: v ?? 0, state: g.state, clock: s.clock || g.clock, game: `${sport}/${s.id}`, had: v != null };
    }));
  }

  async function handle(req, res, ctx) {
    const p = ctx.url.pathname; let m;
    if (p === '/api/games') return json(req, res, 200, await scores()), true;
    if (p === '/api/games/now') return json(req, res, 200, { at: now(), got: await now_(ctx.url.searchParams.get('q')) }), true;
    // A link from a page that knows the teams but not ESPN's id: /live/go?sport=nhl&home=…&away=…
    if (p === '/live/go') { const sp = ctx.url.searchParams, sport = sp.get('sport'), g = LEAGUE[sport] ? await find(sport, sp.get('home'), sp.get('away')).catch(() => null) : null; res.writeHead(302, { Location: g ? `/live#${sport}/${g.id}` : '/live', 'Cache-Control': 'no-store' }); res.end(); return true; }
    if ((m = p.match(/^\/api\/games\/([a-z]+)\/(\d{1,12})$/)) && LEAGUE[m[1]]) {
      let g; try { g = await game(m[1], m[2]); } catch (err) { return json(req, res, err?.status >= 400 && err.status < 500 ? 404 : 502, { error: 'The play-by-play source did not answer.' }), true; }
      if (!g) return notFound(req, res), true;
      const odds = market(m[1], g), rev = `${g.rev}${odds ? crypto.createHash('sha1').update(JSON.stringify(odds)).digest('hex').slice(0, 6) : ''}`;
      return json(req, res, 200, rev === ctx.url.searchParams.get('rev') ? { same: true, rev } : { ...g, rev, odds }), true;
    }
    if (p === '/live' || p === '/live/') {
      const [page, ...ss] = await Promise.all([fsp.readFile(path.join(root, 'web/live/index.html'), 'utf8'), ...Object.values(files).map((f) => fsp.stat(path.join(root, f)))]);
      const v = ss.map((x) => Math.round(x.mtimeMs).toString(36)).join('');
      return html(req, res, 200, ui.dress(page, 'live', { admin: ctx.owner && ownerPath ? `/owner-${ownerPath}` : '' }).replace(/(\/live\/(?:cast|scene)\.(?:js|css))"/g, `$1?v=${v}"`)), true;
    }
    if ((m = p.match(/^\/live\/(cast\.js|scene\.js|sweat\.js|cast\.css)$/))) { send(req, res, 200, await fsp.readFile(path.join(root, files[m[1]]), 'utf8'), m[1].endsWith('.js') ? MIME['.js'] : MIME['.css'], { 'Cache-Control': 'no-cache' }); return true; }
    return false;
  }
  return { handle, scores, game };
}
