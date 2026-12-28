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

## Graded on what the site showed

The record above replays my model over past games. `lib/posted.js` keeps a second record as it happens. Every half
minute it notes the last number my model shows for each game that has not started, next to the market number at that
moment. The note is frozen at the scheduled start, and the result is added when the game ends. The ledger lives in
`DATA_DIR/posted_ledger.json`, so it survives deploys. The page shows it as "Graded on what the site showed", with the
date recording began and how many games have finished. It starts empty: nothing is backfilled.

- NHL: winners picked, the miss score (log loss) against the market price at the time, and the average miss on total goals.
- Football: my side of the market spread and total at kickoff, and the average miss against the market number.
- Hockey games that end after midnight Eastern are settled from the model's history rows.

## Tried and not kept (December 2026)

Both tests fit on seasons before the one scored.

- Stretching my model's numbers. A stretch fitted on earlier seasons did not improve this season: NHL log loss 0.6605
  to 0.6602 (slope 1.01), NFL spread miss 9.33 to 9.38, NCAAF 12.255 to 12.250. The numbers are already neither too
  timid nor too bold.
- A richer NHL total (six rating sums instead of one projection). Best case 0.012 goals a game better, and worse in
  2024. The total stays a straight line on the expected-goals projection, about level with the league average.
