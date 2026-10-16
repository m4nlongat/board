# MLB board ("Bing Bong Live") — server API contract

Reconstructed from the surviving front end (`original/frontend/mlb/index.html`, `original/frontend/mlb/js/*.js`, which concatenate byte-for-byte into the shipped bundle `original/frontend/mlb/_b/37c2f07b49d8.js`) and the captured responses in `original/samples/api/mlb/`. Everything below is what the JavaScript reads or sends; nothing is inferred from a data source beyond what the code and samples show. Line numbers refer to `original/frontend/mlb/js/_board__linesboard.js` unless another file is named.

Companion: the bets/portfolio endpoints are only summarised here (section 24); another document covers them in depth.

---

## 0. Conventions

### 0.1 URL resolution

`index.html` sets `<base href="/mlb/">`, so every **relative** URL in the MLB JS (`api/day?date=…`, `api/stream`, `api/odds/849810`, `icons/books/dk.png`, `manifest.webmanifest`) resolves under `/mlb/`. The samples were captured that way (`_index.json` keys are `api/day?date=…` etc., i.e. `/mlb/api/…`).

A second group of calls is written with a **leading slash** and therefore resolves at the **site root**, not under `/mlb/`:

| Absolute path used by the MLB page | Caller | Notes |
|---|---|---|
| `/api/bets`, `/api/bets/:id`, `/api/bets.csv` | `betsApi` in bets.js (4131, 4590, 4608, 4879, 5245, 5258) | Same semantics as `/mlb/api/bets` (which `_board__portfolio.js` calls as `basePath + '/api/bets'` with `basePath = '/mlb'`). |
| `/api/me`, `/api/me/link`, `/api/me/join`, `/api/me/claim` | bets.js 5102, 5287, 5299, 5312 | `api/me/name` (group.js 5543) is **relative** (`/mlb/api/me/name`). |
| `/api/health` | mlbtools.js 6109 (`betsApi('/api/health')` is taken because `betsApi` exists; the relative `api/health` branch is dead code) | Expected shape is the MLB health record (section 16), not the site `/health`. |
| `/api/share` | `_board__portfolio-view.js` 414 | Share-image link. |
| `/api/notifications` | `_board__notifications.js` 64 (module not mounted on MLB; section 20) | |
| `/api/account/me`, `/api/account/preferences` | `_board__foundation.js` 31, 17 | Site-wide account. |
| `/health` | `_board__feeds.js` 48 | Site-wide feed monitor. |
| `/mlb/api/telemetry`, `/mlb/api/bet-links` | `_board__activity.js` 7, `_board__handoff.js` 23/28 (built from `location.pathname.split('/')[1]`) | Sport-prefixed explicitly. |
| `/sw.js`, `/icons/icon-192.png`, `/j/:token`, `/s/:id`, `/?players=…&teams=…` | boot.js 6863, live.js 1253, group.js 5362, portfolio-view 418, live.js 1365 | Root-level static/routes. |

The service worker (`original/frontend/mlb/sw.js`) caches `/`, `/app.css`, `/js/core.js`… — the shell of an older root deployment. The new server must therefore either serve the root-absolute `/api/bets*`, `/api/me*`, `/api/health` as aliases of the MLB ones or rewrite them; see Open questions.

### 0.2 Transport conventions

* All responses are `application/json; charset=utf-8` unless noted. Errors are JSON `{ "error": "<message>" }` with a non-2xx status; the JS shows `d.error || r.status` (live.js 1168, sheets.js 2097, 2181; `betsApi` 4134).
* Timestamps: `start`, `t`, `contact`, `received_at`, `source_observed_at` are ISO-8601 strings with `Z`; `now`, `seenAt`, `feedAt`, `seen`, `at`, `checked_at`, `last_success_at`, `next_refresh_at`, move `t`, spark/hist timestamps are **epoch milliseconds** (numbers). `oddsStamp` (2490) only accepts strings ending in `Z` or `±HH:MM`; anything else is treated as "no source time".
* Dates are `YYYY-MM-DD` strings in the board's local (US) sense; `season` is the 4-digit year taken from `S.date.slice(0,4)`.
* American odds are integers (`-110`, `+125` as `125`); `oddsFmt` prints `+` for positives. Lines are numbers (`-1.5`, `8.5`). `Math.abs(odds) < 100` is treated as "not a price".
* Team ids are MLB Stats API team ids (108–147, 158); player ids are MLB person ids; `pk` is the MLB gamePk.
* Clock: the client computes `S.offset = d.now - Date.now()` from every snapshot/tick and uses `serverNow()` for all freshness math, so `now` must be the server's wall clock in ms.

### 0.3 Vocabulary the server must supply

| Field | Values the JS tests for | Where |
|---|---|---|
| `game.state` | `'Preview'`, `'Live'`, `'Final'` (exact, capitalised). Anything else sorts last (`{Live:0,Preview:1,Final:2}[state] ?? 3`, 1733). `oddsIsPre`: `state === 'Preview' && !isOff(g)`; `oddsIsLive`: `state === 'Live' && !isOff(g) && !/suspend/i.test(detail)`. | 668, 999–1009, 2411, 2443 |
| `game.detail` | Free text from MLB (`'Scheduled'`, `'Game Over'`, `'Final'`, `'In Progress'`, `'Warmup'`, `'Pre-Game'`, `'Delayed…'`, `'Postponed'`, `'Suspended…'`, `'Cancelled'`). Regexes: `/postponed\|cancel/i` → off board (`isOff`), `/suspended/i`, `/delay/i` → "Delayed", `/warmup/i` → "Warming up", `/suspend\|delay\|postpon/i` (mlbhome 5598). Samples: `'Game Over'`, `'Scheduled'`. | 668, 999–1009 |
| `game.half` | `'Top'`/`'Bottom'` in samples; matched by `^t`, `^b`, `^m` (Middle), `^e` (End), case-insensitive. Portfolio also accepts lower-case `top/bottom/middle/mid/end`. `null` before first pitch. | 709, 1007, portfolio.js 74 |
| `event.half`, `pitch.half`, `swing.half`, `log.half`, `ab.half` | lower-case `'top'`/`'bottom'` (compared with `=== 'top'`). | 736, 969, 1298 |
| `event.kind` / `log.kind` | `single`, `double`, `triple`, `home_run`, `field_out`, `grounded_into_double_play`, `strikeout`, `walk`, `intent_walk`, `sac_bunt`… (MLB Stats API eventType). `HIT = {single,double,triple,home_run}`; `kind === 'home_run'` marks HR dots; `.kdot.k-${kind}` CSS class. | 727, 734, 937, 980 |
| `event.label` / `log.event` | MLB event names: `'Home Run'`, `'Single'`, `'Double'`, `'Triple'`, `'Groundout'`, `'Flyout'`, `'Lineout'`, `'Pop Out'`, `'Grounded Into DP'`, `'Strikeout'`, `'Walk'`, `'Bunt Groundout'`. | sample |
| `event.traj` | `fly_ball`, `line_drive`, `ground_ball`, `popup` (mapped to words at 770). | 770 |
| `event.hard` | `'hard'`, `'medium'` seen (not read by the JS). | sample |
| `batter.side` | `'L'`/`'R'` (not read). `player.bats` `'L'`/`'R'`/other → "both". | 2114 |
| `pitch.result` | `'Ball'`, `'Strike'`, `'In Play'` (display only). | sample |
| `ab.pitches[].k` | `'B'`, `'S'`, `'X'` → CSS class `k${k}` (legend Ball/Strike/In play); default `'B'`. | 822, 2203 |
| `quote.freshness` | `FRESH`, `AGING`, `STALE`, `UNVERIFIED`, `SUSPENDED`, `CONFLICTED` (labels 2513). | 2491–2513 |
| `quote.reason_code` | `MISSING_SOURCE_TIMESTAMP`, `SOURCE_QUOTE_STALE`, `MISSING_FROM_SOURCE` seen; client synthesises `SOURCE_TIME_UNAVAILABLE`. | 2505 |
| `quote.market_status` | `'active'` required for actionable; `'suspended'`/`'removed'` → SUSPENDED. | 2496 |
| `quote.timestamp_kind` | `'FEED_DELIVERY'` (sharp feed without a source clock → "Feed quote"). | 2503 |
| `close.evidence_status` | `'SOURCE_TIMESTAMPED'` seen (not read by the JS). | sample |
| `sources[*].state` | `loading`, `ok`, `error`, `waiting`, `idle` → "Checking/Responding/Unavailable/Waiting/Idle". For `sharp`/`owls`: `streamHealthy`, `enabled`, `connection` (`'polling'`/other). | 2795 |
| `refresh.result` | `error`, `partial`, `scheduled`, `historical` (or `null`). | 2779 |
| `moves[].kind` | `steam`, `flip`, `move`. `dir`: `home`, `away`, `over`, `under`. `mkt`: `ml`, `rl`, `t`. | 3224–3243 |
| `vas.reads[].tier` | `'DIAMOND'` (only tier the UI shows); `health.vas.tiers = {diamond:0.3, gold:null}`. | 4038 |
| `bet.status` / `leg.state` | `open`, `won`, `lost`, `push`, `void`. | 4806, portfolio.js 12 |
| `me.role` | `'guest'` vs anything else (= owner). | 5359 |
| `players/today[].status` | `'pitching'` tested; otherwise null. | 1950 |
| `wx.roof` | `'Dome'`, `'Retractable'`, `'Open'`. | 3112, 3375 |
| Books catalogue keys | `cons`, `open` (pseudo-books, never bettable), `circa`, `pin`, `stn`, `boom`, `czr`, `mgm`, `sp`, `wg`, `wynn`, `dk`, `fd`, plus 18 feed-less keys (see 1.9). | 2335–2365 |
| Source tags (`src`/`source`/`market_sources`) | `an`, `an1`, `pin`, `espn`, `vsin`, `owls`, `sharp`, `mixed`. UI names: sharp→"WebSocket API", owls→"Additional Coverage", an→"Action", an1→"Action v1", espn→"ESPN", pin→"Pinnacle", vsin→"VSiN". | 2793 |

### 0.4 Endpoint index

| # | Method | Path (as resolved) | Called from | Purpose |
|---|---|---|---|---|
| 1 | GET | `/mlb/api/day?date=YYYY-MM-DD` | live.js `go`, `loadRecap` | Full day feed (same body as the SSE `snapshot`). |
| 2 | GET (SSE) | `/mlb/api/stream` | live.js `connect`; portfolio.js (other sports) | Live stream. |
| 3 | GET | `/mlb/api/odds?date=YYYY-MM-DD[&refresh=1]` | odds.js `oddsFetchDay` | Odds for a day; `refresh=1` asks the server to re-poll. |
| 4 | GET | `/mlb/api/odds/:pk` | odds.js `oddsLoadHist` | One game: odds + price history + reference + injuries. |
| 5 | GET | `/mlb/api/game/:pk` | sheets.js `refreshGameSheet` | Game sheet: game, current at-bat, PA log, win probability. |
| 6 | GET | `/mlb/api/players/today?ids=1,2,3` | live.js `refreshFollowing`, sheets.js `openImport` | Followed players' day. |
| 7 | GET | `/mlb/api/player/:id?season=YYYY` | sheets.js `openPlayer` | Player sheet. |
| 8 | GET | `/mlb/api/player/:id/hr-video?season=YYYY` | live.js `latestClip` | Player's latest HR clip. |
| 9 | GET | `/mlb/api/leaders?season=YYYY` | views.js `seasonHTML` | Season leaders. |
| 10 | GET | `/mlb/api/teams` | live.js `loadTeams` | Team list. |
| 11 | GET | `/mlb/api/matchup?b=<batterId>&p=<pitcherId>` | sheets.js `fillMatchup` | Career batter-vs-pitcher line. |
| 12 | GET | `/mlb/api/vas`, `/mlb/api/vas?date=YYYY-MM-DD` | vas.js | Model reads (feeds the Model column). |
| 13 | GET | `/mlb/api/keys` | odds.js `oddsLoadKeys` | Last season's margin/total/run distributions. |
| 14 | GET/POST/DELETE | `/mlb/api/manual`, `?pk=`, `?pk=&book=` | odds.js | Numbers typed in at a window (private). |
| 15 | GET | `/mlb/api/lan` | live.js `shareBase`, sheets.js `openPhone` | LAN URLs for the QR code. |
| 16 | GET | `/api/health` (and `/mlb/api/health`) | mlbtools.js | Server health for the Tools card. |
| 17 | GET/POST | `/api/me`, `/api/me/link`, `/api/me/join`, `/api/me/claim`, `/mlb/api/me/name` | bets.js, group.js | Identity, device linking, display name. |
| 18 | GET/POST/DELETE | `/mlb/api/group`, `/mlb/api/group/:uid`, `/mlb/api/invites`, `/mlb/api/invites/:id` | group.js | Owner's group and share links. |
| 19 | POST | `/api/share` | portfolio-view | Share-card link. |
| 20 | GET/POST/PATCH/DELETE | `/api/notifications` | notifications.js (not mounted on MLB) | Push alert settings. |
| 21 | POST | `/mlb/api/telemetry` | activity.js | Activity batches (fire-and-forget). |
| 22 | GET/POST | `/mlb/api/bet-links` | handoff.js | Deep links into sportsbooks. |
| 23 | GET (navigation) | `/mlb/api/betmgm/go?g=&m=&s=` | odds.js 3053 | BetMGM prefilled slip redirect. |
| 24 | GET/POST/PATCH/DELETE | `/api/bets`, `/api/bets/:id`, `/api/bets.csv`, `/mlb/api/bets`, `/mlb/api/bets.csv` | bets.js, portfolio | Bet log (summary here). |
| 25 | GET/POST | `/api/account/me`, `/api/account/preferences`, `/health` | foundation.js, feeds.js | Site-wide. |
| 26 | GET | `/mlb/`, `/mlb/_b/*`, `/mlb/icons/*`, `/mlb/icons/books/*.png`, `/mlb/manifest.webmanifest`, `/sw.js`, `/icons/icon-192.png`, `/j/:token`, `/s/:id` | HTML, JS | Static and link routes. |

---

## 1. `GET api/day?date=YYYY-MM-DD` — the day feed

**Params**: `date` (required, `YYYY-MM-DD`). Sample: `api_day_date_2026-10-15.json` (today), `api_day_date_2026-10-16.json` (tomorrow, `today:false`).

**How the UI uses it**
* `go(date)` (1148) fetches it when the user picks a day, or for today when `date === S.today` (re-sync). `loadSnapshot(d)` (1049) replaces all state: `S.games` (Map by `pk`), `S.events` (Map by `id`), `S.pending`, `S.atbats` (Map by `Number(pk)`), `S.pitches`, `S.swings`, `S.feedMs`, `S.offset = d.now - Date.now()`, `S.me = d.me`, and, if `d.today`, `S.today = d.date` and the alert trackers (`trackToday`).
* `loadRecap()` (1194) walks back up to 5 days (`shiftDay(S.today,-1..-5)`) until a day with `events[].isHR` exists, to fill the hero before today's first homer. Non-OK responses are skipped.
* `?date=` on the page URL is read at boot (6868) and written back (`url.searchParams.set('date', S.date)` unless today).
* `loadSnapshot` does not read `d.odds` or `d.bets`: the odds board and bet log take today's data from the SSE `snapshot` (re-dispatched as the DOM event `bbl:snapshot` → `oddsLoad(d.odds)`, `betsSetList(d.bets)`) and other days' odds from `api/odds?date=` (section 3). `odds`/`bets` must still be present because the SSE `snapshot` payload **is** this same object (section 2).
* Error: non-OK → toast `Couldn't load <day>. <error>`; the JSON `error` field is used when present.

### 1.1 Top level

| Field | Type | Meaning | Example | Null tolerance |
|---|---|---|---|---|
| `me` | object | Who the viewer is on this board (section 1.11). | `{"role":"guest","name":"","named":false,"owner":"","shared":true}` | Optional: `if (d.me) S.me = d.me`; default is owner/`shared:false`. |
| `date` | string | The day served. | `"2026-10-15"` | Required. Compared to `S.date`, written to the URL. |
| `today` | boolean | Whether `date` is the server's current board day. | `true` | Required (`S.isToday = !!d.today`). |
| `now` | number (ms) | Server clock. | `1792125464411` | Required (`S.offset`). |
| `feedMs` | number (ms) | Live polling cadence shown in the footer ("every 2 seconds") and used as `S.feedMs`. | `2000` | Optional (`d.feedMs \|\| S.feedMs`). |
| `games` | Game[] | Every game on the day (section 1.2). | | Required array (`d.games.map`). May be empty. |
| `events` | Event[] | Balls in play with Statcast (section 1.3). | | Required array (may be empty). |
| `pitches` | Pitch[] | Fastest pitches of the day, sorted by `mph` desc (section 1.4). | | Optional (`d.pitches \|\| []`). |
| `swings` | Swing[] | Fastest swings, sorted by `mph` desc (section 1.5). | | Optional. |
| `pending` | Pending[] | Balls in the air awaiting a ruling (section 1.6). | `[]` | Optional. |
| `atbats` | object `{ "<pk>": AtBat }` | Current plate appearance per live game (section 1.7). | `{}` | Optional; keys are coerced with `Number(pk)`. |
| `odds` | OddsDay | Odds for the day (section 1.8). Same object as `api/odds?date=` minus `date`/`now`. | | Required for the SSE snapshot (`if (!d?.odds) return` in odds.js 2613 → board stays empty). |
| `bets` | Bet[] | The viewer's bets (section 24). | `[]` | Optional; if absent and bets not loaded, client calls `/api/bets`. |

### 1.2 Game

Sample (final): `{"pk":849818,"start":"2026-10-15T17:00:00Z","state":"Final","detail":"Game Over","away":{…},"home":{…},"inning":9,"half":"Top","outs":3,"venue":{…},"feedAt":1792093164935,"wp":96.3,"logN":61,"wpN":61}`. Pre-game: `"state":"Preview","detail":"Scheduled","inning":null,"half":null,"outs":null,"feedAt":0,"wp":null,"logN":0,"wpN":0`, scores/hits `null`.

| Field | Type | Meaning | Example | Null tolerance / JS use |
|---|---|---|---|---|
| `pk` | number | MLB gamePk; Map key everywhere; `data-game`/`data-odds-open` attribute. | `849818` | Required. |
| `start` | string ISO | First pitch (UTC). Sorting, "First pitch 10:00 AM", `Date.parse`. | `"2026-10-15T17:00:00Z"` | Required. |
| `state` | string | `'Preview'` / `'Live'` / `'Final'`. | `"Final"` | Required. |
| `detail` | string | MLB detailed state; regex-tested (0.3). | `"Game Over"` | `g.detail \|\| ''` everywhere → may be null. |
| `away`, `home` | Team | See below. | | Required objects (`g.away.score`, `g.home.abbr` read unguarded). |
| `away.id`/`home.id` | number | Team id (logos `https://www.mlbstatic.com/team-logos/{id}.svg`, follow toggles, team colours `TC[id]`). | `139` | Required. |
| `.abbr` | string | 2–3 letter code. | `"TB"` | Required (displayed raw). |
| `.name` | string | Nickname. | `"Rays"` | `g.away.name \|\| g.away.abbr`. |
| `.full` | string | Full name. | `"Tampa Bay Rays"` | Not read. |
| `.score` | number\|null | Runs. `null` pre-game. `isOff` treats `state==='Final' && away.score == null` as postponed/cancelled. | `2` | Nullable (`?? 0` in several places). |
| `.hits` | number\|null | Hits. | `3` | Not read. |
| `.record` | string | W-L. | `"1-1"` | Not read. |
| `inning` | number\|null | Current/last inning. `Final · 10` when `> 9`. | `9` | Nullable. |
| `half` | string\|null | `'Top'`/`'Bottom'`(/`Middle`/`End`). | `"Top"` | Nullable. |
| `outs` | number\|null | 0–3. `outs >= 3` with Top/Bottom renders "Mid N"/"End N". | `3` | Nullable (`?? 0`). |
| `venue.id` | number | | `5` | Not read. |
| `venue.name` | string | Shown on game cards / sheets. | `"Progressive Field"` | `g.venue?.name \|\| ''`. |
| `venue.field` | object | Wall distances for `wallFn` (857): `leftLine`, `left?`, `leftCenter`, `center`, `rightCenter`, `right?`, `rightLine` (feet); `capacity`, `turfType`, `roofType` not read. Defaults 330/400 when missing. | `{"capacity":34830,"turfType":"Grass","roofType":"Open","leftLine":325,"left":370,"leftCenter":410,"center":405,"rightCenter":375,"rightLine":325}` | Whole object optional (`g?.venue?.field`). |
| `feedAt` | number (ms) | Last time this game's feed was read; drives "updated Ns ago" and the stale pill (`age > 20` s). | `1792093164935` | `g.feedAt \|\| 0`. |
| `wp` | number\|null | Home win probability 0–100 after the last PA (`wp >= 50 ? home : away`). | `96.3` | Nullable (`g.wp != null`). |
| `logN` | number | Number of PA log rows available from `api/game/:pk`. When a `game` SSE event changes `logN`/`wpN`/`state` vs the open sheet, the sheet re-fetches. | `61` | Compared with `??0`. |
| `wpN` | number | Length of the `wp` series in `api/game/:pk`. | `61` | Same. |

### 1.3 Event (ball in play / hit / home run)

Sample HR: see `api_day_date_2026-10-15.json` events[…] with `"kind":"home_run"`. All 46 sample events carry every field except `video` (11 of 46) and `bat` (42 of 46); `seasonHR` is `null` on non-HRs.

| Field | Type | Meaning | Example | Null tolerance / JS use |
|---|---|---|---|---|
| `id` | string | Statcast playId GUID; Map key; `data-open`; Savant link `https://baseballsavant.mlb.com/sporty-videos?playId=<id>`; `hr-video.playId === e.id` marks the clip as this play's own. | `"54779f7a-9dd9-31c4-8773-12d717549763"` | Required. |
| `pk` | number | Game. | `849818` | Required (`game(e.pk)`). |
| `ab` | number | At-bat index in the game (matches `log[].ab`, `wp[].ab`). | `34` | Required for log linking. |
| `t` | string ISO | Play end / event time; sorting (`byTime`), "12 min ago", clock label. | `"2026-10-15T18:32:35.540Z"` | `Date.parse(b.t \|\| 0) \|\| b.seenAt`. |
| `contact` | string ISO | Bat-on-ball time; "on screen Ns after contact" = `(seenAt - contact)/1000` when `live`, 0–300 s. | `"2026-10-15T18:32:24.281Z"` | Optional (falls back to `t`). |
| `inning` | number | | `5` | Required for labels. |
| `half` | string | `'top'`/`'bottom'` lower-case. | `"bottom"` | Required. |
| `kind` | string | eventType (0.3). | `"home_run"` | Required (`HIT[e.kind] \|\| e.label`). |
| `label` | string | Human event name. | `"Home Run"` | Fallback label. |
| `desc` | string | Play description (quoted in the sheet). | `"Petey Halpin homers (1) on a fly ball…"` | Required (`e.desc`). |
| `rbi` | number | RBIs; `rbi === 4` or `grandSlam` → "Grand slam", `> 1` → "N-run homer". | `2` | `e.rbi \|\| 0`. |
| `score` | `{away, home}` | Score **after** the play (`scoreStory` subtracts `rbi`). | `{"away":2,"home":3}` | Optional (`e.score?.away`). |
| `batter` | `{id, name, side}` | Headshot `https://img.mlbstatic.com/mlb-photos/.../people/{id}/headshot/67/current`. | `{"id":690984,"name":"Petey Halpin","side":"L"}` | `id`, `name` required. |
| `pitcher` | `{id, name}` | | `{"id":643377,"name":"Griffin Jax"}` | `e.pitcher?.name`. |
| `team` | `{id, abbr}` | Batting team (`TC[team.id]` colour dot, follow check). | `{"id":114,"abbr":"CLE"}` | Required. |
| `opp` | `{id, abbr}` | Fielding team. | `{"id":139,"abbr":"TB"}` | Required (`e.opp.abbr`). |
| `ev` | number | Exit velocity mph. | `105` | Nullable (`e.ev ?? '—'`). |
| `la` | number | Launch angle degrees. | `26` | Nullable (`e.la != null`). |
| `dist` | number | Projected distance ft. | `385` | Nullable. |
| `traj` | string | `fly_ball`/`line_drive`/`ground_ball`/`popup`. | `"fly_ball"` | Optional. |
| `hard` | string | Hit hardness. | `"medium"` | Not read. |
| `cx`, `cy` | number | Statcast hit coordinates (`hc_x`, `hc_y`); spray angle = `atan2(cx-125.42, 198.27-cy)`. | `192.81`, `58.12` | Nullable (`e.cx == null` → no field drawing). |
| `isHit` | boolean | | `true` | Required (`filter(e => e.isHit)`). |
| `isHR` | boolean | Drives the homer lists, alerts and badge. | `true` | Required. |
| `seasonHR` | number\|null | Batter's season HR count after this one ("No. 1 this season"). | `1` | Nullable. |
| `grandSlam`, `inside`, `walkoff` | boolean | Grand slam / inside-the-park / walk-off. | `false` | Optional (falsy default). |
| `seenAt` | number (ms) | When the server first saw the play. | `1792089153009` | Used for latency and sort fallback. |
| `live` | boolean | Seen while the game was live (vs. backfilled). Only `live` HRs trigger alerts; "…" placeholders for `parks` only when `S.isToday && e.live`. | `true` | Optional. |
| `wp` | `{after, added}` | Win-probability after the play (0–100) and the delta for the batting team. | `{"after":70.8,"added":23.7}` | Optional (`e.wp ?`). |
| `barrel` | boolean\|null | Statcast barrel. `null` → "—". | `true` | Nullable. |
| `pitchMph`, `pitchName` | number, string | The pitch hit. | `95.9`, `"Sinker"` | Optional. |
| `xba` | number 0–1 | Expected BA (`.900` shown as `.900`, "A hit 90% of the time"). | `0.9` | Nullable. |
| `bat` | number | Bat speed mph. | `69.8` | Optional (missing on 4 of 46). |
| `parks` | number 0–30\|null | Ballparks where it would be a HR. | `26` | Nullable → "…" (live today) or "—"/"parks soon". |
| `video` | `{mp4, thumb, title, dur}` | MLB clip. `dur` is `"HH:MM:SS"` (`00:00:27` → "27"). | `{"mp4":"https://mlb-cuts-diamond.mlb.com/…mp4","thumb":"https://img.mlbstatic.com/…jpg","title":"Petey Halpin's two-run homer","dur":"00:00:27"}` | Optional; absent until MLB posts it (10–20 min). When it arrives the `event` SSE message re-sends the whole event. |

### 1.4 Pitch (fastest pitches board)

| Field | Type | Example | Use |
|---|---|---|---|
| `id` | string | `"54b9eafb-…"` | key only |
| `pk` | number | `849818` | |
| `inning`, `half` | number, string | `6`, `"top"` | |
| `mph` | number | `101` | Value and bar (`(mph-94)/(top-94)`); list must be sorted desc (the first row is the scale max). |
| `type` | string | `"4-Seam Fastball"` | Row subtitle. |
| `pitcher` | `{id,name}` | | Headshot + name. |
| `batter` | `{id,name}` | | "to <batter>". |
| `team` | string abbr | `"CLE"` | Pitching team abbreviation (string, not object). |
| `result` | string | `"In Play"` / `"Strike"` / `"Ball"` | Not read. |

### 1.5 Swing (fastest swings board)

| Field | Type | Example | Use |
|---|---|---|---|
| `id`, `pk`, `inning`, `half` | | | |
| `mph` | number | `85.2` | Bat speed; sorted desc; bar `(mph-70)/(top-70)`. |
| `batter` | `{id,name}` | | `data-player` opens the player sheet. |
| `team` | string abbr | `"MIL"` | |
| `result` | string | `"Groundout"` | Subtitle. |
| `ev` | number\|null | `104.9` | Nullable (7 of 15 null). |

### 1.6 Pending (ball in the air, no ruling yet)

Empty in all samples; the shape is what `verdict()` (989), `airHTML()` (1569) and `onPending()` (1292) read:

| Field | Type | Use |
|---|---|---|
| `id` | string | Key; matched against `T.hr` so a pending play already known as an event is ignored. |
| `pk` | number | `game(b.pk).venue.field` for the wall distance. |
| `batter` `{id,name}`, `team` `{abbr}`, `opp` `{abbr}` | | Card text. |
| `inning`, `half` | | `inningLabel`. |
| `dist`, `ev`, `la`, `cx`, `cy`, `traj` | numbers/string | Verdict: `dist >= wall+5` → "Looks gone" (k=3, toast + alert), `>= wall-25` → "Could be gone", `dist >= 320 && traj !== 'ground_ball'` → "Deep drive", `ev >= 105` → "Rocket". |

### 1.7 AtBat (`atbats[pk]`, also the `atbat` SSE payload and `api/game/:pk`.`ab`)

Not present in the samples (both games final). Fields read by `abCard` (1755), `atBatNowHTML` (2189), `story` (780), `liveStatus` (1016), `upToBat` (1299), `zoneSVG` (809):

| Field | Type | Use |
|---|---|---|
| `ab` | number | PA index (notification tag `ab-${pk}-${ab.ab}`). |
| `inning`, `half` | number, string (`'top'`/`'bottom'`) | Labels; `ab.half === 'top'` picks the batting side for the score story. |
| `outs`, `balls`, `strikes` | number | Count lights (`strikes` clamped to 2). |
| `bases` | `{first, second, third}` truthy flags | Diamond. |
| `score` | `{away, home}` | Story text. |
| `team`, `opp` | `{abbr}` | "MIL vs LAD". |
| `batter` | `{id, name, today, season}` | `today` is a string line like `"1-for-2"` (`${b.today} today` / "First time up"); `season` `{avg, hr, ops}` strings/numbers. |
| `pitcher` | `{id, name, pitches, season}` | `pitches` = pitch count so far; `season.era` string. |
| `pitches` | array | Each `{n, type, mph, call, count, px, pz, top, bot, k}`: `n` sequence number, `type` pitch name, `mph`, `call` MLB description (`" (Blocked)"` stripped), `count` like `"1-2"`, `px`/`pz` plate location ft (filtered when null), `top`/`bot` strike-zone bounds ft (averaged; defaults 3.4/1.6), `k` `'B'\|'S'\|'X'`. Last element is "last pitch". |
| `result` | `{event, desc}`\|absent | Set once the PA has a result but the next batter has not stepped in; shows "<event>." and stops `fillMatchup`. |
| `onDeck`, `inHole` | `{id, name}` | Optional. |

### 1.8 OddsDay (`day.odds`; identical to `api/odds?date=` minus `date`/`now`)

| Field | Type | Meaning | Null tolerance / JS use |
|---|---|---|---|
| `games` | object `{ "<pk>": GameOdds }` (array also accepted) | Per-game odds (section 1.10). | `Object.values(d.games \|\| {})`; each needs `pk`. |
| `books` | Book[] | The book catalogue (1.9). Order = display order of columns. | `oddsSetBooks` ignores empty/non-array (falls back to the built-in 11). |
| `moves` | Move[] | Day-level line moves (1.12), merged into `ODDS.moves` by `id`. | Optional. |
| `sources` | object `{ tag: SourceStatus }` | Feed status for the "Feed coverage" panel (1.13). | Optional; stored per date when any of `sources/coverage/refresh` present. |
| `coverage` | Coverage | Quote coverage counts (1.14). Only `coverage.missing.length` is displayed. | Optional. |
| `refresh` | Refresh | Owner "Refresh odds" button state (1.15). | Optional. |
| `next` | `{date, games, priced}`\|null | Tomorrow's slate (only on today's odds). `'next' in d` → `ODDS.next = d.next \|\| null`. | Optional; omitted on non-today days (sample 10-16 has none). |

### 1.9 Book (catalogue entry)

`[{"key":"cons","name":"Market consensus","short":"Market","nv":false,"sharp":false,"feed":true,"site":null,"ios":null}, …]` — 31 entries in the samples: `cons, open, circa, pin, stn, boom, czr, mgm, sp, wg, wynn, dk, fd, ps3838, bet365, betonline, hardrock, betr, bovada, novig, 1xbet, betrivers, betus, bet105, bookmaker, lowvig, mybookie, stake, thescore, thunderpick, versus`.

| Field | Type | Meaning | Use |
|---|---|---|---|
| `key` | string | Book id used as the key in `games[pk].books`, `f5`, `live`, `hist.b`, `manual`, bets `book`. | Required. |
| `name` | string | Full name ("Circa Sports"). | `oddsBookFull`, `betsBookFull`. |
| `short` | string | Column label ("Circa", "S. Point"). | `oddsBookName`; `code` = client constant or `short.slice(0,4).toUpperCase()`. |
| `nv` | boolean | Nevada book → type "NV", counter-number chips, Nevada links section. | |
| `sharp` | boolean | Sharp book → "S" marker, type "Sharp", counter chips. | |
| `feed` | boolean | Has a live feed ("Live on the board" vs "Counter numbers" tag in Where to bet). | |
| `site`, `ios` | string\|null | Website / App Store URL for "Open <book>" and "Get the app". | Nullable. |

`cons` and `open` are pseudo-books: never bettable (`ODDS_NOT_BETTABLE`), excluded from best-price and column lists, labelled "Market"/"Open" ("Market consensus"/"Opening line"; `close` → "Close" in bets).

### 1.10 GameOdds (`odds.games[pk]`, `api/odds/:pk`.`odds`, and the `odds` SSE payload)

```
{ pk, books: {bookKey: Line}, open: OpenLine, close: CloseLine|null, moves: Move[], spark: {ml: [[t,homeOdds]…], t: [[t,line]…]},
  splits: {ml: Split|null, rl: Split|null, t: Split|null}, wx: Weather|null, f5: {bookKey: Line}, tt: {away: TeamTotal, home: TeamTotal},
  at: ms, live: {bookKey: Line}, live_max_age_ms: 50000 }
```

| Field | Type | Meaning | Null tolerance / JS use |
|---|---|---|---|
| `pk` | number | Required (`O.pk == null` → ignored). | |
| `books` | `{key: Line}` | Full-game lines per book; **must include `cons`** for the market column (`oddsMarket`: `cons` → else `pin` → else `circa` → else first bettable). `books.open` may duplicate `open`. | `O?.books \|\| {}`. |
| `open` | Line-lite `{ml, rl, t, seen, src}` | Opening line (`O.open \|\| O.books.open`). | Nullable → no "Open → now" movement text. |
| `close` | CloseLine\|null | Market line frozen at first pitch: Line + `quote_meta`, `seen`, `src`, `source_observed_at`, `evidence_status`, `book` (which book it came from, e.g. `"circa"`), `at` (ms frozen), `actionable`. Used for in-play/final displays ("Close"), live-chance model (`betsLiveDist`), `mlbHomeHeroLive` (`close.at` decides whether a newer market price is "live"). | `null` before first pitch (sample 10-16). |
| `moves` | Move[] | This game's moves (merged into `ODDS.moves`). | Optional. |
| `spark.ml` | `[[t, homeOdds]…]` | Home moneyline over time for the sparkline (needs ≥2 points). | Optional. |
| `spark.t` | `[[t, totalLine]…]` | Not drawn by the current code (only `spark.ml`). | Optional. |
| `splits` | `{ml,rl,t}` of `{tix, money}` | Public betting percentages, **home-first / over-first** (0–100). The board flips team markets to away-first (`100 - x`). Signals: tickets ≥60/≤40 vs price movement ≥10¢, money−tix ≥12. | Each market nullable (`"rl": null` in sample). |
| `wx` | Weather | `{temp (°F), wind (mph), gust, dir ("E"), pop (% rain), roof ("Open"/"Dome"/"Retractable"), src ("Open-Meteo"), at}`. Shown pre-game only; `wind >= 18` → hot, `>= 12` → row extra, `roof === 'Dome'` → "Dome". | Nullable. |
| `f5` | `{key: Line}` | First-five-innings lines per book, same Line shape (`ml`, `rl` with ±0.5, `t` ~4.5). `f5.open` is the F5 opener (used in the wide table's Open column for `mkt === 'f5'`). | Optional (`O?.f5 \|\| {}`). |
| `tt` | `{away:{pts,over,under}, home:{…}}` | Team totals: `pts` line, `over`/`under` American odds. | Optional; each side needs `pts != null`. |
| `at` | number (ms) | When this odds object was built; `oddsHistAppend` stamps appended history points with it (ignored if `<= 0` or in the future). | Required for live history append. |
| `live` | `{key: Line}` | In-play quotes per book (same Line shape with `is_live:true` and `quote_meta[*][*].is_live:true`). `{}` when none. | `O?.live \|\| {}`. |
| `live_max_age_ms` | number | Informational (50000 in samples); the client uses each quote's own `max_age_ms`. | Not read. |

#### Line (per-book line object; `books[k]`, `f5[k]`, `live[k]`, `close`, `hist.open`, `hist.close`)

Sample (`books.circa`): `{"ml":[-144,134],"rl":{"line":-1.5,"odds":[143,-163]},"t":{"line":7.5,"odds":[-125,105]},"market_sources":{"ml":"vsin","rl":"vsin","t":"vsin"},"seen":1792107670766,"src":"vsin","source":"vsin","is_live":false,"received_at":"2026-10-15T23:41:10.766Z","source_observed_at":"2026-10-15T23:40:00.000Z","freshness":"STALE","reason_code":"SOURCE_QUOTE_STALE","actionable":false,"fresh_for_ms":300000,"max_age_ms":600000,"quote_meta":{…}}`

| Field | Type | Meaning / orientation | Null tolerance / JS use |
|---|---|---|---|
| `ml` | `[home, away]` American ints | Moneyline. `oddsSide(L,'ml','home') = ml[0]`, `'away' = ml[1]`. | Nullable entries → side returns null. |
| `rl` | `{line, odds:[home, away]}` | Run line stored **from the home side**: `line` is the home number (−1.5 = home favoured); the away side is `-line` with `odds[1]`. | `rl` or `rl.line == null` → no run line. |
| `t` | `{line, odds:[over, under]}` | Total; `odds[0]` over, `odds[1]` under. | `t.line == null` → none. |
| `quote_meta` | `{ml:{home,away}, rl:{home,away}, t:{over,under}}` of Quote | Per-selection evidence (below). **Required for any price to be actionable**: without it `oddsQuote` returns `UNVERIFIED`. | Optional for recorded/pseudo lines. |
| `market_sources` | `{ml, rl, t}` → source tag | Fallback source label per market. | Optional. |
| `seen` | number (ms) | When the line was last seen; "N min old" in the sheet table (>5 min), `oddsAgeMin`; manual numbers compare `seen` to decide precedence. | Nullable. |
| `src`, `source` | string | Source tag (`vsin`, `an`, `pin`, `sharp`, `mixed`, `an1`). | Optional. |
| `is_live` | boolean | `false` for pregame books, `true` for `live` entries. `betsQuote` refuses pregame prefill when `L.is_live === true`; `oddsLiveQuote` needs `L.is_live === true`. | Should be present. |
| `received_at`, `source_observed_at` | ISO\|null | Line-level copies of the quote clocks (display only). | Nullable. |
| `freshness`, `reason_code`, `actionable`, `fresh_for_ms`, `max_age_ms` | | Line-level summary (not used for decisions; the per-selection quote is). | Optional. |
| `m` | boolean (client-only) | Set when the line came from `api/manual`; forces `UNVERIFIED`, class `mine`, "typed in". Server never sends it. | |

#### Quote (`quote_meta[mkt][side]`)

Sample (`books.dk.quote_meta.ml.home`): `{"source_observed_at":null,"market_status":"active","is_live":false,"line_value":null,"american_odds":-151,"provider_received_at":"2026-10-15T23:36:41.908Z","timestamp_kind":"FEED_DELIVERY","provider_event_id":"mlb_brewers_dodgers_2026-10-15_b3","provider_quote_id":"81627312450855","bet_link":{"provider":"sharp","id":"81627312450855","book":"dk"},"pair_id":"sharp:dk:3b27e9e730f4f47e:moneyline:ml","received_at":"2026-10-15T23:42:06.126Z","src":"sharp","source":"sharp","freshness":"UNVERIFIED","reason_code":"MISSING_SOURCE_TIMESTAMP","age_ms":null,"fresh_for_ms":300000,"max_age_ms":600000,"actionable":false}`

| Field | Type | Meaning | Null tolerance / JS use |
|---|---|---|---|
| `source_observed_at` | ISO\|null | The sportsbook's own quote clock. **Must be a string ending in `Z`/`±HH:MM`** to count; `null` ⇒ `UNVERIFIED` (or "Feed quote" if sharp/FEED_DELIVERY). Must not be later than `now` or `received_at` (⇒ `CONFLICTED`). | Nullable. |
| `received_at` | ISO | When the server received it. Required finite for `FRESH`. | |
| `market_status` | string | Must be `'active'`; `'suspended'`/`'removed'` ⇒ `SUSPENDED`. | |
| `is_live` | boolean | Pregame quotes must be `false` (`q.is_live !== false` ⇒ UNVERIFIED); live quotes `true`. | |
| `line_value` | number\|null | The selection's line **from its own side**: `rl.home.line_value = rl.line`, `rl.away.line_value = -rl.line`, `t.*.line_value = t.line`, `ml` → `null`. `oddsQuote` requires `q.line_value === p.line` for rl/t. | |
| `american_odds` | number | Must equal the Line's price for that side (`q.american_odds !== p.odds` ⇒ UNVERIFIED) and `\|odds\| ≥ 100`. | |
| `freshness` | string | Server verdict; client recomputes but requires `'FRESH'` (or `'AGING'`) for actionable, honours `'STALE'`, `'CONFLICTED'`, `'AGING'`. | |
| `reason_code` | string\|null | Shown via `oddsQuoteNote`; `MISSING_SOURCE_TIMESTAMP` + `timestamp_kind:'FEED_DELIVERY'` + `source:'sharp'` ⇒ "Feed quote". | Nullable. |
| `age_ms` | number\|null | Informational. | |
| `fresh_for_ms` | number | Age after which FRESH becomes AGING (client: `serverNow() - observed > fresh_for_ms`). | `> 0` to apply. |
| `max_age_ms` | number | Age after which the quote is STALE. **Required finite > 0** for FRESH. | |
| `actionable` | boolean | Must be `true` for FRESH. | |
| `provider_quote_id`, `provider_event_id`, `pair_id`, `provider_received_at`, `timestamp_kind` | | Provider bookkeeping; `provider_received_at` shown as "delivered N ago" for feed quotes. | Optional. |
| `bet_link` | `{provider, id, book}` | Reference for `api/bet-links` (section 22). `book === 'cons'` never eligible. | Optional. |
| `conflicted`, `missing_from_source` | boolean | Either truthy ⇒ CONFLICTED / not eligible. | Optional. |

**Exact pregame freshness rule** (`oddsQuote`, 2491–2506):

```js
let freshness = 'FRESH';
if (q?.conflicted || q?.freshness === 'CONFLICTED' || (Number.isFinite(at) && (at > serverNow() || at > received))) freshness = 'CONFLICTED';
else if (['suspended', 'removed'].includes(q?.market_status)) freshness = 'SUSPENDED';
else if (!q || L.m || q.is_live !== false || q.market_status !== 'active' || !Number.isFinite(at) || !Number.isFinite(received) || !Number.isFinite(q.max_age_ms) || q.max_age_ms <= 0 || !Number.isFinite(q.american_odds) || Math.abs(q.american_odds) < 100 || q.american_odds !== p.odds || (mkt !== 'ml' && (!Number.isFinite(q.line_value) || q.line_value !== p.line))) freshness = 'UNVERIFIED';
else if (serverNow() - at > q.max_age_ms || q.freshness === 'STALE') freshness = 'STALE';
else if (q.freshness === 'AGING' || (Number.isFinite(q.fresh_for_ms) && q.fresh_for_ms > 0 && serverNow() - at > q.fresh_for_ms)) freshness = 'AGING';
else if (q.freshness !== 'FRESH' || q.actionable !== true) freshness = 'UNVERIFIED';
// actionable = freshness === 'FRESH' || freshness === 'AGING'
```

The live rule (`oddsLiveQuote`, 2444) is the same with `is_live === true`, `L.is_live === true`, the game `oddsIsLive`, and no AGING tier (`actionable = freshness === 'FRESH'`). A **pair** is fresh (`oddsPairFresh`) only when both sides are actionable, share `source` and `source_observed_at`, and the lines mirror (`a.line === -b.line` for rl, equal for t).

### 1.11 `me`

| Field | Type | Meaning | Use |
|---|---|---|---|
| `role` | string | `'guest'` or owner role. `grpIsOwner = role !== 'guest'`; owner sees "Refresh odds" and the group card. | |
| `name` | string | Guest's display name. | Welcome input value. |
| `named` | boolean | Whether the guest has saved a name; `false` → welcome modal (section 28). | |
| `owner` | string | Owner's display name shown to guests ("<owner>'s board"). | `''` allowed. |
| `shared` | boolean | Board is shared with a group; gates the group card and welcome. | |

### 1.12 Move

`{"id":"849810-move-t-1792093259004","pk":849810,"kind":"move","mkt":"t","from":8,"to":7.5,"dir":"under","t":1792093196383}`

| Field | Type | Meaning | Use |
|---|---|---|---|
| `id` | string | Unique; dedupe key. | Required. |
| `pk` | number | Game. | |
| `kind` | `steam`\|`flip`\|`move` | "Steam" = 3+ books same way within 10 min; "Flip" = new favourite; "Move" = market ML moved 20¢ or total half a run (sheet lede 3263). | |
| `mkt` | `ml`\|`rl`\|`t` | | |
| `from`, `to` | number | Values: for `ml`/`rl` the **home** side's odds (or run line, `\|v\| < 100`), for `t` the total line. | Nullable → text omits the range. |
| `dir` | `home`\|`away`\|`over`\|`under` | Direction of the move. | |
| `t` | ms | When. Move cards show for 20 min (`mlbHomeFreshMs`); "Line moved in the last hour" caveat. | |
| `books` | string[] | Optional: participating book keys (`books.length >= 3` → "N books"). | Optional. |
| `secs` | number | Optional: seconds the steam took ("in N min"). | Optional. |

### 1.13 SourceStatus (`sources[tag]`)

Polled feeds (`an`, `an1`, `pin`, `espn`, `vsin`): `{state, date, requested_date, checked_at, received_at, last_success_at, source_observed_at, source_clock_quotes, observed_quotes, last_error, last_error_at, next_refresh_at, matched_games, provider_games}`. Streams (`owls`, `sharp`): `{at, received_at, source_observed_at, date, games, matched, state, enabled, connection, connected, streamHealthy, websocketAccess, …}` (see sample for the full set).

| Field read by the UI | Use |
|---|---|
| `state` | Mapped to "Checking/Responding/Unavailable/Waiting/Idle" for polled feeds. |
| `streamHealthy`, `enabled`, `connection` | For `sharp`/`owls`: "Streaming" / "Polling" / "Connecting" / "Not connected". |
| `received_at` (ISO) | "Last check: N ago". |
| `source_observed_at` (ISO\|null) | "Newest source quote: N ago" / "time unavailable". |

### 1.14 Coverage

`{active_games, games_with_prices, books_with_prices, markets:{ml|rl|t|f5_ml|f5_rl|f5_t: {expected, available, fresh, missing}}, missing:[{pk, book, market, reason:'NO_COMPLETE_QUOTE'}], fresh_selections, aging_selections, stale_selections, unverified_selections, suspended_selections, conflicted_selections, by_book:{key:{expected_markets, available_markets, fresh_markets}}}`. Only `missing.length` ("N incomplete book markets") is displayed; the counts in the board header are recomputed client-side.

### 1.15 Refresh

`{"in_progress":false,"requested_at":null,"completed_at":null,"next_allowed_at":0,"cooldown_ms":15000,"result":null}`

| Field | Use |
|---|---|
| `in_progress` | Button shows "Refreshing…" and is disabled. |
| `next_allowed_at` (ms) | If `> serverNow()` the button is disabled and shows "Refresh in Ns". |
| `cooldown_ms` | Informational. |
| `result` | `error`/`partial`/`scheduled`/`historical` → one-line feedback (0.3). |
| `requested_at`, `completed_at` | Not read. |

---

## 2. `GET api/stream` — Server-Sent Events

Opened once at boot (`connect()`, 1076) as `new EventSource('api/stream')` → `/mlb/api/stream`, with cookies (same origin). `_board__portfolio.js` opens the **other** sports' `/{sport}/api/stream` with `withCredentials:true` when the portfolio view is mounted, listening only to `snapshot`, `bets`, `game`.

Sample: `original/samples/api/mlb/stream.sse.txt` (25 s): `retry: 2000`, one `snapshot`, `tick` every 2000 ms (13), `odds_status` every ~5 s (3), one `: ping` comment.

### 2.1 Wire format

```
retry: 2000

event: snapshot
data: {…full api/day body for today…}

event: tick
data: {"now":1792125467300,"live":0,"feedAt":0}

: ping

event: odds_status
data: {"date":"2026-10-15","now":1792125481064,"sources":{…},"coverage":{…},"refresh":{…},"next":{…}}
```

* `retry: 2000` is sent first (reconnect delay hint). No `id:` fields are used.
* Every `data:` is one JSON document on one line (the client `JSON.parse(m.data)`; a parse failure in the portfolio listener closes that stream).
* Cadence: `tick` every `feedMs` (2000 ms ±2 ms in the capture) **even when no game is live**. The client reconnects itself if nothing (any event or the `: ping` comment does **not** count — only named events update `S.lastMsg`) arrives for 12 s while visible (checked every 4 s, 1140), or on `visibilitychange` after 6 s of silence, or on `pageshow` with `persisted`. So the server must emit a named event at least every ~6 s; the 2 s tick satisfies this.
* `odds_status` was emitted every ~5 s in the capture (1792125481064 → 486123 → 491206).

### 2.2 Events

| `event:` | Payload | Client merge logic (live.js 1077–1129; odds.js 2612–2637; bets.js 5168–5182) |
|---|---|---|
| `snapshot` | Full day feed (section 1) for **today**. | `S.today = d.date`; if the UI is on today and not loading another day → `loadSnapshot(d)` (replaces every Map). Always re-dispatched as DOM event `bbl:snapshot`: odds.js `oddsLoad(d.odds, true)` (flashes changed cells) and marks `ODDS.fetched[date] ok`; bets.js stores `BETS.games` (if `d.today !== false`), `betsTakeOdds(d.odds)` (per-pk odds + `books`), `betsSetList(d.bets)` or, when `bets` is absent and never loaded, GETs `/api/bets`; group.js `grpMaybeWelcome()`. Sent once on connect (and presumably on day rollover, since `S.today = d.date` is reassigned). |
| `tick` | `{now, live, feedAt}` | `S.offset = now - Date.now()`; on today `S.liveCount = live` (number of games in progress) and `S.feedAt = feedAt` (ms of the newest live feed read; 0 when none); `renderPill()` ("Live · N games", stale after 20 s). |
| `odds_status` | `{date, now, sources, coverage, refresh, next?}` | `ODDS.status.set(date, {sources, coverage, refresh})`; `if ('next' in d) ODDS.next = d.next`. Repaints board/strip. |
| `odds` | One GameOdds object (section 1.10) | `oddsPut(O, true)` (replace by `pk`, flash changed cells, merge `O.moves`, append to the open sheet's history); `BETS.odds.set(pk, O)`; if the odds sheet for that `pk` is open → repaint. |
| `move` | One Move (1.12) | `ODDS.moves.set(id, mv)`; also appended to `ODDS.games[pk].moves` (replacing same `id`). |
| `bets` | Bet[] (the viewer's full list) | `betsSetList(list)` — replaces the list (pending deletes stay hidden). Portfolio: `validateRecords` (each needs `id` and non-empty `legs[]`). |
| `event` | One Event (1.3) — new play, or an update (Statcast numbers/video arriving) | Alert logic uses `T.hr` (today's known HRs): `isHR && live && !wasHR` → `announce` (toast, sound, notification); an event previously alerted that is no longer `isHR` → "Stayed in the park" toast. Updates the open event sheet. On today: removes from `S.pending`, `S.events.set(id, e)`, `S.fresh.add(id)` if new. The server must re-send the **whole** event object on every change. |
| `pending` | One Pending (1.6) | Ignored if `T.hr.has(id)` (already a graded play). `onPending` toasts "Looks gone" when `verdict().k === 3`. `S.pending.set(id, b)`. |
| `unpending` | `{id}` | `S.pending.delete(id)`. |
| `remove` | `{id}` | `S.events.delete(id)` (a play was voided/overturned). |
| `game` | One Game (1.2) | `S.games.set(pk, g)`; `recount()`; if that game's sheet is open and `logN`/`wpN`/`state` changed vs the loaded `api/game` data → re-fetch `api/game/:pk` (partial), else cheap header/at-bat refresh. Portfolio peers: `games.set(id, game)`. |
| `atbat` | `{pk, ab}` where `ab` is an AtBat (1.7) or `null` | "Now batting" toast when the batter changed and is followed; `S.atbats.set(pk, ab)` or delete when `null`; refresh open game sheet. |
| `extras` | `{pitches, swings}` | Replace `S.pitches`/`S.swings` (Statcast boards). |

Only the events in the first three rows appear in the capture (both games were final); the rest are defined by the client handlers. Day events (`event`, `pending`, `game`, `atbat`, `extras`, `unpending`, `remove`) are applied only when the client is showing today (`S.isToday && !S.loading`); alert bookkeeping (`T.*`) runs regardless of the day on screen.

### 2.3 Reconnect behaviour expected of the server

* The client calls `es.close()` then `new EventSource` on its own (12 s silence rule); the browser also auto-reconnects after `retry` ms on connection loss. On every (re)connect the server must send a fresh `snapshot` first — the client has no `Last-Event-ID` handling, and the betting stack ignores `bets`/`game` until a snapshot arrives (`awaitingSnapshot`).
* `es.onopen` sets `S.connected = true`; `onerror` → "Reconnecting"/"Offline" pill.

---

## 3. `GET api/odds?date=YYYY-MM-DD[&refresh=1]`

**Params**: `date` (required). `refresh=1` is appended when the owner taps "Refresh odds" (`oddsFetchDay(S.date, true)`): the server should re-poll the feeds (subject to `refresh.cooldown_ms`) and answer with the new state. Client aborts after 18 s.

**UI**: `oddsFetchDay(date)` runs from the Odds tab, the Live strip and the home blocks for whichever day is on screen; once per day unless it failed (retry after 60 s) or forced. Response → `oddsLoad(d, !!force)`. Non-OK → "Refresh unavailable. Existing quote status is unchanged." (status stays).

**Response**: OddsDay (1.8) plus:

| Field | Type | Example | Notes |
|---|---|---|---|
| `date` | string | `"2026-10-15"` | Key for `ODDS.status`/`ODDS.fetched`. |
| `now` | number ms | `1792125464820` | Not read here (offset comes from the stream). |
| `games`, `books`, `moves`, `sources`, `coverage`, `refresh` | | | As 1.8. |
| `next` | object | `{"date":"2026-10-16","games":2,"priced":1}` | Present only for today (absent in the 10-16 sample). `games` = scheduled count, `priced` = games with any price → "N of M priced" / "lines not posted yet"; the card is shown once today has no pregame games left. |

Samples: `api_odds_date_2026-10-15.json` (2 games, both priced, `close` present, `next`), `api_odds_date_2026-10-16.json` (1 of 2 games priced, `close:null`, `wx:null`, `splits.rl:null`, `f5` with 5 books, no `next`).

---

## 4. `GET api/odds/:pk` — one game's odds, history, reference, injuries

**UI**: `oddsLoadHist(pk)` (3276) when the game odds sheet opens. `d.odds` → `oddsPut` (no flash); `d.hist || {b:{}}` → chart; `d.reference`, `d.injuryReport` → "Openers and closes" panel and injury report (`oddsExtraHTML`). Non-OK → `{b:{}, failed:true}` → "History could not be loaded" + Retry.

| Field | Type | Meaning | Null tolerance |
|---|---|---|---|
| `odds` | GameOdds (1.10) | Current odds for the game (same object as `day.odds.games[pk]`). | Optional (`if (d.odds)`). |
| `hist` | Hist | Recorded price history (4.1). | `d.hist \|\| {b:{}}`. |
| `reference` | Reference\|null | Openers/closes per book for the LinesBoard panel (4.2). | `null` in both samples. |
| `injuryReport` | InjuryReport\|null | (4.3). | Nullable. |

### 4.1 Hist

```
{ b: { "<bookKey>": { ml: [[t, home, away]…], rl: [[t, line, homeOdds, awayOdds]…], t: [[t, line, over, under]…] } },
  open: Line + {quote_meta, seen, src, source_observed_at, evidence_status},
  close: Line + {quote_meta, seen, src, source_observed_at, evidence_status, book, at, actionable},
  moves: Move[] }
```

| Field | Use |
|---|---|
| `b[book].ml` | Rows `[t(ms), homeOdds, awayOdds]`. Chart value = `oddsScale(home)`; `opposite` = away. Rows with `t <= 0`, `t > now`, or `\|odds\| < 100` are dropped. Keys `open` is skipped; `cons` is the default selected series. Sample books: `cons, dk, czr, stn, mgm, boom, circa, sp, wynn, fd`. |
| `b[book].rl` | `[t, homeLine, homeOdds, awayOdds]`; value = line, `odds` = homeOdds, `opposite` = awayOdds. |
| `b[book].t` | `[t, line, overOdds, underOdds]`. |
| `open`, `close` | Not read by the chart (the sheet uses `odds.open`/`odds.close`). `hist.open` carries `evidence_status` and full `quote_meta` (FRESH at capture time). |
| `moves` | Not read (duplicates `odds.moves`). |

The client appends live points to `hist.b` from each incoming `odds` payload (`oddsHistAppend`): one row per book/market stamped `O.at` when the values differ from the last row.

### 4.2 Reference (LinesBoard "Openers and closes")

Consumed by `oddsExtraHTML` (3493–3520) only when non-null and `LinesBoard` exists:

```
{ open:  { "<bookKey>": { ml?: Mark, s?: Mark, t?: Mark } },
  close: { "<bookKey>": { ml?: Mark, s?: Mark, t?: Mark } },
  history?: { "<bookKey>": { ml: [[t, ?, homePrice]…], s: [[t, homeLine]…], t: [[t, total]…] } } }
Mark = { line: number|null, prices: [homeOrOver, awayOrUnder], observed_at: [iso, iso] }
```

* Market keys are `ml` (moneyline), `s` (run line, "spread"), `t` (total). `q(M)` reads `M.line`, `M.prices[0]`, `LinesBoard.noVig(M.prices)` (home win chance) and `M.observed_at[0]`.
* `history[book][m]` rows: for `ml` the client reads `p[2]` as the home price (`prob(p[2])`), for `s`/`t` it reads `p[1]`; `p[0]` is ms.
* Rows exist for the union of `open` and `close` book keys; "now" comes from the live `odds.books[k]` while pregame.

### 4.3 InjuryReport

`{"at":1792108813556,"source":"espn_league_injuries","away":[Injury…],"home":[Injury…],"ilMoves":{"away":[{date,text}…],"home":[…]}}`

| Field | Type | Example | Use |
|---|---|---|---|
| `at` | ms | | Not read. |
| `source` | string | `"espn_league_injuries"` | Not read. |
| `away[]`, `home[]` | Injury | `{"name":"Brandon Woodruff","pos":"SP","status":"60-Day-IL","date":"2026-10-13T23:36:00.000Z","comment":"…","type":"Shoulder","returnDate":"2026-10-23"}` | First 12 shown: `status`, `name`, `pos`, `comment`. `date`, `type`, `returnDate` not read. |
| `ilMoves.away[]/home[]` | `{date, text}` | | First 4 shown as "<date> · <text>". |

The section renders when any of `away.length`, `home.length` or `ilMoves` is truthy.

---

## 5. `GET api/game/:pk` — game sheet

**UI**: `refreshGameSheet(pk)` (2176) on open and again (partial) whenever a `game` SSE event changes `logN`, `wpN` or `state`. Non-OK → "Couldn't load this game" with `error`.

Sample `api_game_849818.json`: `{"now":…,"game":{…},"ab":null,"log":[61 rows],"wp":[61 rows]}`.

| Field | Type | Meaning | Null tolerance / use |
|---|---|---|---|
| `now` | ms | Server clock. | Not read. |
| `game` | Game (1.2) | The game; `S.games.get(pk) \|\| d.game` (live copy preferred). | Required (`d.game.pk`). |
| `ab` | AtBat (1.7)\|null | Current PA; used only when `g.state === 'Live'` and no stream copy exists. | Nullable. |
| `log` | LogRow[] | Every plate appearance in order (`ab` ascending). | `d.log \|\| []`; `length` compared with `game.logN`. |
| `wp` | WpRow[] | Home win probability after each PA. | `d.wp?.length`; compared with `game.wpN`. |

**LogRow**: `{"ab":0,"inning":1,"half":"top","batter":{"id":650490,"name":"Yandy Díaz"},"pitcher":{"id":668909,"name":"Gavin Williams"},"kind":"field_out","event":"Pop Out","desc":"…","rbi":0,"score":{"away":0,"home":0},"id":"b8ee06c1-…"}`

| Field | Use |
|---|---|
| `ab` | Index; joins to `wp[].ab` and `events[].ab`. |
| `inning`, `half` (`'top'`/`'bottom'`) | Grouping into half-innings (`groupLog`); inning ticks on the WP chart use `half === 'top'`. |
| `batter.name`, `pitcher` | Row text; `batter.name` last word for "Kwan HR" labels. |
| `kind` | `home_run` marks; `HIT[kind]` counts hits per half. |
| `event` | Shown ("Flyout · Victor Mesa Jr."); lower-cased in the WP note. |
| `desc` | Shown; `/^.*?challenged \(pitch result\), call on the field was (overturned\|confirmed): /` rewritten to "Challenge $1:". |
| `rbi`, `score` | Score shown on rows with `rbi`. Half-inning runs = score delta. |
| `id` | playId; when it matches an event in `S.events`/`T.events` the row is tappable (`data-open`). `null` allowed (no event, e.g. strikeouts). |

**WpRow**: `{"ab":60,"home":96.3,"added":0,"li":1.45}` — `home` (home win % 0–100), `added` (delta), `li` (leverage index, nullable; not read). The chart prepends `{ab:-1, home:50}`.

---

## 6. `GET api/players/today?ids=<id>,<id>…`

**Params**: `ids` — comma-separated MLB person ids (`S.follow.players.join(',')`). **UI**: `refreshFollowing()` (1308) on the My bets → Following segment, every 10 s while that tab is visible on today; `openImport()` for shared lineups (names/abbr only). Response `players` replaces `S.followData`; each `p.name` is cached in `bbl.follow.names[id]`.

Sample: `{"now":1792125465385,"players":[{"id":666152,"name":"David Hamilton","teamId":158,"abbr":"MIL","pos":"3B","season":{"avg":".245","hr":4,"ops":".650","g":121},"pitching":null,"game":{…Game…},"status":null,"pas":[{"inning":3,"half":"top","kind":"field_out","event":"Bunt Groundout","id":"370706cb-…"},…],"line":"2-for-4 · K · HR"}]}`

| Field | Type | Meaning | Null tolerance / use |
|---|---|---|---|
| `now` | ms | | Not read. |
| `players[]` | Player-day | One per requested id (`d.players \|\| []`). | |
| `.id` | number | | Required. |
| `.name` | string | | `p.name \|\| follow.names[id] \|\| 'Player'`. |
| `.teamId` | number | Used to pick the opponent (`game.away.id === teamId ? home : away`). | |
| `.abbr` | string | Team abbr. | |
| `.pos` | string | Position; `'P'` changes the empty-line wording ("Didn't bat", "Pitching now"/"Not in yet"). | |
| `.season` | `{avg, hr, ops, g}` | `avg`/`ops` strings like `".245"`. Shown as "`.245 · 4 HR · .650 OPS`". | Optional (`p.season \|\| {}`). |
| `.pitching` | `{era, k, …}`\|null | If present, shown instead of batting line: "`<era> ERA · <k> K`". | Nullable. |
| `.game` | Game (1.2)\|null | Today's game for the player. `null` → "No game today". `state` decides "Plays 7:00 PM" / live status / final. | Nullable. |
| `.status` | string\|null | `'pitching'` → "Pitching now" for pitchers. | Nullable. |
| `.pas` | `[{inning, half, kind, event, id}]` | Plate appearances so far (not rendered by the current views; `id` may be `null`). | Optional. |
| `.line` | string\|null | Pre-formatted day line ("2-for-4 · K · HR"). `null` → fallbacks above. | Nullable. |

## 7. `GET api/player/:id?season=YYYY`

**UI**: `openPlayer(id)` (2091). `season` is `S.date.slice(0,4)`. Non-OK → "Couldn't load this player" + `error`.

Sample `api_player_666152_season_2026.json`: `{"id":666152,"name":"David Hamilton","pos":"3B","number":"6","bats":"L","age":29,"team":{"id":158,"abbr":"MIL","name":"Milwaukee Brewers"},"season":{"g":121,"hr":4,"h":83,"avg":".245","ops":".650","rbi":26,"sb":30,"d":13,"t":3,"ab":339},"log":[{"date":"2026-03-26","hr":0,"h":1,"opp":"CWS"},…121 rows],"pitching":null}`

| Field | Type | Meaning | Null tolerance / use |
|---|---|---|---|
| `id`, `name` | | Headshot, title. | Required. |
| `pos` | string | `'P'` → pitcher layout (`pitcher = !!pitching && (pos === 'P' \|\| !season.ab)`); `'TWP'` shows both. | |
| `number` | string | Not read. | |
| `bats` | `'L'`/`'R'`/other | "Bats left/right/both". | Optional. |
| `age` | number | "Age 29". | Optional. |
| `team` | `{id, abbr, name}` | `team.name` shown. | Optional. |
| `season` | object | `hr`, `g` ("One every N games"), `avg` (string, `Number()`-ed for %), `ops` (string; `>= .9` "Star level", `>= .75` "Above average"), `h`, `d`, `t` (doubles/triples), `ab`, `rbi`, `sb`. | `p.season \|\| {}`. |
| `log` | `[{date, hr, h, opp}]` | Game log for the cumulative HR race chart (`date` `YYYY-MM-DD`; rows without `date` skipped). | Optional. |
| `pitching` | object\|null | `{era, k, ip ("123.1" innings, `.1/.2` thirds), w, l, sv, gs, whip}` → ERA / "K per 9" / record / WHIP tiles. | Nullable. |

## 8. `GET api/player/:id/hr-video?season=YYYY`

**UI**: `latestClip(id)` (1391), cached 5 min per player; used for the hero and event sheet when the play's own `video` is missing, and for the player sheet's "Latest home run".

Sample: `{"video":{"mp4":"https://mlb-cuts-diamond.mlb.com/…mp4","thumb":"https://img.mlbstatic.com/…jpg","title":"David Hamilton's three-run homer (4)","dur":"00:00:28","date":"2026-08-18","pk":823749,"playId":"cff9291e-51e3-32d5-9b5a-37a097f14987","opp":"SEA"}}`

| Field | Use |
|---|---|
| `video` | `d.video \|\| null`; `null`/absent → "MLB usually posts the video 10–20 minutes after the play". |
| `video.mp4`, `thumb`, `title`, `dur` | As Event.video. |
| `video.date` | `YYYY-MM-DD` → "Their last homer · Tue, Aug 18". |
| `video.pk` | Not read. |
| `video.playId` | `=== e.id` → the clip is this play's own (no "last homer" caption). |
| `video.opp` | " vs SEA" caption. |

## 9. `GET api/leaders?season=YYYY`

**UI**: Homers → Season segment (`seasonHTML`, 1879); cached 3 min; `d.season` must equal the 4-char year **string** (`S.leaders.season !== season` → keep loading).

Sample: `{"season":"2026","cats":{"stolenBases":[…16],"homeRuns":[…15],"runsBattedIn":[…17],"hits":[…15]},"at":1792125465302}`; entry `{"rank":1,"value":45,"id":691718,"name":"Pete Crow-Armstrong","teamId":112,"abbr":"CHC"}`.

| Field | Use |
|---|---|
| `season` | string year. |
| `cats.homeRuns`, `cats.hits`, `cats.runsBattedIn`, `cats.stolenBases` | Top 10 shown; `value` bar relative to `rows[0].value`; `id` → headshot/`data-player`; `abbr`; `teamId`/`rank` not read. "homered today" badge when `id` hit an HR today. |
| `at` | Not read. |

## 10. `GET api/teams`

**UI**: `loadTeams()` once (Following tab team picker, `S.teamsList`). Sample: 30 entries `[{"id":133,"abbr":"ATH","name":"Athletics"},…]` sorted by `abbr`. Fields: `id` (logo, follow), `abbr` (alt text), `name` (title).

## 11. `GET api/matchup?b=<batterId>&p=<pitcherId>`

**UI**: `fillMatchup(ab)` in the live game sheet; cached per `b:p`. Sample: `{"pa":7,"ab":6,"h":1,"hr":0,"avg":".167","ops":".453","k":0,"bb":1}`.

| Field | Use |
|---|---|
| `pa` | `!m \|\| !m.pa` → "First career meeting between …". |
| `h`, `ab` | "Career vs Jax: **1-for-6**". |
| `hr`, `k`, `bb` | ", 1 HR", ", 2 K", ", 1 BB" when non-zero. |
| `avg`, `ops` | Not read. |

## 12. `GET api/vas` and `GET api/vas?date=YYYY-MM-DD` — model reads (the Model column)

**UI** (vas.js 4028–4060): `api/vas` is fetched 1.5 s after load and every 2 min; it returns the cached model reads for today and tomorrow. `api/vas?date=` is fetched once per past day on screen (`mlbVasWantDate`, only if no read for that `day` is already held) and merged by `pk`. Header `accept: application/json`.

Sample: `{"reads":[],"ready":true}` (both files).

| Field | Type | Meaning | Use |
|---|---|---|---|
| `ready` | boolean | Model history complete. `false` → "The model is loading its game history." | |
| `reads` | Read[] | One per game. Replaces current reads except entries with `past:true` for pks not in the new list. | |

**Read** (fields read by `oddsModelRead` 2863, `oddsModelSide` 2917, `mlbVasBlock` 4035):

| Field | Type | Use |
|---|---|---|
| `pk` | number | Join to the game (`Number(r.pk)`). |
| `day` | `YYYY-MM-DD` | Which board day (`r.day === S.date` filter for the VAS card; `mlbVasWantDate` checks it). |
| `pHome` | number (0,1) | **The Model column's moneyline**: fair American price of `pHome`/`1-pHome` (`oddsFairAm`, via `BoardFair.american`). Must be strictly between 0 and 1 or the read is ignored. |
| `total` | number | **Model total**: shown as `o8.6`/`u8.6` in the Total column; also feeds the derived run line / first five (`oddsDerived`: negative-binomial runs reproducing `pHome` and `total`; default 8.6 when `total` missing or ≤ 3). |
| `tier` | string | `'DIAMOND'` → listed in the "VAS model" card above the board. |
| `price` | number\|null | DraftKings price of the suggested side (card). |
| `start` | ISO | Card shows only future games (`Date.parse(start) > Date.now()`). |
| `side` | `'home'`/`'away'` | Suggested side. |
| `names` | `{home, away}` | Team names for the card (falls back to `side`). |
| `matchup` | string | "MIL @ LAD". |
| `market` | number | DraftKings opener's implied home probability ("vs DraftKings opener NN%"). |
| `openerSeenAt` | ISO | "opener seen N min ago". |
| `past` | boolean | Marks a completed-game read to keep across refreshes. |

The Model column is shown pre-game and for finals (`oddsIsPre(g) || g.state === 'Final'`), hidden while live. Nothing in `api/odds` feeds it; `reference.model` is not passed to LinesBoard on MLB.

## 13. `GET api/keys` — last season's key numbers

**UI**: `oddsLoadKeys()` when a game odds sheet or Edge Finder opens (once). Sample: `{"season":2025,"n":2434,"margin":{"1":716,"2":415,…},"total":{"1":55,…,"33":1},"runs":{"0":331,…},"built":1790036167345}`.

| Field | Use |
|---|---|
| `season` | number; "2025 finals" heading. |
| `n` | games counted; `n > 500` required before `total[line]/n` replaces the 8.5 % push fallback; `k.n.toLocaleString()`. |
| `margin` | `{ "<winning margin>": count }` — bars for 1–8, "% decided by one run". |
| `total` | `{ "<combined runs>": count }` — bars around the market total; push chance for whole-number totals (`oddsPushT`). |
| `runs` | per-team runs distribution; not read. |
| `built` | ms; not read. |

## 14. `api/manual` — numbers typed in at a window (per device/user)

| Method & path | Body / params | Response | UI |
|---|---|---|---|
| `GET api/manual` | — | `{ "<pk>": { "<bookKey>": Line } }` (`{}` when none). `Line` = `{ml:[home,away], t:{line, odds:[over,under]}, seen}` at minimum; layered over `books[k]` when `L.seen >= fed.seen` and flagged `m:true`. | `oddsLoadManual()` at load and after every save/delete. |
| `GET api/manual?pk=<pk>` | | Same shape (sample `{}`) — captured but the shipped JS only uses the unfiltered GET; `?pk=` appears only in the DELETE URL. | |
| `POST api/manual` | JSON `{pk:number, book:string, mlHome:string, mlAway:string, total:string, over:string, under:string}` — strings straight from the inputs (`"−"` normalised to `"-"`, may be `""`); `under` is computed as `-(200 + Number(over))` when `over` is given. | JSON; non-OK must carry `{error}` ("That didn't save."). | `oddsSaveCounter(pk)` (3913). Toast "<Book> number saved. Only you see it." |
| `DELETE api/manual?pk=<pk>&book=<key>` | — | any | `oddsClearCounter`. |

Books offered are those with `nv` or `sharp` in the catalogue; default is the first such book.

## 15. `GET api/lan`

Sample: `{"urls":["https://nfl-ncaaf-production.up.railway.app"],"public":true,"port":5063}`.

| Field | Use |
|---|---|
| `urls[]` | `urls[0]` is shown as the QR code / address in "Open on your iPhone" and used as the share-link base when the page is served from `localhost`/`127.*`/`[::1]`. Empty → "No Wi-Fi address found". |
| `public`, `port` | Not read. |

## 16. `GET api/health` — server health (Tools → "Where the numbers come from")

Called as `/api/health` (absolute) via `betsApi` every ≥60 s while Tools is open (`mlbToolsLoadHealth`, 6106). Sample `api_health.json` (38 KB).

| Field | Type | Use |
|---|---|---|
| `ok` | boolean | MLB Stats API row: OK / Error. |
| `date` | string | Not read. |
| `clients` | number | Connected SSE clients; not read. |
| `feedMs` | number | Not read. |
| `games` | `[{pk, state, feedAge}]` | "N games today". |
| `odds.hosts` | `{ "<hostname>": {lastOk: ms, lastErr: string\|null, fails, pausedFor} }` | Per-source rows keyed by host: `api.actionnetwork.com`, `data.vsin.com`, `guest.api.arcadia.pinnacle.com`, `site.api.espn.com` (`api.open-meteo.com` present but not listed). `lastErr` → Error + "last ok N ago"; `lastOk` → OK + age; missing → "not called yet". `h.odds` absent → "This server does not report per-feed status". |
| `odds.status`, `odds.sources`, `odds.coverage`, `odds.refresh`, `odds.liveGames`, `odds.liveMaxAgeMs`, `odds.games`, `odds.date`, `odds.next` | | Present in the sample; not read by the MLB page. |
| `vas` | `{model, builtAt, building, history{games, complete, fromSeason, seasons, fetched, missing, lastDay}, data{seasons, games, boxes, missingBoxes, hands, lastRefresh, lastError, fetches, failures}, lastError, reads, proven{…}, tiers{diamond, gold}}` | Not read by the MLB page (admin/diagnostic). |

---

## 17. Identity: `api/me`, `api/me/name`, `api/me/link`, `api/me/join`, `api/me/claim`

Identity is cookie-based (same-origin fetches, no auth header). The server tells the page who it is in two places: `day.me` (section 1.11, snapshot) and `GET /api/me` (bets "Your bets" card).

| Method & path | Body | Response | UI |
|---|---|---|---|
| `GET /api/me` | — | `{"role":"guest","name":"","bets":0,"claimable":0}` — `bets` = count in this identity's log, `claimable` = legacy bets that an owner code can claim (`> 0` shows the Claim box). | `betsAcctLoad()` (5100) when Results → Your bets paints. Offline fallback `{bets:0, claimable:0}`. |
| `POST /mlb/api/me/name` | `{"name":"<1–24 chars>"}` | `{"name":"<saved name>"}`; error `{error}`. | Welcome modal "Start" and the Tools "Your name here" Save (group.js 5543). Client sets `S.me = {…S.me, name: j.name, named: true}` and toasts "You're in, <name>." |
| `POST /api/me/link` | `{}` | `{"code":"ABCD1234","exp":<ms epoch>}` — 8-character one-use code shown as `ABCD 1234` with a countdown to `exp`. | "Link another device" (5287). |
| `POST /api/me/join` | `{"code":"ABCD1234"}` (upper-cased, spaces/dashes stripped, ≥8 chars) | `{"moved": <n>}` optional → "…brought N bets with it". After success the client reloads `/api/bets`. | "Link this device" (5299). |
| `POST /api/me/claim` | `{"code":"<owner code>"}` | `{"claimed": <n>}` → "Moved N bets into your log" / "Nothing left to claim." | Claim box (5312). |

## 18. Group and invites (owner only): `api/group`, `api/group/:uid`, `api/invites`, `api/invites/:id`

Visible when `day.me.shared` is true. Guests get the "You on this board" name card instead. All relative (`/mlb/api/…`). No MLB samples (the capture was a guest); the NFL capture returned 404 `Not found` for `api/group`/`api/invites`.

| Method & path | Body | Response (fields the UI reads) | UI |
|---|---|---|---|
| `GET api/group` | — | `{"people":[Person…]}`; non-OK → `{people:[]}`. | `grpLoad()`; re-polled every 20 s while the group sheet is open. |
| `GET api/group/:uid` | — | `{"name":"Mike","bets":[Bet…]}` (bets: `status`, `stake`, `net`, `book`, `legs[{team, side, line, odds, mkt}]`), or `{error}`. | Person sheet (5459). |
| `GET api/invites` | — | `{"base":"https://host","links":[Link…]}`; non-OK → `{base:'', links:[]}`. `base` prefixes join URLs `${base}/j/${token}` (falls back to `location.origin`). | |
| `POST api/invites` | `{"label":"Mike"}` | `{"token":"…","label":"Mike",…}`; error `{error}`. The link `${base}/j/${token}` is copied to the clipboard. | "Make a link". |
| `DELETE api/invites/:id` | — | any | "Turn off" → toast "<label>'s link is off. Anyone using it is signed out." |

**Person**: `{uid, name, via (label of the invite used), last (ms last seen; "here now" if < 15 min), open: [Bet with stake…], won, lost, net, risk}`.
**Link**: `{id, token, label, uses, last (ms)}`.

Join route: `GET /j/:token` (site root) must set the guest cookie and land on the board; the welcome modal then asks for a name (section 28).

## 19. `POST /api/share` — share-card link

From `_board__portfolio-view.js` 408–419 (used by MLB share.js `shareMakeLink`): body `{"image":"<base64 PNG, 1080×1350>","sport":"mlb","title":"<pick> <odds>","text":"<lines>"}` with `credentials:'same-origin'`. Response `{"url":"https://<host>/s/<22 chars [A-Za-z0-9_-]>"}`; any other shape or non-OK → no link (the share sheet still works with the image). The public page `/s/:id` must render the card as its preview.

## 20. `/api/notifications` — push alert settings (module present, not mounted)

`_board__notifications.js` is bundled but `BoardNotifications.mount` is never called by the MLB scripts; the sample returned 404 `{"error":"Not found"}`. For completeness: `GET` → `{enabled, rules:{sports[], books[], minEV, cooldown}, supportedBooks[], subscriptions[], publicKey}`; `POST {subscription, rules}`; `PATCH {enabled:false}` or `{rules}`; `DELETE {id}` (SHA-256 hex of the push endpoint). All with `credentials:'same-origin'`, `redirect:'error'`.

## 21. `POST /mlb/api/telemetry` — activity batches

`_board__activity.js`: `{"events":[{kind, t (ms), route, vid, data?}…]}` (≤20 per batch; also via `sendBeacon` on page hide). `kind` ∈ `visit_open` (data `{ctx:{visible, vw, vh, sw, sh, dpr, tzo, touch, tz, locale, langs, standalone}}`), `page_view`, `app_action` (`{action: APP_FOREGROUND|APP_BACKGROUND|PAGE_EXIT|ONLINE|OFFLINE}`), `client_error`, `click` (`{label: OPEN_GAME|OPEN_TICKET|OPEN_SPORTSBOOK|CLOSE_DIALOG|CHANGE_MARKET|CHANGE_FILTER|CHANGE_THEME|CHANGE_ALERTS|OPEN_PHONE|OPEN_SUPPORT|OPEN_RESULTS|tab:<route>…}`); `route` ∈ `live, homers, odds, games, following, tools, game, edges, mine, bets, board, week, replays`. Response is ignored (the NFL sample returned 404). Any 2xx (e.g. 204) is fine.

## 22. `/mlb/api/bet-links` — sportsbook deep links

`_board__handoff.js` turns an eligible price cell into an anchor:

| Method & path | Body / params | Response |
|---|---|---|
| `POST /mlb/api/bet-links` | `{"state":"nv","refs":[bet_link…]}` where `bet_link` = the quote's `{provider, id, book}` (≤24 per call, 4.5 s timeout) | `{"links":{ "<state>\|<provider>\|<book>\|<id or url>": {url, appUrl?, type: 'outcome'\|'event'\|'homepage'\|…, reason?: 'REGION_SELECTION_UNAVAILABLE', state} \| null }}`. Cached 55 s (15 s for `null`). |
| `GET /mlb/api/bet-links?state=nv&ref=<urlencoded JSON bet_link>[&app=1]` | — | Fallback href (used until the POST answers): must redirect to the book. Sample (NFL) with a bad ref: 400 `{"error":"Invalid link request"}`. |

Eligibility (`eligible(q)`, handoff.js 16–23): `bet_link` present and `book !== 'cons'`, `market_status === 'active'`, not conflicted/missing, boolean `is_live`, `|american_odds| ≥ 100`, freshness not `SUSPENDED/STALE/CONFLICTED`; with a finite `source_observed_at` the age must be ≤ `max_age_ms` (default 30 s live / 600 s pregame) and freshness `FRESH|AGING`; without one, only `source === 'sharp'` with `reason_code === 'MISSING_SOURCE_TIMESTAMP'` and `provider_received_at` within 30 s (live) / 120 s. `oddsHandoff` (4013) additionally requires today, `oddsIsPre || oddsIsLive`, not manual, and `q.is_live === oddsIsLive(g)`. The chosen state is `localStorage board.betting-state` (default `nv`), synced with the account's `preferences.region`.

## 23. `GET /mlb/api/betmgm/go?g=<pk>&m=<ml|rl|t|f5>&s=<home|away|over|under>`

Plain anchor (`target=_blank`) on BetMGM pregame cells (3053): the server must 302 to BetMGM Nevada with the selection prefilled. The click also opens the local bet slip at BetMGM's price (`data-mgmbet`), and is cancelled client-side if the game is no longer pregame or the price is no longer actionable.

## 24. Bets (summary; documented in depth elsewhere)

| Method & path | Body | Response / use |
|---|---|---|
| `GET /api/bets` (bets.js) and `GET /mlb/api/bets` (portfolio, `accept: application/json`, `cache:'no-store'`) | — | `Bet[]` (JSON array; `[]` in all samples). 401/403 → "Open this sport to sign in." |
| `POST /api/bets` | `{legs:[Leg], stake: number\|null, odds?: number (parlays only), book: "<full book name or 'Other' or ''>", note: string}` | The saved `Bet` (with `id`); prepended to the list; Undo → DELETE. |
| `PATCH /api/bets/:id` | `{status: 'void'\|'open'}` | any JSON; error `{error}`. |
| `DELETE /api/bets/:id` | — | any JSON. |
| `GET /api/bets.csv`, `GET /mlb/api/bets.csv` | — | CSV download. |

**Leg as sent** (`betsLegOut`, 4573): `{pk, mkt ('ml'|'rl'|'t'|'f5ml'|'f5rl'|'f5t'), side ('home'|'away'|'over'|'under'), line (null for ml; bettor's side: away +1.5, home −1.5, total 8.5), odds, label ("MIL ML", "LAD −1.5", "Over 8.5", "MIL F5 ML"), matchup ("MIL @ LAD"), start (ISO|null), book (key or '')}`.

**Bet as read** (`betsCard` 4807, `betsStats`, `betsClvLegs`, portfolio `normalizeTicket`): `{id (string), legs:[Leg + {state: 'open'|'won'|'lost'|'push'|'void', final?: {h, a}, clv?: {pts, pct}}], status: 'open'|'won'|'lost'|'push'|'void', stake, odds, book (display name), note, placed (ISO), created (ms), settled (ms), net}`. Dates: portfolio only trusts ISO strings with a timezone (`utc()`).

## 25. Site-wide endpoints used by the shared layers

| Path | Module | Request | Response |
|---|---|---|---|
| `GET /api/account/me` | foundation.js | `cache:'no-store'`, same-origin cookies | `{account:{id, username, name, owner, createdAt, preferences:{region, books[], sports[], focusMode, booksSet}, entitlement:{…}}, csrf, ownerAccess, passkeysAvailable, billing:{…}, importSports:[]}` (sample `root/api_account_me.json`) or `null`/non-OK for anonymous. Drives "My account" label, focus mode, `BoardHandoff.setState(region)`, and `board:account-books` (My books). |
| `POST /api/account/preferences` | foundation.js | header `x-account-csrf: <csrf>`, body = full `preferences` object, `keepalive` | `{preferences:{…}}`; non-OK → "Saved on this device" tooltip. |
| `GET /health` | feeds.js, every 5 s | `cache:'no-store'`, 4 s timeout | `{ok, app, oddsFeed:{…}, feeds:{sharp:{enabled, connection, streamHealthy, transportLatencyMs, lastFrameAt, lastReceivedAt, books:{mlb:[…]}…}, owls:{…}}, reference:{…}, injuries:{…}}` (sample `root/health.json`). `feeds` missing → `{owls: status.oddsFeed}`. |

## 26. Static files and non-API routes the page needs

| Path | From | Notes |
|---|---|---|
| `GET /mlb/` (and `/mlb/index.html`) | shell | `index.html` with `<base href="/mlb/">`; query params `?date=YYYY-MM-DD`, `?players=1,2&teams=3` (lineup import), `?portfolio=mine\|new`; hash tabs `#live #homers #odds #games #following #tools`. |
| `/mlb/_b/9972d179003a.css`, `/mlb/_b/37c2f07b49d8.js` | shell | Hashed bundle = concatenation of `js/_board__*.js` in the order handoff, portfolio, portfolio-view, mybooks, linesboard, activity, broadcast, support, feeds, notifications, foundation, theme, dad. |
| `/mlb/icons/icon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` | shell | Present in the copy. |
| `/mlb/icons/books/{circa,stn,czr,mgm,sp,wg,wynn,dk,fd,pin}.png` | bets.js 4321 | Book icons; **not in the copy**. |
| `/mlb/manifest.webmanifest` | `<link rel="manifest">` | `original/frontend/mlb/manifest.webmanifest`: name "Bing Bong Live", `start_url: "/"`, `scope: "/"`, icons `icons/icon-192.png` / `icons/icon-512.png` (relative to the manifest, i.e. `/mlb/icons/…`). |
| `/sw.js` | boot.js 6863 (https/localhost only) | Root-level worker. `original/frontend/root/sw.js` is THE.BOARD push worker (no fetch handler; handles `push` payloads of `kind:'board-opportunity'`). `original/frontend/mlb/sw.js` is the older Bing Bong shell worker that caches root paths (`/`, `/app.css`, `/js/core.js`…) and must **not** be served at `/sw.js` under the current layout. |
| `/icons/icon-192.png` | notification badge (1253) | Root path. |
| `https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js` | openPhone | External. |
| `/j/:token`, `/s/:id`, `/edges`, `/opportunities`, `/account`, `/nfl/`, `/ncaaf/`, `/nhl/` | links | Site routes. |
| MLB CDNs | images/video | `img.mlbstatic.com` headshots, `www.mlbstatic.com/team-logos/{id}.svg` and `/team-cap-on-dark/{id}.svg`, `mlb-cuts-diamond.mlb.com` mp4, `baseballsavant.mlb.com` links. |

---

## 27. Browser storage keys

`store.get/set` (643) prefix every key with `bbl.` and JSON-encode the value; reads fall back to the legacy `moonshot.<key>` name. `index.html` applies `bbl.theme` before first paint and deletes `ps.ok`, `hl.ok` (localStorage) and `ps.heal`, `hl.heal` (sessionStorage) on every load.

| Key | Store | Value | Meaning |
|---|---|---|---|
| `bbl.theme` | local | `"auto"` \| `"light"` \| `"dark"` | Theme button cycle auto → dark → light. `data-theme` on `<html>` when not auto. |
| `bbl.alerts` | local | `"off"` \| `"all"` \| `"follow"` | Home-run alert mode (bell button). |
| `bbl.seg` | local | `"tonight"` \| `"hits"` \| `"statcast"` \| `"season"` | Homers segment. |
| `bbl.follow` | local | `{players:[id…], teams:[id…], names:{id:name}}` | Followed players/teams (normalised by `normFollow`). |
| `bbl.bannerDone` | local | `true` | iOS "Add to Home Screen" banner dismissed. |
| `bbl.gamesView` | local | `"odds"` (legacy) | Former Games Scores/Odds switch; read into `ODDS.view`, unused. |
| `bbl.oddsMkt` | local | `"ml"` \| `"rl"` \| `"t"` \| `"f5"` | Market shown on the board. |
| `bbl.oddsBook` | local | book key or `"cons"` | Phone board's chosen book column. |
| `bbl.oddsFilter` | local | `"all"` \| `"moving"` \| `"public"` \| `"mine"` | Board filter. |
| `bbl.oddsChart` | local | `"ml"` \| `"rl"` \| `"t"` | History chart market. |
| `bbl.edgeWeak` | local | boolean | Edge Finder "show weak reads". |
| `bbl.betsSeg` | local | `"follow"` \| `"mine"` \| `"results"` | Mine tab segment (`?portfolio` forces `mine`). |
| `bbl.betsParlay` | local | `{at: ms, legs:[Leg…]}` | Parlay tray, kept 24 h, ≤12 legs. |
| `bbl.betsHitSort` | local | `"p"` \| `"time"` | "Most likely to hit" order. |
| `bbl.betsKelly` | local | `{bankroll, frac (0.05–0.5), capPct (0.5–10), round (1\|5\|10\|25)}` | Kelly sizing settings. |
| `bbl.limits` | local | `{day, week, brk, until:"YYYY-MM-DD"}` | Play limits / Take a break. |
| `bbl.welcomed` | local | `true` | Welcome modal already shown on this device. |
| `tb_myBooks` | local | `[bookKey…]` (≤80) | My books (shared across the four boards; synced to account `preferences.books`). |
| `tb_bookView` | local | `{mineOnly, order:[…]}` | My books column view. |
| `tb_myBooks_pending` | local | `"1"` | Unsynced My books change. |
| `tb_sheetFold` | local | `{title: open}` | SheetNav collapsed sections. |
| `tb_boardSort` | local | sort state | BoardGrid column sort. |
| `board.focus` | local | `"1"`/`"0"` | Focus mode. |
| `board.betting-state` | local | `"nv"`… (2-letter) | Sportsbook region for bet links. |
| `board.ticket-draft` | local | `{sport, gid, market, side, book, line, odds, label, created}` \| `null` | Pending handoff ticket (24 h). |
| `board.dad` | local | `"0"` | Turns the walking dad off. |
| `board.last-subsecond` | session | `{ms, at}` | Last measured sub-second feed delivery. |

## 28. The welcome modal and the name

`grpMaybeWelcome()` (5494) runs after every snapshot/day load: `if (grpIsOwner() || !grpShared() || S.me?.named || S.dlgKind || store.get('welcomed', false)) return;` — i.e. the server triggers it by sending `me.role === 'guest'`, `me.shared === true`, `me.named === false` in the snapshot. It sets `bbl.welcomed = true` first (shown once per device) and opens the "Welcome to the board" sheet: "<owner>'s board: every home run as it lands…" with the input **"What should the board call you?"** (`#grpWName`, max 24). "Start" → `POST /mlb/api/me/name` `{name}` → on OK `S.me.name = j.name, named = true`, sheet closes, toast "You're in, <name>." The same endpoint serves the Tools card "Your name here" for guests. Empty name is rejected client-side ("Type a name the board can call you.").

## 29. How the Odds view reads the odds object (reference)

* **Market column** (`oddsMarket`): `books.cons`, else `books.pin`, else `books.circa`, else the first bettable book. Pre-game it shows the live market with its freshness label; after first pitch it shows `close` ("close") or the last market ("last price"), labelled "Recorded". In play it shows the first actionable live quote among `cons, pin, circa, …live keys`.
* **Open column / "Opened −140 ▲12¢"**: `O.open || O.books.open`; for `f5`, `O.f5.open`. Cents = `oddsScale(now) − oddsScale(open)` where `oddsScale(o) = o < 0 ? −o : 200 − o`.
* **Best fresh**: best actionable price across bettable books, at the market's number when any book hangs it, else anywhere; ties count as best. Books flagged `oddsStale(L)` (no actionable selection in any market) are skipped.
* **Book columns**: every catalogue key except `cons`/`open` (31 − 2 = 29 columns in the samples); an unpriced book shows "—". BetMGM cells become `api/betmgm/go` anchors; others open the bet slip at that price.
* **Move column**: `spark.ml` sparkline + the open→now text; "steady" when no change.
* **Tickets · money**: `splits[mkt]` flipped to away/over-first.
* **Wind**: `wx.wind`/`wx.dir` pre-game; "Dome".
* **Model**: section 12 (`api/vas` reads).
* **Filters**: "Moving" = `|Δ ML| ≥ 15¢ || |Δ total| ≥ 0.5 || moves.length`; "Public heavy" = `splits[mkt].tix ≥ 65 || ≤ 35`; "My bets" = an open bet leg on the game.
* **Edge Finder**: sharp = `books.pin` else `books.circa` with a fresh pair observed ≤ 10 min ago; compares only at the same line; pushes from `api/keys`.
* **Live strip (top of Live)**: in play → first actionable live quote (`'Live'`), else `close` (`'Close'`) or last market (`'Pregame'`); final → `close` (`'Close'`) or market (`'Last'`).

## 30. Open questions

1. **Root-absolute paths.** bets.js calls `/api/bets`, `/api/bets/:id`, `/api/bets.csv`, `/api/me`, `/api/me/link|join|claim` and `/api/health` without the `/mlb` prefix, while `_board__portfolio.js` and the captured samples use `/mlb/api/bets` and `/mlb/api/health`. The service worker's shell list (`/`, `/app.css`, `/js/core.js`…) and `shareLineup`'s `${origin}/?players=` suggest the MLB app once lived at the site root. The new server must answer both forms with the MLB data (or redirect root `/api/bets*`, `/api/me*`, `/api/health` to `/mlb/api/…`). Confirm whether `/api/me` at the root should be MLB-scoped or shared across sports (portfolio keeps "path-scoped HttpOnly identity" per sport).
2. **Identity cookie and `/j/:token`.** The cookie name/scope that makes `me.role` guest vs owner, and how `/j/:token` sets it, are not visible in the front end. Also how `owner` (display name) is set.
3. **Live-game payloads.** Both captured games were final, so `atbats`, `pending`, `live` odds, and the SSE events `event`, `pending`, `unpending`, `remove`, `game`, `atbat`, `extras`, `odds`, `move`, `bets` were reconstructed from the handlers only. Field names inside `AtBat.pitches[]` (`n, type, mph, call, count, px, pz, top, bot, k`), `batter.today`, `pitcher.pitches`, `onDeck`/`inHole`, and `Pending` are inferred; exact `k` values (`B`/`S`/`X`) come from the legend classes.
4. **Snapshot re-send cadence.** The capture shows one `snapshot` at connect. Whether the server re-sends `snapshot` on day rollover (midnight) or after reconnects is implied by `S.today = d.date` handling but not observed.
5. **`odds_status` cadence** (~5 s in the capture) and whether it is sent when nothing changed.
6. **`api/odds?date=&refresh=1`** server behaviour (cooldown enforcement, `refresh.result` values) is only known from the client strings `error|partial|scheduled|historical`.
7. **`api/day` for a day with no games / far past dates**: shape is presumably the same with empty arrays; the client treats non-OK as an error toast. Does the server 404 for dates before the season?
8. **`api/manual` persistence scope**: "yours alone / only you see it" — per identity cookie or per device? GET returns `{pk:{book:Line}}`; the exact Line fields the server stores from the POST strings (`ml`, `t`, `seen`, maybe `rl`) are inferred from the counter list rendering (`L.ml`, `L.t.line`, `L.seen`).
9. **`reference`** was `null` in both samples; the Mark/history shapes (4.2) are inferred from the consumer only. `reference.model` is never passed on MLB.
10. **Bet record fields** (`placed`, `created`, `settled`, `net`, `clv`, `final`) come from the renderers; no populated `api/bets` sample exists in any sport.
11. **Missing static files** in the copy: `/mlb/icons/books/*.png` (book icons used by the bet slip), root `/icons/icon-192.png` (notification badge), and the `/j/*`, `/s/*` pages. Two service workers exist (`root/sw.js` push worker vs the legacy `mlb/sw.js` shell cache); `boot.js` registers `/sw.js`, so the root push worker is the one that ships.
12. **`health.odds.hosts` keys**: the Tools card expects exactly `api.actionnetwork.com`, `data.vsin.com`, `guest.api.arcadia.pinnacle.com`, `site.api.espn.com`; other hosts are ignored.
13. **Group/invite payloads** (section 18) have no MLB sample; field lists are from the renderers (`Person`, `Link`).
14. **`sources.owls`/`sources.sharp`** carry many fields (`websocketAccess`, `frameCounts`, `restChannels`, `rows`, `restRequests`, …) that the MLB page never reads; only `state`, `enabled`, `connection`, `streamHealthy`, `received_at`, `source_observed_at` matter. The site `/health.feeds.sharp` additionally needs `transportLatencyMs`, `lastFrameAt`, `lastReceivedAt`, `books.mlb[]`.
