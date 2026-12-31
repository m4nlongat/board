// How a bet stands while its game is on, in one short phrase, from the score or the player's number right now.
// Used by the Bets page and the Live page. Nothing here guesses: no score or no number means no phrase.
const fmt = (n) => String(Math.round(Math.abs(n) * 10) / 10);
const SIGNED = /([+-]\d+(?:\.\d+)?)\s*$/;

// The spread as the bettor took it: the signed number at the end of the label ("BAL +11.5"), else the stored line.
export function spreadOf(l) { const m = String(l.label || '').match(SIGNED); if (m) return Number(m[1]); const v = Number(l.line); return Number.isFinite(v) ? v : null; }

// sc = { a, h } scores; got = { v } the player's number. Returns { say, tone: 'up' | 'dn' | 'eq', of? } or null.
export function legNow(l, sc, got) {
  if (l.mkt === 'prop') {
    const line = Number(l.line); if (!got || got.v == null || !Number.isFinite(line)) return null; const v = got.v, over = l.side === 'over';
    if (over) return v > line ? { say: `Hit, ${fmt(v)}`, tone: 'up', of: 1 } : { say: `${fmt(v)} of ${fmt(line)}, needs ${fmt(Math.floor(line) + 1 - v)}`, tone: 'eq', of: v / line };
    return v < line ? { say: `${fmt(v)}, room for ${fmt(Math.ceil(line) - 1 - v)}`, tone: 'up', of: v / line } : { say: `${fmt(v)}, past ${fmt(line)}`, tone: 'dn', of: 1 };
  }
  const a = Number(sc?.a), h = Number(sc?.h); if (!Number.isFinite(a) || !Number.isFinite(h)) return null;
  const mine = l.side === 'home' ? h - a : a - h;
  if (l.mkt === 'ml') return mine > 0 ? { say: `Leading by ${fmt(mine)}`, tone: 'up' } : mine < 0 ? { say: `Trailing by ${fmt(mine)}`, tone: 'dn' } : { say: 'Tied', tone: 'eq' };
  if (l.mkt === 's' || l.mkt === 'rl') { const s = spreadOf(l); if (s == null) return null; const m = mine + s; return m > 0 ? { say: `Covering by ${fmt(m)}`, tone: 'up' } : m < 0 ? { say: `Behind the number by ${fmt(m)}`, tone: 'dn' } : { say: 'On the number', tone: 'eq' }; }
  if (l.mkt === 't') {
    const line = Number(l.line), t = a + h; if (!Number.isFinite(line)) return null;
    if (l.side === 'over') return t > line ? { say: `Over, ${fmt(t)} scored`, tone: 'up' } : { say: `${fmt(t)} scored, needs ${fmt(Math.floor(line) + 1 - t)}`, tone: 'eq', of: t / line };
    return t < line ? { say: `${fmt(t)} scored, room for ${fmt(Math.ceil(line) - 1 - t)}`, tone: 'up', of: t / line } : { say: `Over the total, ${fmt(t)} scored`, tone: 'dn' };
  }
  return null;
}

// "sport|home|away|player|stat" for /api/games/now, from a prop leg ("Away @ Home" matchup).
export function askOf(sport, l) { const [away, home] = String(l.matchup || '').split(' @ '); if (!home || !l.name || !l.stat) return null; return [sport, home, away, l.name, l.stat].map(encodeURIComponent).join('|'); }
export const watchHref = (sport, l) => { const [away, home] = String(l.matchup || '').split(' @ '); return home ? `/live/go?sport=${encodeURIComponent(sport)}&home=${encodeURIComponent(home)}&away=${encodeURIComponent(away)}` : '/live'; };
