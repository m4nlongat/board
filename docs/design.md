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
Nothing fires on a timer or at random. Every effect answers a real change in the data, or the pointer.

| Effect | Fires when |
| --- | --- |
| Cell flash: green, red or blue, with rolling digits | A price on screen differs from the last one shown for the same bet. Green is better for the bettor, red worse, blue a new number. |
| Spark to the lamp, ring on the board of lights | The same, when the move is big: a new number, or at least half a point of implied chance. A one-cent wobble gets a quiet tint only. |
| Lamp brightens | A spark lands, or a big change happened off screen. |
| Lights under the pointer, ring from a press, leaning cards | The pointer. |
| Light runs out across the field, headline rises | A page opens. |
| Move tape (Odds) | Shows the biggest moves since each game opened; hidden with fewer than four. |
| Swaying floodlights, travelling border on the arbitrage banner | Always, slowly. |

To make a number flash, render it with `data-px="a stable key"` and `data-v="line|odds"` inside a container that
`ui.js` watches. To make a total roll to its new value, add `data-roll`.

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
