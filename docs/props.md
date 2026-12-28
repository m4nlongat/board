# Player props

`/props` reads every book's player prices for NFL, NCAAF, NHL and MLB and puts them on one scale. Everything it says is fitted and tested on settled games; the numbers live in `lib/propcurves.json`.

## How a price becomes a number

1. **Margin out.** Shin's method on each book's two prices (`lib/devig.js`). Where a book posts only the over, the average margin measured for that stat comes out instead, and the page says so.
2. **One curve per stat** (`lib/propmath.js`). Counts such as catches or strikeouts use a negative binomial; yards use a gamma whose spread grows with the mean, with its own chance of finishing on zero. The market gives the centre, settled games give the width.
3. **One amount per book.** The curve turns "over 61.5 at 48%" into the yards that book expects, so a 58.5 and a 63.5 can be compared.
4. **Average** (`lib/propfair.js`). Geometric mean, one vote each. Each book is judged against the *others*, never against an average it is part of.
5. **Adding up** (`lib/props.js`). Each team's likeliest scorers (8 NFL, 12 NHL, 9 MLB) are summed and turned into team points with the relation measured at the close, next to the game market and my model. A fixed number of names keeps bench depth from moving the sum. Books price too few college scorers for this.
6. **Together.** Results in one game move together. Pairwise links are measured on settled games (same player, teammates, opponents, player and game; by role), and the joint chance is a Gaussian copula: exact for two results, quasi-Monte Carlo for three or more. A pair with no clear link counts as separate.

## The chance a prop hits, and the best price against it

Each row on the page shows the chance as one bar split at the over's share, with a hairline at the coin flip and the
likelier side lit. It is step 4's average read through step 2's curve at the books' line (`P.split`); stats that are
mostly "at least one" (a goal, a touchdown) are read at 0.5. Nothing else goes into it, and no model of ours does.

Beside the bar is the best price at that line (`bestPrice` in `lib/propmath.js`):

- **Which price.** The one with the highest average return if the other books are right, over or under. A book that
  sits far from the rest is never picked.
- **Fair.** The price at which that bet would return nothing on average, from the chance the other books give it. On a
  whole-number line part of the chance is a returned bet, so no fair price is shown.
- **Per $100.** That average return on a $100 stake. Green from +$2.00, grey when negative. It is a comparison with the
  other books, not a proven edge: the table below says how gaps of each size paid on settled games.

The player panel draws the same bar for the line being read, with the share that lands exactly on a whole number, and
the best price for each side at that line. The stand-outs list shows the chance each one hits.

## What settled games say

Later 40% of games, priced by curves fitted on the earlier 60%. Intervals resample whole games.

| | NFL | NCAAF | NHL | MLB |
|---|---|---|---|---|
| Games | 230 | 1,529 | 604 | 1,073 |
| Joint price against multiplying (log loss) | -.0082 [-.0089, -.0072] | -.0177 [-.0194, -.0166] | -.0228 [-.0247, -.0210] | -.0221 [-.0236, -.0215] |
| Books clearly beaten by the average of the others | 5 of 20 | 3 of 12 | 10 of 16 | 10 of 21 (2 clearly better) |
| Team totals explained by scorer prices | 91% | - | 91% | 96% |
| Return on gaps of 2 to 5% | +3.5% [-2.0, 8.9] | +2.5% [-2.8, 6.9] | +.3% [-7.5, 9.3] | +1.0% [-2.2, 3.8] |

- **Gaps between books are not a proven edge at the close.** One of sixteen cells clears zero (NCAAF 5 to 10%, +6.2% [.8, 12.6]), about what chance gives.
- **Rushing yards lean under.** NFL: over 4.1 points less often than priced, under at the best price +6.2% [1.0, 11.6], 1,379 props. NCAAF, separately: 5.0 points, +4.9% [1.9, 9.3], 1,936 props. NFL longest rush under and sacks over also held, in the NFL only.
- The page shows a lean only when |t| is at least 3, both halves of the season agree and the best-price interval is above zero. It is never folded into the fair chance.

## Tried and left out

- Learned weights per book: no better than one vote each.
- Using a player's other props to spot a stale line: no proven help.
- Using the players' sum to forecast the score: no information beyond the closing team total. It is a cross-check.
- A correction per team for the usual gap: NFL error 1.148 to 1.131, not worth the extra moving part.

## Rebuilding

    railway-env node tools/fetch-odds-history.mjs NFL 2026-09-01 2026-12-27
    railway-env node tools/fetch-box-scores.mjs NFL 2026-09-01 2026-12-27
    node tools/props-study.mjs NFL            # refits and rewrites that league's block
    node tools/props-study.mjs --adds NFL     # only the adding-up relation

Per-book open and close prices start around February 2026 in the feed; older seasons cannot be tested this way.
