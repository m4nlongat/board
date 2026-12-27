# My model as a book

My model is shown on every tab the way a sportsbook is: it posts a number and a price. It is never treated as a place
to bet.

## What it posts

`modelBook()` in `lib/oddsboard.js` turns the engine's projection into a two-way market:

- **Spread and total:** my model's own number, rounded to the nearest half point (home spread = minus the projected
  margin, total = the projected total), and the price of each side at that number with no margin. The price comes from
  the same normal curve the board already uses for "vs my model" (`sideChance`), with the push taken out on whole numbers.
- **Moneyline:** the win chance as a price with no margin.
- NHL gives a win chance only, so it posts a moneyline and nothing else. MLB has no model.

## What it is never part of

Nobody can bet my model, so it is left out of best price, fair price, hold and arbitrage. A test builds the same game
with and without a projection and asserts those five are identical (`tests/oddsboard.test.js`).

## When it has no number

The page says why, in the engine's own words (`modelWhy()`): still loading after a restart, waiting until both teams
have played their previous game (the way it was tested), not on its schedule, or no model for the sport.

Once a game is live the last pregame number stays on show, dimmed and tagged `pre`. It does not know the score, so no
live price is measured against it.

## Where it shows

| Tab | What you see |
| --- | --- |
| Odds | A pinned "My model" column beside Fair; a gold chip leading the books on phone cards; a pinned row in the game drawer. "Measure against: Market fair / My model" switches every cell's percentage and the Best column. |
| Edges | Each bet carries my model's price for it. The panel shows what my model would need, what the offered price returns on its number, its own number, and its tested record. A "My model agrees" filter and tag; a gold marker on the price strip; a pinned row in "Every book at this number". |
| My Books | A pinned "My model" row in each team's ladder and its posted number in the game header. |
| Props | A pinned "My model" row on game total (number and price) and team points (number only: it has no spread of results for one team). |
| Board (classic) | The existing Model column on NFL, NCAAF and NHL. |

## Guard rails

- **Far off:** more than 15 points of win chance from the sharp market, or more than 15% return against my model, is
  treated as missing news, not value. It is shown and labelled, and never counted as agreeing.
- **Record beside it:** every place my model is compared says whether that market has a tested record
  (`recordOf()`): NHL moneyline and NFL totals do; NFL spreads, NCAAF and everything else do not.
