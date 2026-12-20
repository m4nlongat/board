# Taking the margin out of Pinnacle's price

A two-way market's implied probabilities add to more than 1 (Miami +633 and Green Bay -917 give 0.1364 + 0.9017 = 1.0381). The excess is the bookmaker's margin. A "fair" price needs the margin removed, and there is no single correct way to do it. The Edges page compares every other book against Pinnacle's fair price, so this choice decides which prices qualify.

## Methods (`lib/devig.js`)
Let q_i be the implied probabilities and T = sum q_i. Each method has one parameter, solved per market so the fair probabilities sum to exactly 1. Nothing is hand-set.

| Method | Fair probability | Parameter |
|---|---|---|
| multiplicative | q_i / T | none |
| additive | q_i - (T-1)/n | none |
| power | q_i^k | k, from sum q_i^k = 1 |
| shin | (sqrt(z^2 + 4(1-z) q_i^2 / T) - z) / (2(1-z)) | z, from sum = 1 |
| odds-ratio | q_i / (q_i + c(1-q_i)) | c, from sum = 1 |

Miami example: multiplicative 13.14%, power (k = 1.1134) 10.88%. A +770 price is +14.3% EV under the first and -5.3% under the second.

## Which one is used
Shin (`DEFAULT_METHOD`). Study: `node tools/devig-study.mjs`, NFL 2006-2026, 5489 games with a result and both closing moneylines.

- Log loss cannot separate the methods; every difference against multiplicative is inside its 95% interval.
- On longshots (+200 or longer, 2458 sides; +400 or longer, 590 sides) Shin and odds-ratio sit closest to what happened (|z| <= 0.22). Power over-corrects mid-range (z up to +0.64). Multiplicative overstates longshots by about one point (z -0.69 to -0.84, not significant).
- So: Shin is the best fit, no method is rejected, and the data cannot prove one correct. That is why a price must also clear zero under every method.

## Qualify rule (`lib/opportunities.js`)
Central EV (Shin) between 0.5% and 15%, and the lowest EV across multiplicative, power, shin and odds-ratio above zero. Each card with a spread of one point or more shows "+X% to +Y% depending on how the margin is removed". Spreads and totals barely move between methods (0.25 points); long moneylines move 11 points.

## Re-checking the method
- `GET /api/calibration` scores every method on this site's own ledger (`data/devig_ledger.json`): the last pregame Pinnacle (else Circa) moneyline pair of each game, settled on the final score. It says "not enough results" until 150 longshot sides have settled, then names the closest method and whether any is rejected (|z| > 2).
- `node tools/devig-study.mjs` reruns the NFL history. Both use `lib/devig-eval.js`.
- `python3 tools/verify-edges.py` recomputes every listed price with independent Python code and checks page totals.

## Limits
- The study is NFL only, with a margin of 2.78% (Pinnacle's is nearer 4%). NHL, NCAAF and MLB are assumed to behave alike until the ledger has enough settled games.
- The ledger only counts games this server saw before kickoff.
