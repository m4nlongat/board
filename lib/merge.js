// Merge one game's lines from several odds feeds into one line per book.
// Each book line carries `at` = the moment its price was known to be current (seenAt minus the provider's declared delay).
// Per book the most current quote wins, so a delayed fallback (TheRundown, 5 min behind) never overrides a live price,
// and a fresher fallback does override a primary feed that has stalled. Quotes within TIE_MS of each other go to the
// more trusted feed. A feed's quote older than its maxAgeMs is dropped: a dead feed's cache expires instead of
// standing in as a price.
export const TRUST = { '4codds': 5, PinnOdds: 4, SportsGameOdds: 3, Unabated: 2, TheRundown: 1 };
const TIE_MS = 5000;

export function mergeFeeds(results, now = Date.now()) {
  const books = {}; let first = null;
  for (const { feed, res } of results) {
    if (!res || !res.books) continue;
    const maxAge = feed?.maxAgeMs ?? 10 * 60_000;
    let any = false;
    for (const [bk, L] of Object.entries(res.books)) {
      if (!L) continue;
      const seenAt = L.seenAt ?? L.at ?? 0, at = L.at ?? seenAt;
      if (!seenAt || now - seenAt > maxAge) continue;
      any = true;
      const cur = books[bk], rank = TRUST[L.src] || 0;
      if (!cur || at > cur.at + TIE_MS || (Math.abs(at - cur.at) <= TIE_MS && rank > (TRUST[cur.src] || 0))) books[bk] = { ...L, at };
    }
    if (any && !first) first = res;
  }
  if (!first) return null;
  return { home: first.home, away: first.away, books };
}
