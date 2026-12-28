# Model study: what was changed, and how it was chosen

`node tools/model-study.mjs nhl|nfl|ncaaf [dataDir]` (add `--set '{...}'` to score given settings without searching).

## The rule

Settings are chosen on seasons **before** the current one, walk-forward: every rating sees only earlier games, and each
test season is fitted on the seasons before it. The current season is then scored once with the winner. A change is kept
only if it was chosen that way. Nothing here promises a profit; the closing line is still the better number in every sport.

## What changed

1. **Market memory.** Each team carries a rating learned from the closing lines of its *earlier* games (never the line
   of the game being priced): points for the spread, points for the total, log-odds for the NHL moneyline. Closing lines
   hold news the box score does not (injuries, a new quarterback), so last week's close says something about this week.
   College football already had this for the spread; it now has it for totals, and the NFL and NHL have it too.
2. **Shootouts.** The NHL win fit counted every shootout as a home loss. It now uses the real winner
   (`lib/sports/nhl-shootouts.js`) and leaves a shootout out when the winner is not on record.
3. **Settings.** With market memory carrying long-run team strength, the box-score ratings work better as short-term
   form (shorter half-life) under a stronger penalty. The old settings stay in each engine as `BEFORE`.

## Results on the season never used to choose (2026, through 2026-12-27)

| | before | after | closing line |
|---|---|---|---|
| NHL win chance, log loss (584 games) | 0.6598 | 0.6566 | 0.6551 |
| NHL winners picked | 59.4% | 60.1% | 60.8% |
| NFL spread, average miss (230 games) | 9.43 | 9.33 | 9.23 |
| NFL total, average miss | 11.08 | 11.06 | 10.35 |
| NCAAF spread, average miss (800 games) | 12.27 | 12.25 | 11.66 |
| NCAAF total, average miss | 12.78 | 12.63 | 12.19 |

Side records against the closing line did not move beyond noise (NFL spread 114-109-7 to 116-107-7, NFL total 102-128 to
98-132, NCAAF spread 390-398-12 to 382-406-12). The NFL total is still behind the market this season; it shows no bias,
its disagreements simply pointed the wrong way, and nothing on record (no weather, no injury reports) explains them.

## Tried and not kept

- Tuning the NHL settings without market memory: better on 2024-25, worse on 2026 (0.6605 against 0.6594).
- A season goal-difference feature alone, and a league scoring-level feature for NFL totals: no gain.

## Also checked

The opening-to-closing reads (stage 2) were not hurt: their correlation with the real move rose in every sport
(NHL 2026 0.42 to 0.55, NFL 2026 0.68 to 0.70, NCAAF spread 0.15 to 0.21 and total 0.28 to 0.35).
