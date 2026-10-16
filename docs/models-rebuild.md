# Rebuilding the VAS models

**2026-10-16 status.** NFL is refit and live as `nfl-vas-refit-v1` (`lib/sports/nfl-vas.js`): walk-forward EW
ratings (half-life 16, 25 % summer carry, opponent-adjusted, shrunk), projected QB from last game's passer, schedule
context, ridge stage 1 (margin / total) fit on 2017-2025, ridge stage 2 on the gap vs the ESPN opener (2023-25,
n≈517, corr ≈ 0.34). Not yet ported: snap-count personnel features, 2016 "Opening" openers, the key-number
margin distribution. Rolling check 2025 at |move| ≥ 1.0: ~30 bets, CLV EV around 0 (the original fit showed
+1.2 % on 2023-25 opens), so the reads are labelled Provisional/refit and must earn a live record.
NCAAF is refit as `ncaaf-vas-refit-v1` (`lib/sports/ncaaf-vas.js`): sportsdataverse advanced box per team-game 2022-26,
division-shrunk EW ratings (half-life 9, carry 0.7), online market rating from ESPN consensus closes, ridge stage 1,
ridge stage 2 variant A on the ESPN BET/DraftKings opener (n≈2,000, corr ≈ 0.19 spread / 0.29 total). Variant A is
UNPROVEN in the research; variant B (off-consensus opener) needs several books' openers, which the board now records
per game (`hist[gid].opens`), so B can be fit from live captures later. Not ported: QB from player box, preseason
talent / returning production (parquet only), key players. Rolling check 2025 at |move| ≥ 1.0: 23 bets, negative.
NHL is refit as `nhl-vas-refit-v1` (`lib/sports/nhl-vas.js`): MoneyPuck team game logs (xG/goals/shots per 60, 5v5 xG
share) 2021-26, EW opponent-adjusted team vector, rest/back-to-back, ridge-logistic stage 1, ridge stage 2 on the
open→close logit move of the no-vig home probability (ESPN openers 2023-26). Rule: predicted move ≥ 0.08 logit →
DIAMOND, ≥ 0.05 → GOLD. Not ported: goalie history vector, lineups, the shot-map CNN (the board's Goalie Matrix still
shows GSAx). MLB stays OFF until the offseason build (regular-season rule).

Status 2026-10-16. The fitted model files and the Node engines were lost with the original backend:
`nfl/lib/vas-engine.js`, `nfl/lib/vas-data.js`, `data/cache/nfl-vas-model.json`, and the NCAAF / MLB / NHL
equivalents. Nothing under `original/` contains them (the front end only renders their output). No copy was
found on this Mac (no Time Machine destination, no external volume, nothing in iCloud Drive, Desktop, Documents
or Downloads). What survives is the four research write-ups (`docs/research-*.md`), which give the full recipe:
data sources, feature definitions, model family, thresholds, and the holdout proof each rule had to pass.

## Two ways back

1. **Restore (exact).** If the old machine's backup (the `clm` account) or any other copy still holds the
   `nfl-ncaaf` project, copy these back and the models run as they did: `*/lib/vas-engine.js`, `*/lib/vas-data.js`,
   `*/research/data/cache/*-vas-model.json` (the research `data/` folders were git-ignored, so the model JSONs
   only exist on disk or in a backup). Minutes of work once the files are in hand.
2. **Refit (approximate).** Re-implement each pipeline from its write-up in zero-dependency Node, pull the public
   history, refit, and re-run the closing-line proof before shipping. The rules and thresholds stay the same;
   the coefficients will differ slightly, so each model has to pass its own PROVEN criterion again on the
   rolling-origin holdout before it is turned on. Days, not hours, per sport.

## Refit order and what each needs

| Order | Model | Why now | Data (all public, no key) | Production rule to reproduce |
| --- | --- | --- | --- | --- |
| 1 | NFL totals read | In season; most complete write-up; engine spec includes parity notes | nflverse `games.csv` (closes, QBs, rest, roof), `play_by_play_<yr>.csv.gz` 2007-26 (EPA), `snap_counts_<yr>`, ESPN core odds for opens (2014-16 `Opening`, 2023+ book `open` blocks) | stage-1 ridge on EW opponent-adjusted EPA features → stage-2 ridge on open→close move; PROVEN: total predicted move ≥ 1.0; LEAN ≥ 0.75; spreads stay UNPROVEN |
| 2 | NCAAF | In season; variant B is the proven read | sportsdataverse `adv_team_gamelog_{S}.csv`, `cfb_schedule_{S}.csv`, `cfb_team_summaries_{S}.csv`, `player_box_{S}.csv`; ESPN core odds for opens/closes (one request per game) | stage-1 ridge (32 features) + stage-2; variant B needs several books' openers captured live by the app (`crossBook`); PROVEN at read ≥ 1.5 with the timing caveat |
| 3 | NHL | Season just started | MoneyPuck shots + `all_teams.csv`, api-web.nhle.com boxscores, ESPN odds 2021-22+ | open-safe logistic + GBM + MLP stage 1 in research; the Node-portable production version was logistic; rule: predicted move ≥ 0.08 |
| 4 | MLB | Postseason now; rule is regular-season only, needed by Opening Day 2027 | statsapi schedules + boxscores 2018-26 (~20k requests), `/people` handedness, ESPN core odds + teamrankings history | logistic stage 1 → DIAMOND when model vs DraftKings opener gap ≥ 0.30 logit; treat signals as live ~2 h after the opener |

Each refit ships as `lib/sports/<sport>-vas.js` (pure engine) + `lib/sports/<sport>-vas-data.js` (loader + cache under
`DATA_DIR`), with the model JSON committed, a `node --test` parity/synthetic test, and the Proof page's live record
(`engines[k].proofRecord()`) wired so every signal is scored against the close from day one.
