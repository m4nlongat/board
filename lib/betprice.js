// Where an open bet's price stands now, and the record of it since the bet was tracked.
//
// quoteOf reads one leg off the boards: the bet's own book's price for the same side (at whatever number that book
// shows now), and the fair chance of the bet's side at the bet's own number when the boards price that number. Nothing
// is guessed: a book that does not quote the side gives no price, and a fair chance at another number is not passed off
// as this one's. noteQuote keeps a short series of [time, odds, line, p] per leg, adding a point only when something
// changed or an hour went by, so a week-long futures bet still fits.
import { overShare } from './propmath.js';

const LINE_MARKETS = new Set(['ml', 's', 't']), MAX = 160, HOUR = 36e5;
const implied = (o) => (o > 0 ? 100 / (o + 100) : -o / (-o + 100));
const r4 = (n) => Math.round(n * 1e4) / 1e4;

// The side's number on a line market, as the bet states it: a spread is the side's own line, a total the total.
const sideLine = (m, side) => (m.line == null ? null : side === 'away' ? -m.line : m.line);

export function quoteOf(sport, l, book, { snapshot, propsOne, curve } = {}) {
  if (!l || (l.state && l.state !== 'open')) return null;
  if (LINE_MARKETS.has(l.mkt)) {
    const snap = snapshot?.(sport), games = snap?.games || []; let g = games.find((x) => String(x.id) === String(l.gid));
    if (!g) { const [away, home] = String(l.matchup || '').split(' @ '); g = home && games.find((x) => x.home === home && x.away === away); }
    const m = g?.markets?.[l.mkt]; if (!m) return null;
    const q = (book && m.quotes?.[book]?.[l.side]) || null, f = m.fair?.[l.side];
    // The fair chance only at the bet's own number: a moneyline has none, a spread or total must match it.
    const same = l.mkt === 'ml' || (l.line != null && sideLine(m, l.side) === l.line);
    let p = null; if (same && Number.isFinite(f) && f !== 0) { const o = m.fair[l.side === 'home' ? 'away' : l.side === 'away' ? 'home' : l.side === 'over' ? 'under' : 'over']; const a = implied(f), b = Number.isFinite(o) ? implied(o) : 1 - a; p = r4(a / (a + b)); }
    const odds = Number.isFinite(q?.odds) ? q.odds : null;
    if (odds == null && p == null) return null;
    return { at: snap?.at || null, live: !!g.live || g.state === 'in', odds, line: odds == null ? null : q.line ?? null, p };
  }
  if (l.mkt === 'prop') {
    const g = propsOne?.(sport, l.gid); const row = (g?.rows || []).find((r) => r.who === l.who && r.stat === l.stat); if (!row) return null;
    const b = book && row.books.find((x) => x[0] === book && !x[7]); const i = l.side === 'over' ? 2 : 3;
    const odds = b && Number.isFinite(b[i]) ? b[i] : null, c = curve?.(sport, l.stat);
    let p = null; if (c && row.mu > 0 && row.sides === 2 && l.line % 1) { const o = overShare(c, row.mu, l.line); if (Number.isFinite(o)) p = r4(l.side === 'over' ? o : 1 - o); }
    if (odds == null && p == null) return null;
    return { at: g.seenAt || null, live: Date.parse(g.start || '') <= Date.now(), odds, line: odds == null ? null : b[1], p };
  }
  return null;
}

// Adds a point to a leg's series. The first point is the price the bet was tracked at, so the line starts where the bet did.
export function noteQuote(l, q, t, start = null) {
  if (!q || (q.odds == null && q.p == null)) return false;
  const h = (l.hist ||= []);
  if (!h.length && start) h.push([start.t, start.odds, start.line ?? null, start.p ?? null]);
  const last = h[h.length - 1];
  if (last && last[1] === q.odds && last[2] === q.line && last[3] === q.p && t - last[0] < HOUR) return false;
  if (last && t <= last[0]) return false;
  h.push([t, q.odds, q.line, q.p]);
  if (h.length > MAX) h.splice(1, h.length - MAX);   // the first point, the bet itself, always stays
  return true;
}
