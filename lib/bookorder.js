// Every book stays on a board, but the ones pricing this slate come first, so the empty columns sit together at the end
// instead of scattered between books with prices. `bookMaps` is an iterable of per-game { bookKey: prices } objects.
export function booksByData(BOOKS, bookMaps) {
  const has = new Set();
  for (const m of bookMaps) for (const [k, L] of Object.entries(m || {})) if (L && typeof L === 'object') has.add(k);
  if (!has.size) return BOOKS;
  return [...BOOKS.filter((b) => has.has(b.key)), ...BOOKS.filter((b) => !has.has(b.key)).map((b) => ({ ...b, idle: true }))];
}
