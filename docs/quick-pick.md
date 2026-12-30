# Quick pick: bets from a picture, and a grade for every price

Quick pick is on the Bets page (`/bets`, or `/bets#add` from anywhere). Give it a picture of a slip, or type a
bet, and it finds each pick on the boards, grades the price, and tracks what you keep.

## What happens

1. **The picture is read on the device.** `web/bets/add.js` loads tesseract.js (vendored in `web/ui/ocr/`,
   Apache-2.0, about 7 MB, fetched once on first use and cached for a month). The picture is scaled, turned
   grey, and inverted when it is a dark screenshot. It is never uploaded.
2. **Only the text goes to the server.** `POST /api/slip/read {text}` (`lib/slipread.js`). Typed and pasted
   text take the same road, so a wrong read can be fixed by hand and graded again.
3. **A line becomes a bet only when its team or player is in a game on the boards now.** Teams match by full
   name, nickname, place, or an abbreviation that has its opponent or a number beside it. Players match by full
   name, "J. Burrow", or a surname at the start of a line. Everything else is listed under "Not matched" with
   the reason. Nothing is guessed: a team total, a player with no prices, or a number nowhere near the market
   comes back unread.
4. **Each pick is graded** and shown with the fair price and the best price now. The price, stake and book
   can be changed before tracking. A parlay keeps the one price printed on the ticket.

## The grade

The grade is the price taken against the fair chance with the books' margin removed, as it stands when the bet
is read: `EV = chance x decimal price - 1` (`lib/grade.js`, shared by the server and the pages).

| Grade | EV | Reads as |
| --- | --- | --- |
| A+ | +3% or better | well above the fair price |
| A | +1% to +3% | beats the fair price |
| B | -2.5% to +1% | close to fair, a reduced-margin price |
| C | -5% to -2.5% | the usual book margin (-110 on an even chance is -4.5%) |
| D | -8% to -5% | a poor price |
| F | below -8% | a bad price |

Where the fair chance comes from, in order:

- the market's own number: the sharp book's price with its margin removed (the same fair price the Odds page shows);
- a football spread at another number: the margin history anchored to that price (`lib/mybooks.js` ladder);
- any other number: the median no-margin chance of the books quoting both sides at that number, two or more;
- a player bet: the books' consensus through the fitted curve for that stat (`lib/props.js`, `lib/propmath.js`).

No grade is given when none of these exists, or when the game is in play (the price has moved since the start).
A parlay is graded on its legs' chances multiplied, and only when no two legs share a game.

A grade says how good the price was. It does not say the bet will win, and it is not a record of profit.

## What is stored

Each tracked leg keeps `p`, the fair chance when it was taken (`lib/bets.js`), so the Bets page can show the
grade later, and the stake-weighted average for the period. A slip parlay is stored with `fixed: true` and
pays its printed price unless a leg pushes or is voided. Won, lost and push are settled from final scores and
box scores as before.
