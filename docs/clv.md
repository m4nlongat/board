# Edges against the closing price

## The live record (lib/receipts.js)
Every edge the Edges page shows is written down the first time it appears: time, book, price, and the sharp book's
no-margin chance at that moment (Pinnacle, else Circa, Shin). Until the game starts the sharp book's latest number is
kept; at the start the receipt is frozen and graded: did the sharp price move toward the bet, and what was the price
worth against the closing number. Results are added when the game ends. Ledger: `DATA_DIR/edge_receipts.json`.

Two lanes, one yardstick:
- **site**: what the Edges page showed.
- **trial**: what the median of six sharp books (pin, circa, novig, prophetx, betonline, bookmaker) would have shown.
  It won on the history below, but the history has no times. It replaces Pinnacle alone only when both lanes have 200
  priced receipts and the gap's 90% range leaves out zero.

Next to each edge the page says what edges of the same size kept: the live figure once a band has 100 priced
receipts, this season's history until then. The Performance page shows the record, the trial and the history.

## The history (tools/clv-study.mjs, summary in lib/clvstudy.json)
SportsGameOdds keeps each book's first and last price for this season (NFL 230 games, NCAAF 1,544, NHL 604, MLB 1,073).
A pick is a book's first price that beats the reference's no-margin opener on the same number; it is graded against
Pinnacle's close (Shin), whatever recipe picked it. Each season is split in half by date: recipes compared on the first
half, scored once on the second. Held-out, strongest 1,763 picks:

| Recipe | Kept at the close | Moved toward |
|---|---|---|
| Pinnacle alone, Shin (live) | +5.35% [4.87, 5.84] | 71.2% |
| Median of the sharp books, Shin | +6.75% [6.14, 7.37] | 70.4% |

By edge size (live recipe): under 1% kept +0.34% [-0.05, +0.73] and lost 4.22% on results, so the minimum edge is now
1% (`MIN_EV` in lib/opportunities.js). 1-2% +1.00%, 2-3% +1.86%, 3-5% +3.20%, 5%+ +8.28%.

**Caveat.** The first price carries no time and books do not open together. A book that opened after the market moved
looks like an edge it never offered, so every absolute figure runs high. The history ranks recipes; the live record
decides.

## Tested and not kept
- **Goalie edge on the NHL win chance** (tools/goalie-study.mjs). MoneyPuck now refuses this machine, so each goalie's
  figure is goals saved above average per 100 even-strength shots from the league's boxscores, games before only. Fit on
  2025 (1,312 games), scored once on 2026 (619): with the real starter the log loss gain is +0.00047 [-0.00045,
  +0.0014]; with the starter guessed before the game (the team's most used goalie in ten games) it is -0.00114
  [-0.00274, +0.00045]. Not added.
- **Weather on NFL totals** (tools/weather-study.mjs). Wind, cold and roof at kickoff from nflverse, fit on earlier
  seasons, scored on 2024-2026 (809 games): my model's total gains -0.031 points [-0.099, +0.037]; the closing total
  -0.017 [-0.092, +0.057]. Not added.

## Fixed
- NHL openers from ESPN (DraftKings) took today's puck-line and total prices, which belong to today's number. When the
  number had moved (DET at NYR: opened 6.5, now 5.5), the opener showed 6.5 at 5.5's prices. Openers now use their own
  prices, and the opening total (missing before) is read.
