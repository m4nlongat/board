// Merge one game's lines from several odds feeds into one line per book.
// Each book line carries `at` = the moment its price was known to be current (seenAt minus the provider's declared delay).
// Per book the most current quote wins, so a delayed fallback (TheRundown, 5 min behind) never overrides a live price,
// and a fresher fallback does override a primary feed that has stalled. Quotes within TIE_MS of each other go to the
// more trusted feed. A feed's quote older than its maxAgeMs is dropped: a dead feed's cache expires instead of
// standing in as a price.
// 4codds is the exception: it stands behind the primary feeds for every book. Its bridge carries every book's live price,
// but reads the best cell first and a book's own column second, so a book's line from SportsGameOdds (or Pinnacle direct)
// is kept for as long as that feed has the book. 4codds supplies the books they do not have, and replaces a primary's line
// only when it prices everything that line does plus a market it lacks. Against the slower fallbacks it competes on
// freshness like any other feed.
export const TRUST = { PinnOdds: 5, SportsGameOdds: 4, '4codds': 3, Unabated: 2, TheRundown: 1 };
export const BEHIND = { '4codds': new Set(['SportsGameOdds', 'PinnOdds']) };
const TIE_MS = 5000;
const priced = (L) => [!!L.ml?.some((x) => x != null), L.s != null, L.t != null];
// True when line a prices every market line b prices.
export const covers = (a, b) => { const x = priced(a), y = priced(b); return y.every((v, i) => !v || x[i]); };

function beats(L, at, cur) {
  if (!cur) return true;
  if (BEHIND[L.src]?.has(cur.src)) return covers(L, cur) && !covers(cur, L);
  if (BEHIND[cur.src]?.has(L.src)) return covers(L, cur) || !covers(cur, L);
  return at > cur.at + TIE_MS || (Math.abs(at - cur.at) <= TIE_MS && (TRUST[L.src] || 0) > (TRUST[cur.src] || 0));
}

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
      if (beats(L, at, books[bk])) books[bk] = { ...L, at };
    }
    if (any && !first) first = res;
  }
  if (!first) return null;
  return { home: first.home, away: first.away, books };
}
