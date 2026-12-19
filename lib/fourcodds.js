// 4codds / 4casters bridge: shared mapping + the live store the sport engines read.
// The user's browser runs tools/4codds-bridge.user.js, which taps 4codds' Phoenix websocket (100ms ticks) and the
// board REST for the game roster, normalises each game's prices, and streams them to POST /api/ingest/4codds here.
// Cloudflare blocks any server from fetching 4codds directly, so the browser is the only way in — and the websocket
// is what makes it subsecond. This server never calls 4codds; it only receives, stores and merges what the bridge sends.

// 4codds book code -> THE.BOARD catalogue key. Nevada books the regulated feed can't give us are the point:
// Circa, Station Casinos, Boomer's, Hard Rock, plus Pinnacle (sharp) and the regulated books for cross-checking.
export const BOOK_MAP = {
  SHARPBOOKC: 'circa', STN: 'stn', BOOMERS: 'boom', HARDROCK: 'hardrock', PINNACLE: 'pin',
  BETMGM: 'mgm', CAESARS: 'czr', DRAFTKINGS: 'dk', FANDUEL: 'fd', BET365: 'bet365', BETRIVERS: 'betrivers',
  UNIBET: 'unibet', BOVADA: 'bovada', BETONLINE: 'betonline', SHARPBOOKB: 'bookmaker', LOWVIG: 'lowvig',
  FANATICS: 'fanatics', NOVIG: 'novig', THESCORE: 'thescore', STAKE: 'stake', BET105: 'bet105', MYBOOKIE: 'mybookie',
};
// Books that are Nevada retail / sharp — highlighted as the ones 4codds adds over the regulated feed.
export const NV_BOOKS = new Set(['circa', 'stn', 'boom', 'hardrock', 'mgm', 'czr', 'sp', 'wg', 'wynn']);
export const LEAGUES = { nfl: 'football/NFL', ncaaf: 'football/NCAAF', mlb: 'baseball/MLB', nhl: 'hockey/NHL' };

import { findGame, flipLine } from './match.js';
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

export function createFourcodds() {
  // sport -> { at, games: Map(key -> { id, home:{name,short}, away:{name,short}, start, at, books:{bookKey:{ml,s,so,t,to,at}}, consensus }) }
  const sports = new Map();
  const keyOf = (home, away) => `${norm(home)}@${norm(away)}`;

  // Apply a bridge payload for one sport. games: [{ id, home:{name,short}, away:{name,short}, start, at, books, consensus }].
  function apply(sport, payload) {
    if (!LEAGUES[sport]) return { ok: false, error: 'unknown sport' };
    const now = Date.now();
    const cur = sports.get(sport) || { at: 0, games: new Map() };
    for (const g of payload.games || []) {
      if (!g || !g.home?.name || !g.away?.name) continue;
      const k = keyOf(g.home.name, g.away.name);
      const prev = cur.games.get(k) || { books: {} };
      const books = { ...prev.books };
      for (const [bk, L] of Object.entries(g.books || {})) { if (L && typeof L === 'object') books[bk] = { ...L, at: g.at || now, seenAt: now, src: '4codds' }; }
      cur.games.set(k, { id: g.id, home: g.home, away: g.away, start: g.start || prev.start || null, at: g.at || now, books, consensus: g.consensus || prev.consensus || null });
    }
    cur.at = now; sports.set(sport, cur);
    return { ok: true, games: cur.games.size };
  }
  // Latest lines for one game, matched by team name (full or short). Returns { bookKey: {ml,s,so,t,to,at} } or null.
  // Exact key first, then the shared strict matcher (unique match, either orientation, start within 30 h).
  function linesFor(sport, homeName, awayName, homeShort, awayShort, start) {
    const s = sports.get(sport); if (!s) return null;
    const direct = s.games.get(keyOf(homeName, awayName)); if (direct) return direct;
    const cands = [...s.games.values()].map((g) => ({ g, home: g.home.name, away: g.away.name, homeShort: g.home.short, awayShort: g.away.short, start: g.start }));
    const m = findGame(cands, { sport, home: homeName, away: awayName, homeShort, awayShort, start });
    if (!m) return null;
    if (!m.swapped) return m.game.g;
    const g = m.game.g, books = {};
    for (const [bk, L] of Object.entries(g.books)) books[bk] = flipLine(L);
    return { ...g, home: g.away, away: g.home, books, swapped: true };
  }
  const health = () => ({ sports: Object.fromEntries([...sports.entries()].map(([k, v]) => [k, { at: v.at, games: v.games.size, ageMs: Date.now() - v.at }])) });
  const freshAt = (sport) => sports.get(sport)?.at || 0;
  return { apply, linesFor, health, freshAt, BOOK_MAP, NV_BOOKS, maxAgeMs: 15 * 60_000, delayMs: 0 };
}
