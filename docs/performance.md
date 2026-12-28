# Performance pages

`/performance/nfl`, `/performance/ncaaf`, `/performance/nhl`, `/performance/mlb` (under More in the top bar). Each page
answers one question: how did my model do against games that have finished? The grading is in `lib/performance.js`, the
page in `web/performance/`, the data at `/api/performance/<sport>`.

## What is graded

Every number is one the model could have posted before the game. Nothing is simulated and nothing is graded with hindsight.

- **NFL, NCAAF.** Team ratings are built game by game from earlier games only. Each season is scored with weights fitted
  on the seasons before it (walk-forward). Graded: winners picked, my side of the closing spread, my side of the closing
  total, each next to the closing line's own record.
- **NHL.** The win chance the site posts: a fit on recent expected goals, goals, shots, rest and what earlier closing
  prices said about each team, graded walk-forward (each season with a fit on the seasons before it). Until both teams
  have ten games, and in the first season on record, the site posts a goal-difference formula and so does the grade. Shootout winners
  come from the NHL's schedule feed and are cached in `<DATA_DIR>/nhl-shootouts.json`; the moneyline return is held back
  until every shootout has a winner, because leaving them out biases the result against underdogs. Totals and the puck
  line are graded on the current season only (the goals fit never saw it) and only against results: history has no
  closing totals or puck lines.
- **MLB.** No game model, so the page says so and shows the props record only.
- **Player props.** The held-out study in `lib/propcurves.json` (curves fitted on the earlier 60% of games, graded on
  the later 40%): calibration, what a gap between my fair price and a book's price really paid, and which stat types
  leaned one way hard enough to pass every check. Rebuild it with `tools/props-study.mjs`.

## The trust dial

For each market with a closing line: the slope of (result minus closing line) on (my model minus closing line).
0 means the closing line already knew everything my model knows; 1 means my model was fully right where they disagreed;
below 0 means the disagreement pointed the wrong way. It is shown with its 90% range. "When to listen" splits the same
games by how far my model was from the closing line, so a large disagreement can be judged on its own record.

## Reading it

Ranges are 90% ranges. A record whose range includes the 52.4% a standard price needs shows no edge. None of this
promises a profit; a record is what happened, not what will.
