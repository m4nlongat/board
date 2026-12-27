// Every book stays on a board, but the ones pricing this slate come first, so the empty columns sit together at the end
// instead of scattered between books with prices. `bookMaps` is an iterable of per-game { bookKey: prices } objects.
// A book the feeds price that the catalog does not list gets a column under its own id, so no price is ever hidden.
// 'cons' and 'open' are the boards' own consensus and opening lines, not books.
const NOT_BOOKS = new Set(['cons', 'open']);
export const uncataloged = (BOOKS, has) => { const known = new Set(BOOKS.map((b) => b.key)); return [...has].filter((k) => !known.has(k) && !NOT_BOOKS.has(k)).sort().map((k) => ({ key: k, name: k, short: k })); };
export function booksByData(BOOKS, bookMaps) {
  const has = new Set();
  for (const m of bookMaps) for (const [k, L] of Object.entries(m || {})) if (L && typeof L === 'object') has.add(k);
  if (!has.size) return BOOKS;
  return [...BOOKS.filter((b) => has.has(b.key)), ...uncataloged(BOOKS, has), ...BOOKS.filter((b) => !has.has(b.key)).map((b) => ({ ...b, idle: true }))];
}
