// A bet slip read as text (typed, pasted, or read off a picture on the device) and each bet in it found on the boards.
// Nothing is guessed into existence: a line becomes a bet only when its team or player is in a game on the boards now,
// and a bet is graded only where a fair chance exists at that exact number.
//
// The grade is the price taken against the fair chance with the books' margin removed: expected return per dollar,
// EV = chance x decimal price - 1. A+ is +3% or better, A +1%, B down to -2.5% (a reduced-margin price), C down to -5%
// (the usual -110 against an even chance is -4.5%), D down to -8%, F below that.
import { fair as devig, decimal } from './devig.js';
import { GRADES, gradeOf, grade } from './grade.js';
import * as P from './propmath.js';
import { json, readBody } from './http.js';

export const SPORTS = ['nfl', 'ncaaf', 'nhl', 'mlb'];
const FAMILY = { nfl: 'fb', ncaaf: 'fb', nhl: 'hk', mlb: 'bb' }, PRO = new Set(['nfl', 'nhl', 'mlb']);
const PSEUDO = new Set(['cons', 'open', '4c', 'model', 'mine']);
export { GRADES, gradeOf };
const american = (p) => { const d = 1 / Math.min(0.9999, Math.max(1e-4, p)); return d >= 2 ? Math.round((d - 1) * 100) : -Math.round(100 / (d - 1)); };
const r4 = (x) => Math.round(x * 1e4) / 1e4, median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const signed = (n) => (n > 0 ? `+${n}` : n === 0 ? 'PK' : `\u2212${Math.abs(n)}`);

// [stat key, label, how a slip writes it]. First match wins, so the longer phrases come first.
export const STATS = {
  fb: [
    ['passing+rushing_yards', 'Passing + rushing yards', /\bpass(?:ing)?\s*(?:\+|&|and)\s*rush(?:ing)?\s*(?:yards|yds)\b/],
    ['rushing+receiving_yards', 'Rushing + receiving yards', /\brush(?:ing)?\s*(?:\+|&|and)\s*rec(?:eiving)?\s*(?:yards|yds)\b/],
    ['passing_longestCompletion', 'Longest completion', /\blongest\s+(?:pass(?:ing)?\s+)?completion\b|\blongest pass\b/],
    ['rushing_longestRush', 'Longest rush', /\blongest rush\b/],
    ['receiving_longestReception', 'Longest reception', /\blongest reception\b/],
    ['passing_yards', 'Passing yards', /\bpass(?:ing)?\s*(?:yards|yds)\b/],
    ['passing_touchdowns', 'Passing touchdowns', /\bpass(?:ing)?\s*(?:touchdowns?|tds?)\b|\btd pass(?:es)?\b/],
    ['passing_completions', 'Completions', /\bcompletions\b|\bpass(?:es)? completed\b/],
    ['passing_attempts', 'Pass attempts', /\bpass(?:ing)?\s*att(?:empts)?\b/],
    ['passing_interceptions', 'Interceptions thrown', /\binterceptions?\b|\bints?\b/],
    ['rushing_yards', 'Rushing yards', /\brush(?:ing)?\s*(?:yards|yds)\b/],
    ['rushing_attempts', 'Rush attempts', /\brush(?:ing)?\s*att(?:empts)?\b|\bcarries\b/],
    ['receiving_yards', 'Receiving yards', /\brec(?:eiving|eption)?\s*(?:yards|yds)\b/],
    ['receiving_receptions', 'Receptions', /\breceptions\b|\bcatches\b|\brecs?\b/],
    ['kicking_totalPoints', 'Kicker points', /\bkick(?:ing|er)\s*(?:points|pts)\b/],
    ['fieldGoals_made', 'Field goals', /\bfield goals?\b|\bfgs?\s*made\b/],
    ['defense_combinedTackles', 'Tackles + assists', /\btackles\b/],
    ['defense_sacks', 'Sacks', /\bsacks?\b/],
    ['touchdowns', 'Touchdowns', /\btouchdowns?\b|\btds?\b|\bto score\b/],
  ],
  // The feed's own keys: its "points" are goals, and its "goals+assists" are what hockey calls points.
  hk: [
    ['powerPlay_goals+assists', 'Power-play points', /\bpower\s*-?\s*play\s*(?:points|pts)\b|\bpp\s*(?:points|pts)\b|\bppp\b/],
    ['blocks', 'Blocked shots', /\bblock(?:ed shot)?s\b/],
    ['shots_onGoal', 'Shots on goal', /\bshots\b|\bsog\b/],
    ['goalie_saves', 'Saves', /\bsaves\b/],
    ['assists', 'Assists', /\bassists?\b/],
    ['goals+assists', 'Points', /\bpoints\b|\bpts\b/],
    ['points', 'Goals', /\bgoals?\b|\bto score\b/],
  ],
  bb: [
    ['batting_hits+runs+rbi', 'Hits + runs + RBI', /\bhits?\s*\+\s*runs?\s*\+\s*rbis?\b|\bh\s*\+\s*r\s*\+\s*rbi\b/],
    ['batting_totalBases', 'Total bases', /\btotal bases\b/],
    ['batting_homeRuns', 'Home runs', /\bhome runs?\b|\bhomers?\b|\bhrs?\b/],
    ['batting_RBI', 'Runs batted in', /\brbis?\b|\bruns batted in\b/],
    ['pitching_strikeouts', 'Pitcher strikeouts', /\bstrikeouts\b|\bks\b/],
    ['pitching_outs', 'Pitcher outs', /\bouts\b/],
    ['batting_stolenBases', 'Stolen bases', /\bstolen bases?\b|\bsteals?\b/],
    ['batting_hits', 'Hits', /\bhits\b/],
    ['points', 'Runs', /\bruns\b/],
  ],
};
const statLabel = (sport, stat) => (STATS[FAMILY[sport]] || []).find((s) => s[0] === stat)?.[1] || stat.replace(/[_+]/g, ' ');
const statOf = (sport, low) => (STATS[FAMILY[sport]] || []).find((s) => s[2].test(low))?.[0] || null;

// ---------- the text ----------
export function clean(text) {
  return String(text ?? '').slice(0, 20000).replace(/\r/g, '').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019\u02BC`]/g, "'").replace(/\u00BD/g, '.5')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\S\n]+/g, ' ')
    // what a reader does to a price: -1l0, +I05, -11O
    .replace(/(^|[\s(])([+-])([0-9OoIl|]{1,4}(?:\.[0-9Oo])?)(?=$|[\s),;])/gm, (m, a, sign, d) => (/\d/.test(d) ? a + sign + d.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1') : m))
    .replace(/\b0ver\b/gi, 'Over').replace(/\bUnder(?=\d)/g, 'Under ');
}
export const key = (s) => String(s).toLowerCase().replace(/&/g, ' and ').replace(/'/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const wordsOf = (raw) => { const out = []; for (const m of raw.matchAll(/[A-Za-z0-9&']+/g)) for (const w of key(m[0]).split(' ')) if (w) out.push({ w, at: m.index, end: m.index + m[0].length }); return out; };

// ---------- who is on the boards ----------
const STOP = new Set(['new', 'los', 'las', 'san', 'st', 'bay', 'city', 'state', 'red', 'blue', 'white', 'golden', 'maple', 'north', 'south', 'east', 'west', 'green', 'tech', 'the', 'of', 'at', 'and', 'a', 'm', 'fc', 'la', 'ny', 'over', 'under', 'total', 'points', 'win']);
const TWO_WORD_PLACE = new Set(['new', 'los', 'las', 'san', 'st', 'tampa', 'green', 'kansas']);
const NICK = { buccaneers: ['bucs'], '49ers': ['niners'], patriots: ['pats'], jaguars: ['jags'], canadiens: ['habs'], senators: ['sens'], predators: ['preds'], capitals: ['caps'], avalanche: ['avs'], penguins: ['pens'], hurricanes: ['canes'], lightning: ['bolts'], islanders: ['isles'], canucks: ['nucks'], cardinals: ['cards'], diamondbacks: ['dbacks'], nationals: ['nats'], yankees: ['yanks'] };
const SUFFIX = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);

// Every way a slip names a team, with how much that way says: 4 the full name, 3 a league nickname, 2 the place, 1 a
// college mascot (those collide with the leagues' nicknames, so the league wins a tie).
export function teamAliases(sport, name, place) {
  const w = key(name).split(' ').filter(Boolean), out = new Map(), put = (p, rank) => { if (p && !(STOP.has(p)) && p.length >= 3 && (out.get(p) || 0) < rank) out.set(p, rank); };
  if (!w.length) return out; out.set(w.join(' '), 4); if (w.length === 1) return out;
  let cut = place ? key(place).split(' ').filter(Boolean).length : 0;
  if (!cut || cut >= w.length || key(place) !== w.slice(0, cut).join(' ')) cut = w.length >= 3 && TWO_WORD_PLACE.has(w[0]) ? 2 : 1;
  const nick = w.slice(cut), pro = PRO.has(sport);
  const where = w.slice(0, cut).join(' '); put(where, 2); put(nick.join(' '), pro ? 3 : 1); if (!pro && /\bstate\b/.test(where)) put(where.replace(/\bstate\b/g, 'st'), 2);   // "Penn St"
  if (pro && nick.length > 1) put(nick[nick.length - 1], 3);            // "Leafs", "Wings", "Sox"
  for (const n of NICK[nick.join(' ')] || []) put(n, pro ? 3 : 1);
  return out;
}
export function playerAliases(name) {
  const w = key(name).split(' ').filter(Boolean), out = new Map(); if (w.length < 2) return out;
  const core = SUFFIX.has(w[w.length - 1]) ? w.slice(0, -1) : w, last = core.slice(1).join(' ');
  out.set(w.join(' '), 4); out.set(core.join(' '), 4);
  if (core.length >= 2) { out.set(`${core[0][0]} ${last}`, 3); if (last.length >= 4 && !out.has(last)) out.set(last, 1); }   // "J. Burrow"; a surname alone needs more around it
  return out;
}
function buildIndex(ctx) {
  const idx = new Map(), add = (phrase, e) => { const a = idx.get(phrase); if (!a) idx.set(phrase, [e]); else if (!a.some((x) => x.kind === e.kind && x.sport === e.sport && x.gid === e.gid && x.side === e.side && x.who === e.who)) a.push(e); };
  const games = {}, abbrs = new Map();
  for (const sport of SPORTS) for (const g of ctx.boards?.[sport] || []) {
    if (!g.home || !g.away || g.home === g.away || /^(?:tbd|home|away)$/i.test(g.home) || /^(?:tbd|home|away)$/i.test(g.away)) continue;   // a bracket slot nobody has filled yet
    games[`${sport}:${g.id}`] = g;
    for (const side of ['home', 'away']) {
      for (const [phrase, rank] of teamAliases(sport, g[side], g[`${side}Loc`])) add(phrase, { kind: 'team', sport, gid: String(g.id), side, rank });
      const ab = String(g[`${side}Abbr`] || '').toUpperCase(); if (/^[A-Z]{2,5}$/.test(ab)) { const a = abbrs.get(ab) || []; a.push({ kind: 'team', sport, gid: String(g.id), side, rank: 2, abbr: true }); abbrs.set(ab, a); }
    }
  }
  const pgames = {};
  for (const sport of SPORTS) for (const g of ctx.props?.[sport] || []) {
    pgames[`${sport}:${g.id}`] = g;
    for (const [who, p] of Object.entries(g.players || {})) for (const [phrase, rank] of playerAliases(p.name)) add(phrase, { kind: 'player', sport, gid: String(g.id), who, name: p.name, rank });
  }
  return { idx, games, pgames, abbrs };
}

// ---------- one line ----------
const OU = /\b(over|under|more than|less than|more|less|higher|lower|o|u)\s?(\d{1,3}(?:\.\d{1,2})?)(?![\d+])/i;
const PLUS = /(?:^|[\s(])(\d{1,3})\+(?=$|[\s),])/;
const SIGNED = /(?:^|[\s(\[@])([+-]\d{1,5}(?:\.\d)?)(?=$|[\s)\],;])/g;
function readLine(raw, I) {
  const low = raw.toLowerCase(), words = wordsOf(raw), L = { raw, low, teams: [], players: [], spreads: [], odds: [], ou: null, plus: null, ml: /\bmoney\s?line\b|\bml\b/.test(low), money: /\$\s?\d/.test(raw) };
  for (let i = 0; i < words.length;) {
    let hit = 0;
    for (let n = Math.min(5, words.length - i); n >= 1 && !hit; n--) {
      const c = I.idx.get(words.slice(i, i + n).map((x) => x.w).join(' ')); if (!c) continue;
      if (i > 0 && c.every((x) => x.kind === 'player' && x.rank < 3)) continue;   // a surname alone only opens a line: "LeBron James" is not Jordan James
      const m = { at: words[i].at, end: words[i + n - 1].end, cands: c, words: n };
      (c[0].kind === 'team' ? L.teams : L.players).push(m); if (c.some((x) => x.kind !== c[0].kind)) (c[0].kind === 'team' ? L.players : L.teams).push({ ...m });
      hit = n;
    }
    i += hit || 1;
  }
  // An abbreviation counts only in capitals, as its own word.
  for (const m of raw.matchAll(/\b[A-Za-z]{2,5}\b/g)) {
    const up = m[0] === m[0].toUpperCase(), c = I.abbrs.get(m[0].toUpperCase()); if (!c || L.teams.some((t) => m.index >= t.at && m.index < t.end) || L.players.some((t) => m.index >= t.at && m.index < t.end)) continue;
    const lead = /^\s+(?:[+-]\d|ml\b|pk\b)/i.test(raw.slice(m.index + m[0].length)) && (up || m[0].length >= 3);
    if (up || lead) L.teams.push({ at: m.index, end: m.index + m[0].length, cands: c, abbr: true, lead });
  }
  for (const m of L.teams) m.cands = m.cands.filter((c) => c.kind === 'team'); for (const m of L.players) m.cands = m.cands.filter((c) => c.kind === 'player');
  L.teams = L.teams.filter((m) => m.cands.length).sort((a, b) => a.at - b.at); L.players = L.players.filter((m) => m.cands.length).sort((a, b) => a.at - b.at);
  const ou = raw.match(OU); if (ou && !/\b(?:over\s?\/\s?under|o\s?\/\s?u)\b/i.test(raw)) L.ou = { side: /^(o|over|more|more than|higher)$/i.test(ou[1]) ? 'over' : 'under', line: Number(ou[2]), at: ou.index };
  const pl = raw.match(PLUS); if (pl && !L.ou) L.plus = { side: 'over', line: Number(pl[1]) - 0.5, at: pl.index };
  for (const m of raw.matchAll(SIGNED)) { const v = Number(m[1]), at = m.index + m[0].indexOf(m[1]); if (Number.isInteger(v) && Math.abs(v) >= 100) { if (Math.abs(v) <= 50000) L.odds.push({ v, at }); } else if (Math.abs(v) <= 60) L.spreads.push({ v, at }); }
  const even = raw.match(/\b(?:even|evens|ev)\b/i); if (even && !L.odds.length) L.odds.push({ v: 100, at: even.index });
  const pk = raw.match(/\b(?:pk|pick'?em|pick)\b/i); if (pk && !L.spreads.length && L.teams.length) L.spreads.push({ v: 0, at: pk.index });
  return L;
}

// ---------- the fair chance ----------
// A game bet: the sharp book's price with the margin removed at the market's own number; for a football spread at another
// number, the margin history anchored to that price; otherwise the books that price this exact number, margins removed.
function gameFair(sport, g, mkt, side, line, ctx) {
  const m = g.markets?.[mkt]; if (!m) return {};
  const other = mkt === 't' ? (side === 'over' ? 'under' : 'over') : side === 'home' ? 'away' : 'home', at = (q) => q && q.odds != null && (mkt === 'ml' || q.line === line);
  let best = null; const pairs = [], lines = new Map();
  for (const [bk, Q] of Object.entries(m.quotes || {})) {
    if (PSEUDO.has(bk)) continue; const q = Q[side]; if (q && q.line != null) lines.set(q.line, (lines.get(q.line) || 0) + 1);
    if (!at(q)) continue; if (!best || decimal(q.odds) > decimal(best.odds)) best = { book: bk, odds: q.odds };
    const o = Q[other]; if (o && o.odds != null && (mkt === 'ml' || o.line === (mkt === 't' ? line : -line))) { const f = devig([q.odds, o.odds]); if (f?.p) pairs.push(f.p[0]); }
  }
  const own = mkt === 's' ? (side === 'home' ? m.line : m.line == null ? null : -m.line) : mkt === 't' ? m.line : null;
  const out = { best, usual: own, offered: [...lines.keys()].sort((a, b) => a - b) };
  if ((mkt === 'ml' || (own != null && own === line)) && m.fair?.[side] != null) return { ...out, p: 1 / decimal(m.fair[side]), from: /^median of \d+/.test(m.fairFrom || '') ? `${m.fairFrom.match(/\d+/)[0]} books' prices with their margins removed` : `${ctx.names?.[m.fairFrom] || 'the sharp book'}'s price with its margin removed` };
  if (mkt === 's' && FAMILY[sport] === 'fb') {
    let c = null; try { c = ctx.ladder?.(sport, String(g.id))?.grid?.find((x) => x.team === side && x.line === line)?.market || null; } catch { c = null; }
    if (c && c.w + c.l > 0) return { ...out, p: c.w / (c.w + c.l), from: 'how often games land on each margin, set to the sharp price' };
  }
  if (pairs.length >= 2) return { ...out, p: median(pairs), from: `${pairs.length} books at this number with their margins removed` };
  return out;
}
function propFair(sport, gid, who, stat, side, line, ctx) {
  const rows = ctx.rows?.(sport, gid) || [], row = rows.find((r) => r.who === who && r.stat === stat), curve = ctx.curve?.(sport, stat);
  if (!row) return { stats: rows.filter((r) => r.who === who).map((r) => r.stat) };
  const b = P.bestPrice(row.books, line, side), out = { best: b ? { book: b.book, odds: b.odds } : null, usual: row.line, stats: rows.filter((r) => r.who === who).map((r) => r.stat) };
  if (!curve || !(row.mu > 0) || row.sides !== 2) return out;
  const over = P.overShare(curve, row.mu, line); if (!Number.isFinite(over)) return out;
  return { ...out, p: side === 'over' ? over : 1 - over, from: `${row.n} books' prices with their margins removed` };
}
const IN_PLAY = 'In play: the price has moved since the start, so no grade.';

// ---------- the slip ----------
export function readSlip(text, ctx = {}) {
  const I = buildIndex(ctx), now = ctx.now || Date.now(), raws = clean(text).split('\n').flatMap((s) => s.split(/;|,\s+(?=[A-Za-z])/)).map((s) => s.trim()).filter(Boolean).slice(0, 200), lines = raws.map((r) => readLine(r, I));
  const all = lines.map((l) => l.low).join('\n'), hint = /\b(?:ncaaf?|college|cfb)\b/.test(all) ? 'ncaaf' : /\bnfl\b/.test(all) ? 'nfl' : /\bnhl\b|\bhockey\b/.test(all) ? 'nhl' : /\bmlb\b|\bbaseball\b/.test(all) ? 'mlb' : null;
  // Every game the text names by a team, so a place two teams share ("New York") goes to the one whose opponent is here.
  const named = new Map(); for (const L of lines) for (const t of L.teams) for (const c of t.cands) { const k = `${c.sport}:${c.gid}`; (named.get(k) || named.set(k, new Set()).get(k)).add(c.side); }
  for (const L of lines) for (const p of L.players) for (const c of p.cands) { const g = I.pgames[`${c.sport}:${c.gid}`]; if (g) named.set(`p:${c.sport}:${c.gid}`, new Set(['x'])); }
  const livens = (c) => { const g = I.games[`${c.sport}:${c.gid}`]; return g?.state === 'in' ? 0 : Date.parse(g?.start || '') || 9e15; };
  const rank = (c) => [named.get(`${c.sport}:${c.gid}`)?.size === 2 ? 1 : 0, hint && c.sport === hint ? 1 : 0, c.rank || 0];
  const pick = (cands) => { const s = [...cands].sort((a, b) => { const x = rank(a), y = rank(b); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] || livens(a) - livens(b); }); const a = s[0], b = s[1]; const tie = b && (b.gid !== a.gid || b.sport !== a.sport) && rank(a).join() === rank(b).join(); return { c: a, sure: !tie, alt: tie ? b : null }; };
  // An abbreviation needs the other team of its game on the slip too, or a number right behind it.
  for (const L of lines) L.teams = L.teams.filter((t) => !t.abbr || t.lead || t.cands.some((c) => named.get(`${c.sport}:${c.gid}`)?.size === 2));

  const sels = [], matchups = [], used = new Set(); let cur = null, stake = null, parlayOdds = null, isParlay = false;
  const near = (i) => cur && i - cur.i <= 4;
  const pairOf = (L) => { for (const a of L.teams) for (const b of L.teams) if (a !== b) for (const x of a.cands) for (const y of b.cands) if (x.sport === y.sport && x.gid === y.gid && x.side !== y.side) return { sport: x.sport, gid: x.gid }; return null; };
  const firstAfter = (list, at) => list.find((x) => x.at >= at) || list[0] || null;
  lines.forEach((L, i) => {
    if (/\bparlay\b|\bsgp\b|\bsame game\b|\b\d+\s?-?\s?(?:leg|pick|team)s?\b/.test(L.low)) { isParlay = true; if (L.odds.length && !L.teams.length && !L.players.length) { parlayOdds = L.odds[0].v; used.add(i); return; } }
    if (L.money) {
      const m = L.raw.match(/(?:wager|stake|risk|bet amount|total bet|amount)\D{0,14}?\$\s?(\d[\d,]*(?:\.\d{1,2})?)/i) || (!/to win|payout|to pay|returns?|profit|cash/i.test(L.raw) ? L.raw.match(/\$\s?(\d[\d,]*(?:\.\d{1,2})?)/) : null);
      if (m && stake == null) { const v = Number(m[1].replace(/,/g, '')); if (v > 0 && v < 1e6) stake = v; }
      if (!L.players.length && !L.ou && !L.spreads.length) { used.add(i); return; }
    }
    if (L.players.length) {
      const pm = L.players[0], top = pm.cands.reduce((a, b) => (b.rank > a.rank ? b : a)), strong = top.rank >= 3 || L.ou || L.plus || statOf(top.sport, L.low);
      if (strong) {
        const s = { kind: 'prop', i, cands: pm.cands, ou: L.ou || L.plus, odds: firstAfter(L.odds, pm.at)?.v ?? null, stat: statOf(top.sport, L.low), lines: [i], weak: top.rank < 3 };
        if (!s.ou && cur?.kind === 'total' && !cur.game && i - cur.i <= 2 && !matchups.some((m) => m.i > cur.i)) { s.ou = cur.ou; s.odds ??= cur.odds; s.lines.unshift(...cur.lines); sels.splice(sels.indexOf(cur), 1); }   // "Over 280.5 -114" printed above the name
        sels.push(cur = s); used.add(i); return;
      }
    }
    if (L.teams.length) {
      const pair = pairOf(L), signal = L.spreads.length || L.odds.length || L.ml;
      if (L.ou) {
        if (pair) { sels.push(cur = { kind: 'total', i, ou: L.ou, odds: firstAfter(L.odds, L.ou.at)?.v ?? null, game: pair, lines: [i] }); used.add(i); }
        else { sels.push({ kind: 'teamtotal', i, lines: [i] }); cur = null; used.add(i); }
        return;
      }
      if (signal) {
        const firstSig = Math.min(...[L.spreads[0]?.at, L.odds[0]?.at].filter((x) => x != null), Infinity), before = L.teams.filter((t) => t.at < firstSig).pop() || L.teams[0];
        let cands = before.cands; if (pair) { const inPair = cands.filter((c) => c.sport === pair.sport && c.gid === pair.gid); if (inPair.length) cands = inPair; }
        const sp = L.spreads.find((x) => x.at >= before.at) || L.spreads[0] || null;
        sels.push(cur = { kind: 'team', i, cands, spread: sp ? sp.v : null, odds: (L.odds.find((x) => x.at >= (sp ? sp.at : before.at)) || L.odds[0])?.v ?? null, ml: L.ml, lines: [i] }); used.add(i); return;
      }
      if (pair) { matchups.push({ i, ...pair }); used.add(i); if (cur?.kind === 'team' && cur.bare) sels.splice(sels.indexOf(cur), 1); cur = null; return; }
      // One team and nothing else: a bet if a price or a number follows, half of a two-line matchup if the other team does.
      const t = L.teams[0];
      if (cur?.kind === 'team' && cur.bare && cur.i === i - 1) { const two = cur.cands.flatMap((x) => t.cands.filter((y) => x.sport === y.sport && x.gid === y.gid && x.side !== y.side)); if (two.length) { matchups.push({ i, sport: two[0].sport, gid: two[0].gid }); sels.splice(sels.indexOf(cur), 1); cur = null; used.add(i); return; } }
      sels.push(cur = { kind: 'team', i, cands: t.cands, spread: null, odds: null, ml: false, bare: true, lines: [i] }); return;
    }
    if (L.ou || L.plus) {
      const ou = L.ou || L.plus;
      if (cur?.kind === 'prop' && !cur.ou && i - cur.i <= 2) { cur.ou = ou; cur.odds ??= L.odds[0]?.v ?? null; cur.stat ||= statOf(cur.cands[0].sport, L.low); cur.lines.push(i); used.add(i); return; }
      if (L.ou) { sels.push(cur = { kind: 'total', i, ou, odds: firstAfter(L.odds, ou.at)?.v ?? null, game: null, lines: [i] }); used.add(i); }
      return;
    }
    if (!near(i)) return;
    // A line with no name on it fills in what the bet above still lacks.
    let took = false;
    if (cur.kind === 'prop') { const st = !cur.stat && statOf(cur.cands[0].sport, L.low); if (st) { cur.stat = st; took = true; } }
    if (cur.kind === 'team') { if (cur.spread == null && L.spreads.length && cur.odds == null) { cur.spread = L.spreads[0].v; cur.bare = false; took = true; } if (L.ml) { cur.ml = true; cur.bare = false; took = true; } }
    if (cur.odds == null && L.odds.length) { cur.odds = L.odds[0].v; cur.bare = false; took = true; }
    if (took) { cur.lines.push(i); used.add(i); }
  });

  // Where the matchup sits on this slip: above the bet it belongs to, or below it.
  const firstSel = sels.find((s) => s.kind !== 'teamtotal'), above = matchups.length && firstSel ? matchups[0].i < firstSel.i : false;
  const gameNear = (i, ok = () => true) => {
    const ms = matchups.filter((m) => ok(m)), up = ms.filter((m) => m.i < i).pop(), down = ms.find((m) => m.i > i && m.i - i <= 5), first = above ? up : down, second = above ? down : up;
    if (first || second) return first || second; const only = [...named.keys()].filter((k) => !k.startsWith('p:')); return only.length === 1 ? { sport: only[0].split(':')[0], gid: only[0].split(':').slice(1).join(':') } : null;
  };

  const bets = [], unread = [], textOf = (s) => s.lines.map((i) => raws[i]).join(' / ');
  for (const s of sels) {
    if (s.kind === 'teamtotal') { unread.push({ text: textOf(s), why: 'One team\u2019s total is not on the boards.' }); continue; }
    if (s.kind === 'team') {
      if (s.bare) { s.lines.forEach((i) => used.delete(i)); continue; }
      const ctxGame = gameNear(s.i, (m) => s.cands.some((c) => c.sport === m.sport && c.gid === m.gid)), cands = ctxGame ? s.cands.filter((c) => c.sport === ctxGame.sport && c.gid === ctxGame.gid) : s.cands;
      const { c, sure, alt } = pick(cands.length ? cands : s.cands), g = I.games[`${c.sport}:${c.gid}`]; if (!g) continue;
      const mkt = s.spread != null ? 's' : 'ml', line = mkt === 's' ? s.spread : null, f = gameFair(c.sport, g, mkt, c.side, line, ctx);
      if (!g.markets?.[mkt]) { unread.push({ text: textOf(s), why: 'No book has that market for this game now.' }); continue; }
      const odds = s.odds ?? f.best?.odds ?? null, inPlay = g.state === 'in';
      bets.push({ sport: c.sport, gid: String(g.id), mkt, side: c.side, line, odds, oddsRead: s.odds != null, label: mkt === 's' ? `${g[c.side]} ${signed(line)}` : `${g[c.side]} to win`, matchup: `${g.away} @ ${g.home}`, start: g.start, live: g.state === 'in',
        p: f.p == null ? null : r4(f.p), fair: f.p == null ? null : american(f.p), from: f.from || null, best: f.best || null, usual: f.usual ?? null, grade: s.odds != null && !inPlay ? grade(f.p, odds) : null, sure,
        note: !sure && alt ? `Could also be ${I.games[`${alt.sport}:${alt.gid}`]?.[alt.side]}.` : inPlay ? IN_PLAY : f.p == null ? (mkt === 's' && f.offered?.length ? `No fair price at ${signed(line)}: the books are at ${f.offered.map(signed).slice(0, 4).join(', ')}.` : 'No fair price for this now.') : '', text: textOf(s) });
      continue;
    }
    if (s.kind === 'total') {
      const at = s.game || gameNear(s.i), g = at && I.games[`${at.sport}:${at.gid}`];
      if (!g) { unread.push({ text: textOf(s), why: 'Which game is this total for?' }); continue; }
      if (!g.markets?.t) { unread.push({ text: textOf(s), why: 'No book has a total for this game now.' }); continue; }
      const f = gameFair(at.sport, g, 't', s.ou.side, s.ou.line, ctx), odds = s.odds ?? f.best?.odds ?? null, inPlay = g.state === 'in', span = Math.max(3, 0.3 * (f.usual || 0));
      if (f.usual != null && Math.abs(s.ou.line - f.usual) > span) { unread.push({ text: textOf(s), why: ctx.warming ? 'Player prices are still loading. Grade it again in a moment.' : `${s.ou.line} is nowhere near this game\u2019s total (${f.usual}), and no player on the boards matches.` }); continue; }
      bets.push({ sport: at.sport, gid: String(g.id), mkt: 't', side: s.ou.side, line: s.ou.line, odds, oddsRead: s.odds != null, label: `${s.ou.side === 'over' ? 'Over' : 'Under'} ${s.ou.line}`, matchup: `${g.away} @ ${g.home}`, start: g.start, live: g.state === 'in',
        p: f.p == null ? null : r4(f.p), fair: f.p == null ? null : american(f.p), from: f.from || null, best: f.best || null, usual: f.usual ?? null, grade: s.odds != null && !inPlay ? grade(f.p, odds) : null, sure: !!s.game || matchups.length > 0,
        note: inPlay ? IN_PLAY : f.p == null ? (f.offered?.length ? `No fair price at ${s.ou.line}: the books are at ${f.offered.slice(0, 4).join(', ')}.` : 'No fair price for this now.') : '', text: textOf(s) });
      continue;
    }
    // A player: the game is the one he is in; the stat is the one the slip names, or the only one priced at that number.
    const strongest = Math.max(...s.cands.map((c) => c.rank)), { c, sure, alt } = pick(s.cands.filter((x) => x.rank === strongest)), g = I.pgames[`${c.sport}:${c.gid}`];
    if (!g) continue; if (!s.ou && /\bany\s?time\b|\bto score\b|\bscorer\b/.test(s.lines.map((i) => lines[i].low).join(' '))) { s.ou = { side: 'over', line: 0.5 }; s.stat = FAMILY[c.sport] === 'hk' ? 'points' : FAMILY[c.sport] === 'fb' ? 'touchdowns' : s.stat; }   // "anytime scorer" is over half a score
    if (!s.ou) { unread.push({ text: textOf(s), why: `Found ${c.name}, but not over or under a number.` }); continue; }
    let stat = s.stat, guessed = false; const side = s.ou.side, line = s.ou.line;
    if (!stat) { const rows = (ctx.rows?.(c.sport, c.gid) || []).filter((r) => r.who === c.who), exact = rows.filter((r) => r.books.some((b) => b[1] === line)), from = exact.length ? exact : rows; if (!from.length) { unread.push({ text: textOf(s), why: `Found ${c.name}, but not which stat.` }); continue; } const near1 = from.reduce((a, b) => (Math.abs(b.line - line) < Math.abs(a.line - line) ? b : a)); if (Math.abs(near1.line - line) > Math.max(1.5, 0.5 * near1.line)) { unread.push({ text: textOf(s), why: `Found ${c.name}, but not which stat.` }); continue; } stat = near1.stat; guessed = exact.length !== 1; }
    const f = propFair(c.sport, c.gid, c.who, stat, side, line, ctx), odds = s.odds ?? f.best?.odds ?? null, inPlay = Date.parse(g.start) <= now, lab = statLabel(c.sport, stat);
    bets.push({ sport: c.sport, gid: String(g.id), mkt: 'prop', side, line, odds, oddsRead: s.odds != null, who: c.who, stat, name: c.name, label: `${c.name} ${side} ${line} ${lab.toLowerCase()}`, matchup: `${g.away.name} @ ${g.home.name}`, start: g.start, live: Date.parse(g.start) <= now,
      p: f.p == null ? null : r4(f.p), fair: f.p == null ? null : american(f.p), from: f.from || null, best: f.best || null, usual: f.usual ?? null, grade: s.odds != null && !inPlay ? grade(f.p, odds) : null, sure: sure && !guessed,
      note: guessed ? `The slip does not say which stat: ${lab} is the closest at ${line}.` : !sure && alt ? `Could also be ${alt.name}.` : inPlay ? IN_PLAY : f.p == null ? 'No fair price for this now.' : '', text: textOf(s) });
  }
  lines.forEach((L, i) => { if (used.has(i) || L.money) return; if ((L.ou || L.plus || L.spreads.length || L.odds.length) && /[a-z]{3}/.test(L.low)) unread.push({ text: L.raw, why: 'No team or player on the boards matches this.' }); });
  for (const b of bets) {
    if (b.live) { b.p = null; b.fair = null; b.from = null; }   // a live price is seconds old at best: it does not grade a slip
    if (b.best) b.best.bookName = ctx.names?.[b.best.book] || b.best.book; if (b.odds == null) b.note ||= 'No price read and no book has this number now: type the price you took.';
    if (b.grade && Math.abs(b.grade.ev) > 15) { b.sure = false; b.note ||= b.grade.ev > 0 ? 'Far better than any book has now: check the price and the number.' : 'Far worse than the books have now: check the price and the number.'; }
  }

  // The book, when the slip names one the boards know.
  let book = null; const flat = ` ${key(all)} `;
  for (const [k, n] of Object.entries(ctx.names || {})) { const nk = key(n); if (nk.length >= 4 && flat.includes(` ${nk} `) && (!book || nk.length > key(ctx.names[book]).length)) book = k; }
  // A parlay's fair chance is its legs' chances multiplied, which only holds when no two legs share a game.
  const multi = isParlay && bets.length > 1, games = new Set(bets.map((b) => b.matchup)), pAll = multi && games.size === bets.length && bets.every((b) => b.p != null) ? bets.reduce((x, b) => x * b.p, 1) : null;
  const parlay = multi ? { odds: parlayOdds, p: pAll == null ? null : r4(pAll), grade: pAll != null && parlayOdds != null ? grade(pAll, parlayOdds) : null, sameSport: new Set(bets.map((b) => b.sport)).size === 1, why: pAll == null ? (games.size !== bets.length ? 'Two legs share a game, so their chances do not simply multiply: no grade for the ticket.' : 'A leg has no fair price, so the ticket has no grade.') : '' } : null;
  return { bets, parlay, stake, book, bookName: book ? ctx.names[book] : null, unread, lines: raws.length, warming: !!ctx.warming };
}

// ---------- the route ----------
export function createSlipRead({ board, props, mybooks, engines, bookNames = {} }) {
  const safe = (fn, d) => { try { return fn(); } catch { return d; } };
  const context = () => {
    const names = { ...bookNames }, boards = {}, order = new Set();
    for (const s of SPORTS) { if (!engines[s]) continue; const b = safe(() => board.snapshot(s), null); boards[s] = b?.games || []; Object.assign(names, b?.names || {}); for (const k of b?.books || []) order.add(k); props.touch?.(s); }
    return {
      now: Date.now(), boards, names, books: [...order], warming: SPORTS.some((s) => engines[s] && boards[s]?.length && props.health?.().enabled && !props.state?.[s]?.at), props: Object.fromEntries(SPORTS.map((s) => [s, props.state?.[s]?.games || []])),
      rows: (sport, gid) => safe(() => props.one(sport, gid)?.rows, null), curve: (sport, stat) => safe(() => props.curve(sport, stat), null),
      ladder: (sport, gid) => safe(() => { const g = (engines[sport]?.scan?.() || []).find((x) => String(x.id) === gid); return g && g.state === 'pre' ? mybooks.ladder(sport, g) : null; }, null),
    };
  };
  async function handle(req, res, ctx) {
    if (ctx.url.pathname !== '/api/slip/read') return false;
    if (req.method !== 'POST') return json(req, res, 405, { error: 'Method not allowed' }), true;
    let body; try { body = await readBody(req, 64e3); } catch { return json(req, res, 400, { error: 'That is too much text for one slip.' }), true; }
    const text = typeof body?.text === 'string' ? body.text : ''; if (!text.trim()) return json(req, res, 400, { error: 'Nothing to read.' }), true;
    const c = context();
    return json(req, res, 200, { ...readSlip(text, c), books: c.books.slice(0, 80).map((k) => [k, c.names[k] || k]) }), true;
  }
  return { handle, context };
}
