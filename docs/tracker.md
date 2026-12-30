# The Bets page: a tracker

`/bets` is this device's bets as one running account: what they made, what they returned, the record, and a
profit line, for a period you choose. Every number on the page comes from the same small set of functions
(`lib/betstats.js`, served to the page as `/bets/stats.js` and tested in `tests/betstats.test.js`), so the
header, the chart, the filter sheets and the breakdowns cannot disagree.

## What is on it, top to bottom

1. **The period is the title.** Last 7 days, Last 30 days, this month, this year, All time. It is remembered
   on the device. A bet belongs to the day its last game started, not the day it was tracked.
2. **Profit, ROI, Record** (and Risked on a wide screen). ROI is profit over what was risked on bets that won
   or lost. A push or a void risked nothing. An open bet counts only as money at risk.
3. **The profit line.** One point per settled bet, starting at zero. Drag along it, or use the arrow keys, and
   the three numbers show where the account stood after that bet.
4. **A month of days.** Each day is tinted by its profit and shows the amount. A day opens that day's bets. On
   a phone the calendar and the line share one place and the round button swaps them.
5. **Filters.** Leagues, Books, Bet types and Results each open a sheet with every choice that exists in the
   period, how many bets it holds and what it made. Everything above and below follows the filters.
6. **Two tiles**, when any bet has a price grade: the average grade weighed by stake, and the share of graded
   bets taken above the fair price. That share is the price against the fair one when the bet was tracked. It
   is not closing line value, and the page does not call it that.
7. **Bets or Breakdowns.** Bets lists open bets first, then each day with its profit. A row opens in place:
   a parlay's legs outlined by how each finished, risk, return, the grade and why, and the result buttons.
   Breakdowns slices the same bets by league, book, bet type, price grade or price. Leagues, books and types
   run best profit first. Grades run A+ down to F and prices favourite to underdog, because that is the order a
   reader looks for. A row filters the list to its bets.

## Where a row's picture comes from

Team short names and marks are read off the boards when a bet is first listed and kept on the leg, so a settled
bet still shows them after its game has left the boards (`dress` in `lib/tracked.js`). Only links to ESPN's and
the NHL's own image hosts are kept, and nothing is taken from the device. A player bet asks the two rosters for
his picture once (`face` in `lib/form.js`).

## What it does not do

It does not sign in to a sportsbook and import an account. Bets come from Quick pick (`docs/quick-pick.md`)
and from the slip.

## Looking at it with data

The preview and the live site only ever show real tracked bets. To see the page full, run a throwaway copy
that answers `/api/mybets` with sample tickets and passes everything else through; never write samples to a
real log.
