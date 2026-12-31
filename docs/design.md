# Design: one look, and what moves

Every page wears the same shell, served from `web/ui/` by `lib/ui.js`.

## The shell
- **Type.** Three files, hosted here (no third-party font requests): Archivo wide for headings and the brand, Geist for
  text, and "Geist Num", a cut of Geist that only holds digits, all the same width. Numbers line up in columns and do not
  shift when they change, without the typewriter look of a monospace font.
- **Colour.** One palette, defined once in `web/ui/ui.css` on `html.ui`, for dark and light. Pages of ours carry the
  `ui` class. The captured boards keep their own colours and take only the bar, headings and effects.
- **The bar.** `ui.nav(page)` renders the same bar on all ten pages: Board, Odds, Edges, My Books, Props, the effects
  switch and the theme button. A gold lamp sits over the tab you are on and slides between tabs as you move.
- **Using it.** A page puts `<!--ui:head-->` in its head and `<!--ui:nav-->` at the top of its body, and its server calls
  `ui.dress(html, page)`. The captured boards get the same through `lib/frontend.js`.

## What moves, and why
An effect has to say something: a number changed, a page changed, a press landed, or something is still working.
Nothing moves for decoration, and with reduced motion (or the Motion switch off) the movement stops.

| Effect | Fires when | Why it is this way |
| --- | --- | --- |
| Cell flash in green, red or blue, rolling digits | A shown price differs from the last one for the same bet | The change is the news. Color says whether it got better, worse, or moved to a new number. |
| Score roll, gold sweep, event banner | A live score changes | Same, for the game itself. |
| Lamp flash on the current tab (.9s) | New data arrives | Shows the page is current without a toast. |
| Lamp glides between tabs (.38s, slight overshoot, desktop) | A tab is chosen | The eye follows where it went. |
| Page rises into place (phone: .12s out, .26s in) or cross-fades (.2s) | Going to another page | Reads as an app screen. The bars stay put. The old page leaves faster than the new one arrives. |
| Theme opens as a circle from the button (.6s) | The theme is switched | Ties the change to the press, and softens a full-screen light and dark flip. |
| Each play on the Live page, and the camera leaning toward a goal | A play happens, or a replay reaches it | The movement is the play: where it started, where it ended, who had it. |
| Goal, Touchdown, Home run in large type (1.5s), rings and sparks | A replay or a live game reaches a score, an interception or a fumble | The moments a fan would call out, and only those. |
| Buttons press in (.97) | A press | Confirms the touch before the network answers. |
| Ping on the live dot, loading shimmer, progress bar, tape on the Odds page | While live, loading, or (tape) while not hovered | The only loops. A test holds this list, so a new loop needs a reason. |

The bars are named for page transitions only while a page is changing. A permanent name stops their glass from
blurring the page underneath.

## The icon
A lamp over a board of prices, one of them lit: the site finds the good one. The lit price is green because green
means value everywhere on the site (red means a loss). It is one drawing, `web/ui/icons/icon.svg`;
`node tools/build-icons.mjs` makes the PNGs. Desktop icons keep the rounded tile. Apple and Android maskable icons are
painted to the edges, with the drawing inside the circle a launcher may cut.

To make a number flash, render it with `data-px="a stable key"` and `data-v="line|odds"` inside a container that
`ui.js` watches. To make a total roll to its new value, add `data-roll`.

## The Odds page is slim
The games are the page, so everything above them is kept to two short rows (`web/board/`).

- **Header.** One row: the sport tabs, what is on the board (games, books, prices, typical hold), when it last changed,
  and the feeds. Between 761px and 1599px wide the feeds fold into one pill of lights, each named on hover, so the row
  never wraps; on a phone they are left out.
- **Spotlights.** Four chips about 46px high: the number, a label, the game. They open the game they are about.
- **Rows.** Each team is one 26px line (`--rh`), so a game is 52px. The model's read is a one-line pill under the game
  that opens when pressed.
- **Move tape.** It sits under the board, not above it.

`.hero` in `board.css` is shared by Props, My Books, News and Performance, so the slim row is `header.hero` and the
plain rule stays as those pages need it; `tests/ui.test.js` holds both.

## On a phone it is an app

Up to 760px wide the site drops the website bar and takes the shape of an app. Wider than that nothing changes: the top bar with the lamp stays, because the sticky bars on Props, News and Edges sit at fixed offsets below it.

- **A title bar on top:** the mark, the name of the page you are on, the theme switch. The page's own headline shrinks to a line of context under it, since the bar already says where you are.
- **A tab bar under the thumb:** Odds, Edges, Props and More, each with a line icon, fixed to the bottom and padded for the home indicator (`env(safe-area-inset-bottom)`). The lamp moves to the active tab and its icon glows.
- **More is a sheet** that rises over the bar with the page dimmed behind it, one row per page with its icon, and the page you are on is lit.
- **Sheets sit above the bar:** the player detail on Props and the panel on Edges rise over it (z-index 55); the toast and the stake bar sit above it.
- **Pressed things press in** (a 3% shrink), taps do not select text or flash, and a page arrives with a short rise while the tab bar stays put (a view transition named `tbb`).
- **Installed to the home screen** it runs standalone, with the theme colour set for dark and light and no pull-down bounce over the bars.

## Type

Three families, each with one job: Archivo Wide for headings and short labels, Geist for words, and Geist Num for digits. Geist Num holds only the ten digits and every one is the same width, so a column of prices lines up and a number that ticks does not shift the text beside it. Anything that is mostly numbers (prices, lines, start times, a game's hold, the live clock and down, the feed ages) is set in it; the letters in that text fall back to Geist.

- **Nothing is under 10px.** The smallest labels (the book under a best price, "from +6.5", the edge under a book's price, the Lean and Strong tags, the sport on a live score) were 9px and 9.5px. `tests/ui.test.js` holds the floor for the odds page, the live line and props.
- **A negative number has a true minus sign**, not a hyphen. The hyphen is 5px wide at the price size and the plus is 7px, so "-115" over "+104" sat ragged; the minus is as wide as the plus. `web/board/board.js` formats every signed number through `sg`, and `mn` fixes the sentences the server writes. Attributes keep the raw numbers. Props already did this.
- **A half-point prop says "At least 1" and "None"** in its best price, not "1+", which ran into the price as "1++150".

## Depth and light

The pages sit under three soft lights (blue, mint, a trace of gold) at the top of the body. Cards carry one
inner highlight and one soft shadow (`--sh-card`, `--sh-in`), floating things a glass edge (`--sh-float`). On a
phone the tab bar is a glass pill that floats over the page, which fades out beneath it. Team marks come from
the leagues' own sites (ESPN's resizer for football, the NHL's dark or light drawing by theme) and are removed
if they fail to load, leaving the abbreviation. A price that beats the fair one is tinted mint before it is
tapped. Quick pick and the price grades are described in `docs/quick-pick.md`.

## Names that two stylesheets can both claim

`board.css` is shared by the Odds page and the classic boards, and its short class names (`.live`, `.dot`, `.up`) are
styled there as labels and lights. A page that reuses one of those names for something else inherits the look and
breaks around it: the Performance record section was once `class="live"`, which made it an inline, upper-case, red
label wider than a phone. Name a section for what it holds (`kept`, `t-sep`), and look at it on a phone before it ships.

On a phone, the game drawer's header puts the date, `Full analysis` and the close button on one line and gives the two
team names their own line under it. Beside the buttons the home team's abbreviation ran underneath `Full analysis`.

## Turning it off
The switch in the bar (saved as `ui.fx`) and the device's reduced-motion setting both stop everything that moves:
flashes become a still tint, and the board of lights becomes a still pattern.

## Move arrows on the Odds page
When the number itself moved, that is the move: a team that went from +3 to +7.5 was bet against, whatever its price
reads at +7.5. Chances at two different numbers do not compare, so the price decides the arrow only at the same number.

## Slow devices

A device that cannot draw the effects smoothly turns them off itself. About a second after a page loads, `web/ui/ui.js` counts frames for a
second and a half while the tab is in view. Fewer than 20 a second sets `html.ux-still`, the same state as the switch, and remembers it for the
visit (`sessionStorage` key `ui.fx.slow`), so the next tab starts calm. Turning the switch on afterwards stores `ui.fx = "on"` and is not measured
again.

Measured on one CPU core with no graphics chip while recording the screen: the Odds page drew 3 to 9 frames a second with effects on and 55 to 61
with them off. On eight cores it holds 48 or more with effects on and they stay on.

## The slip, and the pages around it

Every price is a tap into one bet slip (`web/ui/slip.js`). Pages render a bet with `TB.attr({...})` and the slip handles the click; the Odds board, with thousands of cells, uses a short `data-tap` key instead. The slip re-reads prices from every book, and a parlay is offered only when one book posts every leg and the legs are different games in one sport.

- One meaning per colour: green is value, a win or the main action; red is a loss; gold is the brand and the selected place.
- Book badges, price buttons and the last-ten strip are the same component on every page.
- `/bets` shows only bets the visitor tracked, as a tracker: profit, return, record, a profit line, filters, breakdowns and a calendar (`docs/tracker.md`). Game bets grade from final scores and player bets from the game log (`lib/tracked.js`, `lib/form.js`).
