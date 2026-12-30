# My Books: pricing spread numbers

`/mybooks` prices every spread number a book posts (NFL, NCAAF) against one distribution of the favorite's final margin, and shows for each number the best of the viewer's books, EV, break-even odds and rank.

## Method

1. **Shape from history.** `lib/margin.js` builds a kernel-weighted distribution of the favorite's margin from past games with a similar closing spread (`lib/catalog/margins-{nfl,ncaaf}.json`: 7485 NFL games 1999-2026, 3153 NCAAF games 2023-2026). Margins pile up on 3, 6, 7, 10, 14, so crossing a key number moves probability far more than a bell curve says.
2. **Anchor.** One exponential tilt parameter (|theta| <= 0.25) is solved so the favorite's chance to cover at the sharp book's own number (Pinnacle, else Circa), given no push, equals that book's Shin no-vig probability (`docs/devig.md`). Market basis anchors on that. My model basis starts from the market's distribution and moves its mean toward the model's projected margin by the weight the backtest earned (below), which is about 1% for the NFL.
3. **Every number.** Win, push and lose probability at any line L read off the same tilted distribution.
4. **EV** = (win*(dec-1) - lose) * 100, percent of stake; a push returns the stake.
5. **Break-even ("min viable odds")**: the price where EV equals the min edge: dec = 1 + (edge/100 + lose) / win. At a 0% edge it is the price below which the number stops being +EV.
6. **Rank** orders the viewer's books by EV among prices clearing the min edge; anything else shows Pass.

## Validation (leave-one-season-out, `tools/margin-study.mjs`)

- NFL, 70,279 anchored predictions: key-number model log loss 0.68277 vs bell curve 0.68483; paired difference -0.00206 [-0.00265, -0.00147].
- NCAAF, n=3148: calibrated, |z| < 0.6 at every offset from the close; difference -0.00097 [-0.00144, -0.00051].
- `tools/verify-mybooks.py` recomputes 3,272 prices independently from raw NFL history: 0 mismatches, worst probability gap 0.00034 (server rounds the model projection to 2 decimals).

## Model backtest (`tools/model-proof.mjs nfl|ncaaf`)

Every prediction is one the model could have made before kickoff: its team ratings are walk-forward, and for each test season the margin ridge is refit on earlier seasons only. Scored against the closing spread and the final margin.

| | NFL 2019-2026 (n=1,824) | NCAAF 2024-2026 (n=2,360) |
|---|---|---|
| RMSE, model vs closing line | 13.007 vs 12.576 | 15.773 vs 15.065 |
| Slope b of (result - close) on (model - close) | 0.010 [-0.163, 0.182] | 0.059 [-0.058, 0.182] |
| Model's side vs the close, every game | 51.3% (needs 52.38%) | 50.4% |
| Model's side, gap of 3+ points | 51.6% | 48.7% |
| Cover log loss at the close, raw model minus market | +0.019 [+0.008, +0.029] | +0.039 [+0.028, +0.050] |
| Same, market nudged by weight b | 0.000 | 0.000 |

Reading: the model is worse than the closing line, its disagreements carry no measurable information (b is indistinguishable from 0, and from small positive values), and betting its side loses to the vig. Used raw it prices covers significantly worse than assuming a coin flip. That is why the model basis uses weight b (clamped to 0-1) written to `lib/catalog/model-proof-{sport}.json`: nudged that way it is no worse than the market, and no better.

Against the ESPN openers (NFL, 700 games, 2024-2026) the model's side at a 2+ point gap won 55.3% [50.1, 60.4], and its gap predicts the open-to-close move (slope 0.21 [0.16, 0.27]). That is suggestive, not proof: the interval includes break-even, the openers are first listings from several books (mean move 1.5 points against a typical 0.5-0.7), and a model that predicts a stale number's correction is not the same as one that beats a price you could have bet. Re-run when more openers are recorded.

Refit the weight with `node tools/model-proof.mjs nfl --write` (and `ncaaf`) after the model or its data changes.

## Caveats

- **Level gap.** On NFL, the anchor at the close says 49.9% and actual was 48.7% (z -1.85). The ~1.1 point gap is the same at every distance from the close, so it is a level, not a shape, and is inherited rather than corrected.
- **My model has no demonstrated edge** (backtest below), so it is priced at its backtested weight, not raw. It is never the default.
- **Spreads only.** Totals and moneyline ladders are not built. NHL and MLB lines are fixed, so there is no ladder.
- **Nevada-only books** (Stations, Boomer's, Wynn, South Point, Westgate) have no prices until the 4codds bridge is connected (`tools/bridge/README.md`). While it runs, 4codds also stands behind SportsGameOdds for every other book: it fills any book or market the primary feed does not have (`lib/merge.js`).
- Pregame games only.

## Rerun

    node tools/build-margins.mjs        # rebuild the snapshots
    node tools/margin-study.mjs nfl     # or ncaaf; --all, --h0, --h1
    node tools/model-proof.mjs nfl      # or ncaaf; --write refreshes the model weight
    python3 tools/verify-mybooks.py     # needs data/nfl-vas/games.csv
    node --test tests/
