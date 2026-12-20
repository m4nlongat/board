# My Books: pricing spread numbers

`/mybooks` prices every spread number a book posts (NFL, NCAAF) against one distribution of the favorite's final margin, and shows for each number the best of the viewer's books, EV, break-even odds and rank.

## Method

1. **Shape from history.** `lib/margin.js` builds a kernel-weighted distribution of the favorite's margin from past games with a similar closing spread (`lib/catalog/margins-{nfl,ncaaf}.json`: 7485 NFL games 1999-2026, 3153 NCAAF games 2023-2026). Margins pile up on 3, 6, 7, 10, 14, so crossing a key number moves probability far more than a bell curve says.
2. **Anchor.** One exponential tilt parameter (|theta| <= 0.25) is solved so the favorite's chance to cover at the sharp book's own number (Pinnacle, else Circa), given no push, equals that book's Shin no-vig probability (`docs/devig.md`). Market basis anchors on that; My model basis anchors on the projected margin's mean.
3. **Every number.** Win, push and lose probability at any line L read off the same tilted distribution.
4. **EV** = (win*(dec-1) - lose) * 100, percent of stake; a push returns the stake.
5. **Break-even ("min viable odds")**: the price where EV equals the min edge: dec = 1 + (edge/100 + lose) / win. At a 0% edge it is the price below which the number stops being +EV.
6. **Rank** orders the viewer's books by EV among prices clearing the min edge; anything else shows Pass.

## Validation (leave-one-season-out, `tools/margin-study.mjs`)

- NFL, 70,279 anchored predictions: key-number model log loss 0.68277 vs bell curve 0.68483; paired difference -0.00206 [-0.00265, -0.00147].
- NCAAF, n=3148: calibrated, |z| < 0.6 at every offset from the close; difference -0.00097 [-0.00144, -0.00051].
- `tools/verify-mybooks.py` recomputes 3,272 prices independently from raw NFL history: 0 mismatches, worst probability gap 0.00034 (server rounds the model projection to 2 decimals).

## Caveats

- **Level gap.** On NFL, the anchor at the close says 49.9% and actual was 48.7% (z -1.85). The ~1.1 point gap is the same at every distance from the close, so it is a level, not a shape, and is inherited rather than corrected.
- **My model is unproven.** It is never the default; a chip shows when it is 5+ points from the market.
- **Spreads only.** Totals and moneyline ladders are not built. NHL and MLB lines are fixed, so there is no ladder.
- **Nevada-only books** (Stations, Boomer's, Wynn, South Point, Westgate) have no prices until the 4codds bridge is connected (`tools/bridge/README.md`).
- Pregame games only.

## Rerun

    node tools/build-margins.mjs        # rebuild the snapshots
    node tools/margin-study.mjs nfl     # or ncaaf; --all, --h0, --h1
    python3 tools/verify-mybooks.py     # needs data/nfl-vas/games.csv
    node --test tests/
