// NHL totals and puck lines from my model's goals read (lib/sports/nhl-vas.js `goals`): an expected final total, and
// each side's chance to win by two or more. Hockey scores are small counts, so the total is a Poisson count, not a bell
// curve, and a whole-number total can push.
function poisson(mu, k) { let p = Math.exp(-mu); for (let i = 1; i <= k; i++) p *= mu / i; return p; }
// Win / push / lose for over or under a total.
export function totalChance(mu, side, line) {
  if (!(mu > 0) || !Number.isFinite(line) || line < 0) return null;
  let below = 0; const top = Math.ceil(line) - 1; for (let k = 0; k <= top; k++) below += poisson(mu, k);   // P(total < line)
  const push = Number.isInteger(line) ? poisson(mu, line) : 0, over = Math.max(0, 1 - below - push);
  return side === 'over' ? { win: over, push, lose: below } : { win: below, push, lose: over };
}
// Win / lose for a side at the puck line. Only -1.5 and +1.5 are priced: that is the line every book hangs, and the
// by-two chances are what the history can speak to.
export function puckChance(g, side, line) {
  if (g?.home2 == null || g?.away2 == null || Math.abs(line) !== 1.5) return null;
  const mine = side === 'home' ? g.home2 : g.away2, theirs = side === 'home' ? g.away2 : g.home2;
  const win = line < 0 ? mine : 1 - theirs; return { win, push: 0, lose: 1 - win };
}
// The half-goal or whole-goal total nearest the expected one: the number my model would hang.
export const ownTotal = (mu) => (mu > 0 ? Math.round(mu * 2) / 2 : null);
