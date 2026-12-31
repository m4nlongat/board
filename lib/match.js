// Strict game matching shared by every odds feed. A feed's game is attached to a board game only when both teams match
// by name (whole words, never a few trailing letters), the kickoff is close, and exactly one feed game fits best.
// A feed that lists the teams the other way round (neutral sites, bowls) still matches, and its prices are flipped.
const GENERIC = new Set(['state', 'st', 'university', 'univ', 'college', 'the', 'of', 'fc', 'city', 'team', 'u']);
const PRO = new Set(['nfl', 'nhl', 'mlb', 'nba']);
const ALIAS = { la: ['los', 'angeles'], ny: ['new', 'york'], nj: ['new', 'jersey'], tb: ['tampa', 'bay'], kc: ['kansas', 'city'], sf: ['san', 'francisco'], sd: ['san', 'diego'], lv: ['las', 'vegas'] };

export const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
export function words(s) {
  const w = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[.'’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const out = [];
  w.forEach((t, i) => {
    if (t === 'st' && i > 0) out.push('state');            // "Iowa St" = "Iowa State"; a leading "St" is Saint ("St Louis")
    else if (t === 'saint') out.push('st');
    else if (i === 0 && ALIAS[t] && w.length > 1) out.push(...ALIAS[t]);
    else out.push(t);
  });
  return out;
}
const seq = (a, b, at) => b.every((t, i) => a[at + i] === t);
// 0 = different teams, 1 = same nickname only, 2 = one name is the other with words added at either end, 3 = same name.
export function teamScore(a, b, { aShort, bShort, pro = false } = {}) {
  const A = words(a), B = words(b); if (!A.length || !B.length) return 0;
  if (A.join(' ') === B.join(' ')) return 3;
  if (aShort && bShort && norm(aShort) === norm(bShort)) return 3;
  const [s, l] = A.length <= B.length ? [A, B] : [B, A];
  const meaningful = s.filter((t) => !GENERIC.has(t)).join('').length >= 4;
  if (meaningful && seq(l, s, 0)) return 2;                 // "Iowa State" in "Iowa State Cyclones"
  if (meaningful && seq(l, s, l.length - s.length)) return pro ? 2 : 1; // "Chargers" in "Los Angeles Chargers"; college nicknames repeat
  const nickA = A[A.length - 1], nickB = B[B.length - 1];
  if (nickA === nickB && nickA.length >= 4 && !GENERIC.has(nickA)) return pro ? 2 : 1;
  return 0;
}

// candidates: [{ home, away, start? , ...}]; q: { home, away, homeShort?, awayShort?, start?, sport? }.
// Returns { game, swapped } or null (no match, or two feed games fit equally well).
// Epoch ms from an ISO string, epoch seconds or epoch ms; NaN when absent.
const toMs = (v) => v == null || v === '' ? NaN : typeof v === 'number' ? (v < 1e11 ? v * 1000 : v) : /^\d+$/.test(String(v)) ? toMs(Number(v)) : Date.parse(v);

export function findGame(candidates, q) {
  const pro = PRO.has(q.sport), qStart = toMs(q.start);
  let best = null, bestScore = 0, tie = false;
  for (const g of candidates) {
    const gStart = toMs(g.start);
    const gap = Number.isFinite(qStart) && Number.isFinite(gStart) ? Math.abs(qStart - gStart) : null;
    if (gap != null && gap > 30 * 3600e3) continue;          // a different meeting of the same teams
    for (const swapped of [false, true]) {
      const h = teamScore(q.home, swapped ? g.away : g.home, { aShort: q.homeShort, bShort: swapped ? g.awayShort : g.homeShort, pro });
      const a = teamScore(q.away, swapped ? g.home : g.away, { aShort: q.awayShort, bShort: swapped ? g.homeShort : g.awayShort, pro });
      if (!h || !a || h + a < 3) continue;                     // a nickname alone never matches both teams
      const score = (h + a) * 10 - (swapped ? 1 : 0) - (gap != null ? Math.min(5, gap / 3600e3 / 6) : 0);
      if (score > bestScore + 0.01) { best = { game: g, swapped }; bestScore = score; tie = false; }
      else if (Math.abs(score - bestScore) <= 0.01 && best && best.game !== g) tie = true;
    }
  }
  return best && !tie ? best : null;
}

// A book line in board order ([home, away] prices, spread from the home side), seen from the other side.
export function flipLine(L) {
  if (!L) return L;
  const sw = (x) => (Array.isArray(x) ? [x[1] ?? null, x[0] ?? null] : x);
  return { ...L, ml: sw(L.ml), so: sw(L.so), s: L.s == null ? L.s : -L.s, ...(L.links ? { links: { ...L.links, ml: sw(L.links.ml), s: sw(L.links.s) } } : {}) };
}

// Look a board game up in one feed's games and return its books in board orientation, or null.
export function feedLines(games, q) {
  const m = findGame(games, q); if (!m) return null;
  const g = m.game, books = {};
  for (const [bk, L] of Object.entries(g.books || {})) books[bk] = m.swapped ? flipLine(L) : L;
  return Object.keys(books).length ? { home: { name: m.swapped ? g.away : g.home }, away: { name: m.swapped ? g.home : g.away }, books, swapped: m.swapped } : null;
}
