// The price grade, shared by the server and the pages: the price taken against the fair chance with the books' margin
// removed. EV is the expected return per dollar when the bet is not returned: chance x decimal price - 1.
//   A+ +3% or better   A +1%   B down to -2.5% (a reduced-margin price)   C down to -5% (the usual -110 against an even
//   chance is -4.5%)   D down to -8%   F below that.
export const GRADES = [['A+', 3], ['A', 1], ['B', -2.5], ['C', -5], ['D', -8], ['F', -Infinity]];
export const decimal = (o) => (o > 0 ? 1 + o / 100 : 1 + 100 / -o);
export const evOf = (p, odds) => { const o = Number(odds); return p == null || odds == null || odds === '' || !Number.isFinite(o) || Math.abs(o) < 100 || !(p > 0 && p < 1) ? null : (p * decimal(o) - 1) * 100; };
export const gradeOf = (ev) => (ev == null || !Number.isFinite(ev) ? null : { letter: GRADES.find(([, min]) => ev >= min)[0], ev: Math.round(ev * 100) / 100 });
export const grade = (p, odds) => gradeOf(evOf(p, odds));
// A ticket's fair chance: its one leg's, or its legs' multiplied, which only holds when no two legs share a game.
export function ticketChance(legs) {
  if (!legs?.length || legs.some((l) => !(l.p > 0 && l.p < 1))) return null;
  if (legs.length > 1 && new Set(legs.map((l) => l.matchup || l.gid)).size !== legs.length) return null;
  return legs.reduce((x, l) => x * l.p, 1);
}
export const ticketGrade = (t) => grade(ticketChance(t.legs), t.legs.length === 1 ? (t.odds ?? t.legs[0].odds) : t.odds);
// Many tickets as one mark: the average EV, each ticket weighed by its stake.
export function average(tickets) {
  let w = 0, s = 0, n = 0; for (const t of tickets) { const g = ticketGrade(t); if (!g) continue; const k = t.stake > 0 ? t.stake : 1; w += k; s += k * g.ev; n++; }
  return n ? { ...gradeOf(s / w), n } : null;
}
