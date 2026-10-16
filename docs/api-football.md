# Football boards ("Pick Six" = NFL, "Hook & Ladder" = NCAAF) — server API contract

Reconstructed from the surviving front end (`original/frontend/nfl/index.html`, `original/frontend/nfl/js/*.js`; the NCAAF copy under `original/frontend/ncaaf/` differs only in copy, constants and the storage prefix — section 12) and the captured responses in `original/samples/api/nfl/` and `original/samples/api/ncaaf/`. The `js/_board__*.js` files concatenate byte-for-byte into the shipped bundle `_b/6022676a1d93.js` (NFL) / `_b/2dd7b6125ec2.js` (NCAAF); `js/_board__wire.js` is the shim `/_board/wire.js` plus the board's own `js/core.js … js/security.js`, and `js/_board__activity.js` is `/_board/activity.js` plus `js/boot.js`.

Everything below is what the JavaScript reads or sends. Where a field's meaning is only visible in the sample, the sample value is given; where it is only visible in code, the code is quoted. Line numbers are into `original/frontend/nfl/js/_board__wire.js` unless prefixed (`activity.js`, `handoff.js`, `portfolio.js`, `portfolio-view.js`, `feeds.js`, `foundation.js`, `notifications.js`, `linesboard.js`).

---

## 0. Conventions

### 0.1 URL resolution

`index.html` sets `<base href="/nfl/">` (NCAAF: `/ncaaf/`). The board's own `api()` helper **strips a leading slash** before fetching:

```js
async function api(path, opts = {}) {                                                   // wire.js 1034
  const r = await fetch(path.replace(/^\//, ''), { ...opts, headers: { 'content-type': 'application/json', ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}
```

So `api('/api/bets')` fetches `api/bets`, which the `<base>` resolves to **`/nfl/api/bets`**. Every `api(...)` call and every bare `fetch('api/...')` / `new EventSource('api/stream')` in wire.js is therefore **sport-scoped** (`/nfl/…` or `/ncaaf/…`). Only the shared `_board__*` layers call site-wide absolute paths:

| Absolute path | Caller | Notes |
|---|---|---|
| `/health` | feeds.js 48 | Site-wide feed monitor (section 9.1). Not the sport `api/health`. |
| `/api/account/me`, `/api/account/preferences` | foundation.js 31, 17 | Site-wide account (section 9.2). |
| `/api/share` | portfolio-view.js 414 | Share-card link (section 9.3). |
| `/api/notifications`, `/sw.js` | notifications.js 64 | Module is defined (`BoardNotifications.mount`) but never mounted by the football bundle (section 9.4). |
| `/api/bets.csv` | wire.js 1796 | Dead branch: only rendered when `BoardPortfolioView` is missing; the shipped portfolio view links `/${sport}/api/bets.csv` (portfolio-view.js 331). |
| `/nfl/api/telemetry`, `/nfl/api/bet-links` | activity.js 7, handoff.js 23/28 | Built from `location.pathname.split('/')[1]`, i.e. explicitly sport-prefixed. |
| `/{sport}/api/bets`, `/{sport}/api/stream` | portfolio.js 167, 242 | The portfolio opens the **other** sports' logs/streams (`basePath = '/' + sport`). |
| `/j/:token`, `/s/:id`, `/account`, `/opportunities`, `/edges`, `/icons/icon-192.png` | wire.js 2945, portfolio-view.js 417, foundation.js 7, index.html, wire.js 946 | Root-level link routes and static files. |

Static files the page itself needs under the sport base: `index.html`, `_b/<hash>.css`, `_b/<hash>.js`, `manifest.webmanifest`, `icons/icon.svg`, `icons/icon-192.png`, `icons/icon-512.png`, `icons/apple-touch-icon.png`, `icons/books/{circa,stn,czr,mgm,sp,wg,wynn,dk,fd,pin}.png` (`BOOK_ICON`, 2408). The QR library is loaded from cdnjs at runtime (2805).

### 0.2 Transport conventions

* All JSON responses were `application/json; charset=utf-8`. Error bodies are JSON `{ "error": "<message>" }` with a non-2xx status; the UI shows `j.error` verbatim (slip errors, toasts, "Couldn't load this game", etc.). Two captured 404s were `text/plain` `Not found` (`api/group`, `api/invites`); the client tolerates that because `r.json().catch(() => ({}))` falls back to `Request failed (404)`.
* Every `api()` request carries `content-type: application/json`, even GETs, and no other header. There is **no CSRF header on sport APIs**; the only CSRF header in the app is `x-account-csrf` on the site-wide `POST /api/account/preferences` (foundation.js 17). Credentials are the browser default (`same-origin`); the portfolio's cross-path `EventSource` passes `withCredentials: true` (portfolio.js 242).
* Identity is a **per-device cookie** set by the server ("a random id in a secure cookie; nothing to sign up for", 2850). The JS never reads it; it only expects `api/me`, `api/bets`, `api/manual` and the stream's `bets`/`me` to be scoped by it.
* Clock: the client computes `S.offset = d.now - Date.now()` from every `snapshot` and `tick` (792, 882) and uses `serverNow()` for all freshness and "ago" math. `now` must be the server's wall clock in epoch **milliseconds**.
* Timestamps: `start`, `source_observed_at`, `provider_received_at`, `received_at`, `anchoredAt`, `injuryReport[].date`, `summary.inj[].rows[].date`, bet `placed` are ISO-8601 strings (`start` is minute-precision `2026-10-16T00:15Z`; the rest millisecond `…T04:35:00.000Z`). `now`, `at`, `wx.at`, `open.at`, `close.at`, `summary.at`, `injuryReport.at`, `keys.built`, bet `created`/`settled`, `moves[].t`, `spark`/`hist` point times, `people[].first/last/lastBet`, `links[].last`, `health.sources[].lastOk` are epoch milliseconds (numbers). `game.day` is `YYYY-MM-DD` (Eastern betting day).
* Odds are American integers; `100` prints as `EV`; `null` means "no price". `Math.abs(odds) < 100` is treated as "not a price" everywhere.
* Game ids are strings (ESPN event ids, `"401872995"`); team ids are strings (`"7"`); `rot` numbers are integers.
* Week ids are `${season}-${type}-${week zero-padded to 2}` (`2026-2-06`; the NCAAF calendar ends with `2026-3-999` "CFP"). The client never builds an id itself: it takes ids from `cal`, compares `api/week`'s `week.id` against the id it asked for, and routes `game` events by `g.wk`.

### 0.3 Vocabulary the server must supply

| Field | Values the JS tests for | Where |
|---|---|---|
| `game.state` | `'pre'`, `'in'`, `'post'`, `'off'` exactly. `isLive = state==='in'`, `isFinal = state==='post'`, `isPre = state==='pre'` (318–320); `'off'` = postponed/cancelled (clock label `g.detail \|\| 'Postponed'`, 349; Edge Finder/VAS/shopping skip it). Portfolio also accepts `'Live'`/`'Preview'` (portfolio.js 59–60). | 318–320, 349, 1463, 3960 |
| `game.detail` | Free text from ESPN: `'Final'`, `'Final/OT'`, `'10/18 - 9:30 AM EDT'`. Shown in the game-sheet header once not pre; used as the `'off'` label; portfolio regexes `/postpon\|cancel\|suspend/i` → phase `unknown`, `/delay\|warmup/i`. | 349, 2047, portfolio.js 58, 74 |
| `line.freshness`, quote `freshness` | `FRESH`, `AGING`, `STALE`, `SUSPENDED`, `CONFLICTED`, `UNVERIFIED` (also accepted as `{status}` objects). Labels: Aging/Stale/Suspended/Conflict/Unverified, or **Feed quote** (section 2.5). | 547–607, handoff.js 16 |
| quote `market_status` | `'active'` (lower-case) in every sample; the client upper-cases and accepts `ACTIVE`/`OPEN`/`TRADING` as live, `SUSPENDED`/`REMOVED`/`CLOSED`/`INACTIVE` → Suspended. handoff.js requires exactly `'active'`. | 553–557, handoff.js 15 |
| quote `validation_status` | `VALID`, `UNVERIFIED`, `SOURCE_CONFLICT`. | 551, 555, 586 |
| quote `reason_code` | `null`, `MISSING_SOURCE_TIMESTAMP`, `QUOTE_TOO_OLD` seen. The "Feed quote" path needs exactly `MISSING_SOURCE_TIMESTAMP`. | 587, handoff.js 20 |
| quote `source` / line `src` / `market_sources[*]` | `vsin`, `an`, `an1`, `pin`, `sharp`, `owls`, `espn`, `manual` (client adds `you`). UI names: sharp→"WebSocket API", owls→"Additional Coverage", vsin→"VSiN", an/an1→"Action Network", pin→"Pinnacle", espn→"ESPN", manual→"Manual entry". `L.src==='vsin'` → "via VSiN", `'pin'` → "Pinnacle feed" in the Every-book table (2223). | 661–663, 2223 |
| `integrity.markets[*].close_status` | `VERIFIED`, `PROVISIONAL`, `UNAVAILABLE` ("Verified close" / "Provisional close" / "Unavailable"). | 644–656, 690 |
| `…kickoff_basis` | `SCHEDULED_START`, `VERIFIED_ACTUAL_START`, `VERIFIED_ACTUAL_KICKOFF`, `ACTUAL_KICKOFF_UNAVAILABLE`, `EVENT_NOT_STARTED`. | 648–649 |
| `…reason_code` (resolution) | `EVENT_NOT_STARTED` (pending close → "Awaiting kickoff"), `ACTUAL_KICKOFF_UNAVAILABLE`, `SOURCE_CONFLICT`, `STALE_CLOSE`, `MISSING_CLOSE`, `POST_KICK_CONTAMINATION`, `MISSING_KICKOFF_TIMESTAMP`, `SUSPENDED_MARKET`, `REMOVED_MARKET`, `MISSING_SOURCE_TIMESTAMP`, `INVALID_INTEGRITY_JOURNAL`, `TIMESTAMP_CONFLICT`. | 650–653, 691 |
| `leg.integrity.eligibility_status` (or `.status`) | `VERIFIED_CLV`, `PROVISIONAL_CLV`; anything else (default `MISSING_ENTRY_SNAPSHOT`) excludes the leg from CLV. `price_clv_status`: `COMPARABLE`, `AVAILABLE` (also `VERIFIED_CLV`/`PROVISIONAL_CLV`) are "fine"; anything else is printed as `Price CLV: <status>`. | 616–623, 3689–3693, portfolio-view.js 69–72 |
| `integrity.retrospective_status`, `hist.classification` | `RETROSPECTIVE_MARKET_MOVE` (not read by the JS; the panel's copy says "RETROSPECTIVE MARKET MOVE"). | sample |
| `model.status` (NFL) | `OK` (read used), `WAIT` → "wait", `OFF` → "off", `LOADING` → "…", else "—". `model.total.tier`: `PROVEN` → tag *Provisional* copy, `PASS` → no read, anything else → "Lean" copy; `model.spread.status`: `UNPROVEN`. | 1575, 1587, 7471–7481 |
| `bet.status` / `leg.state` | `open`, `won`, `lost`, `push`, `void` (tmachine also tolerates `'win'`, 5230). | 1717, 1740, 2215, portfolio.js 12 |
| `me.role` | `'guest'` vs anything else (= owner). | 2943, activity.js 145 |
| `group/activity.events[].kind` | `joined`, `placed`, `won`, `lost`, `push`. | 3046–3058 |
| `moves[].kind` | `steam`, `key`, `flip`, `move`; `dir`: `home`, `away`, `over`, `under`; `mkt`: `s`, `t`. | 503–529 |
| `cal[].type` | `2` regular season, `3` postseason (both sports). | sample |
| Book keys | `cons`, `open` (pseudo-books) and the catalogue in section 2.6. | 198–199 |
| Market codes | `s`, `t`, `ml`, `h1s`, `h1t`, `tt` (board tab `h1` = `h1s`). | 288–294 |

### 0.4 Endpoint index

| # | Method | Path (resolved) | Called from | Purpose |
|---|---|---|---|---|
| 1 | GET (SSE) | `/nfl/api/stream` | live.js `connect` 876; portfolio.js 242 (other sports) | Snapshot + live updates (section 3). |
| 2 | GET | `/nfl/api/week?season=&type=&week=` | `openWeek` 826, `ensurePickerGames` 2624 | One week's games (section 4). |
| 3 | GET | `/nfl/api/game/:id` | `fetchGame` 1995, `sweatSeedDrive` 4327, `tmFetch` 4874 | Game sheet: history, summary, injuries (section 5). |
| 4 | GET / POST / DELETE | `/nfl/api/manual`, `?gid=&book=` | `loadMine` 753, `saveCounter` 2783, activity.js 261 | Numbers typed in at a window (section 6.1). |
| 5 | GET | `/nfl/api/keys` | `loadKeys` 1042 | Last season's margin/total histogram (6.2). |
| 6 | GET | `/nfl/api/health` | `renderTools` 1855, `grpLoadHealth` 2971 | Sport server health (6.3). |
| 7 | GET | `/nfl/api/lan` | `openPhone` 2797 | URL for the QR code (6.4). |
| 8 | GET / POST / PATCH / DELETE | `/nfl/api/bets`, `/nfl/api/bets/:id`, `/nfl/api/bets.csv` | `saveBet` 2707, activity.js 294–306, portfolio.js 167, portfolio-view.js 331 | Bet log (section 7). |
| 9 | GET / POST | `/nfl/api/me`, `/nfl/api/me/link`, `/nfl/api/me/join`, `/nfl/api/me/claim`, `/nfl/api/me/name` | account.js 2891–2923, group.js 3397 | Identity, device linking, display name (7.6). |
| 10 | GET / POST / DELETE | `/nfl/api/group`, `/nfl/api/group/activity[?since=]`, `/nfl/api/group/:uid`, `/nfl/api/group/person/:uid[?bets=1]`, `/nfl/api/group/sweep` | group.js | Owner's Admin Center (section 8). |
| 11 | GET / POST / DELETE | `/nfl/api/invites`, `/nfl/api/invites/:id` | group.js 3322, 3344, 3357 | Share links; opened at `/j/:token` (8.5). |
| 12 | POST | `/nfl/api/integrity/signals` | `recordDisplayedSignal` 719 | Immutable record of a displayed recommendation (6.5). |
| 13 | POST | `/nfl/api/telemetry` | activity.js 62–64 | Activity batches, fire-and-forget (6.6). |
| 14 | GET / POST | `/nfl/api/bet-links[?state=&ref=&app=1]` | handoff.js 23, 28 | Deep links into sportsbooks (6.7). |
| 15 | GET (navigation) | `/nfl/api/betmgm/go?g=&m=&s=` | `pxCell` 1559 | BetMGM redirect (6.8). |
| 16 | GET / POST | `/nfl/api/security/*`, `/nfl/api/security/all/*`, `/nfl/api/security/action` | security.js 7508–7513 | Owner Security Center (6.9). |
| 17 | GET / POST / PATCH / DELETE | `/api/notifications` (+ `/sw.js`) | notifications.js (not mounted) | Push alerts (9.4). |
| 18 | GET / POST | `/health`, `/api/account/me`, `/api/account/preferences`, `/api/share` | feeds.js, foundation.js, portfolio-view.js | Site-wide (section 9). |

Captured statuses (`_index.json`): `api/week` 200, `api/manual` 200 `{}`, `api/keys` 200, `api/bet-links` 400, `api/health` 200, `api/lan` 200, `api/notifications` 404, `api/me` 200, `api/bets` 200 `[]`, `api/group` 404 (text), `api/invites` 404 (text), `api/integrity/signals` 404, `api/telemetry` 404, `api/game` (no id) 404, `api/game/401872995` 200, `api/game/401872996` 200. The 404s on `group`/`invites`/`telemetry`/`integrity/signals`/`notifications` were captured as a guest with plain GETs; the JS only hits most of them as the owner or with POST, so the captures prove the paths were routed but not their success shapes.

---

## 1. The week object

Returned as `snapshot.week` on the stream and as `api/week`'s `week`. The client stores it as `{ meta: { id, season, type, week, label, detail, tracked }, games: Map(id → game), moves }` (`putWeek`, 782–788).

| Field | Type | Meaning / use | Example | Null/missing |
|---|---|---|---|---|
| `id` | string | Week id; must equal the matching `cal[].id` (`openWeek` rejects the response otherwise, 828) and every game's `wk`. | `"2026-2-06"` | required |
| `season` | int | | `2026` | copied into meta only |
| `type` | int | `2` regular, `3` post. | `2` | copied into meta only |
| `week` | int | | `6` | copied into meta only |
| `label` | string | Board title, Live headline ("Week 6"), picker label. | `"Week 6"`, `"Super Bowl"`, `"CFP"` | falls back to `'The board'` / `'This week'` |
| `detail` | string | Date range under the week nav. | `"Oct 14-20"` | falls back to label |
| `games` | game[] | Section 2. Must be an array (`Array.isArray(j.week.games)`, 828). | 14 games | required |
| `moves` | move[] | Week-wide recent line moves; merged into `S.moves` (newest first, max 120, 807). | `[]` | `w.moves \|\| []` |
| `at` | object | Per-source last-poll time, ms: `{espn, an, a1, wx, vsin, pin, owls, sharp}`. Only the stream's `tick.at[weekId]` is read by the UI (`an`, `vsin`; section 3.3); the week's own `at` is not read. | `{"espn":1792125223513,"an":1792125237590,"a1":…,"wx":…,"vsin":…,"pin":…,"owls":0,"sharp":…}` | ignored |

---

## 2. The game object

Identical in `snapshot.week.games[]`, `api/week`, `game` stream events (packed, section 3.5) and `api/game/:id`'s `game` (sample key sets are equal). Every key below is present in every sample game (NFL week 6/7, NCAAF week 7/8), with `null` for "not applicable".

### 2.1 Top level

| Field | Type | Meaning / how the UI uses it | Example | Null/missing tolerance |
|---|---|---|---|---|
| `id` | string | ESPN event id. Keys the games Map, `data-open`, `#game/<id>`, `api/game/<id>`. Deep links are matched with `/^game\/(\d+)$/` (activity.js 169) and `/^#tm\/(\d+)/` (5416), so ids must be digit strings. | `"401872995"` | required |
| `start` | ISO string | Kickoff. `Date.parse`d for sorting, windows, "Sun 1:00 PM", chart kickoff line; `etHour`/`etDay` in `America/New_York`. | `"2026-10-16T00:15Z"` | required even when `tbd` |
| `tbd` | bool | Time not set: labels "TBA"/"Time TBA" (335, 350, 4036). | `false` | falsy ok |
| `day` | `YYYY-MM-DD` | Eastern **betting day** (held to 5 AM ET): `todayGames = allGames().filter(g => g.day === todayET() \|\| isLive(g))` (1092). | `"2026-10-15"` for a 00:15Z kickoff | required for the Live tab |
| `state` | string | `pre`/`in`/`post`/`off` (0.3). | `"post"` | required |
| `final` | bool | Not read (the JS uses `state`). | `true` | ignored |
| `half` | bool | Halftime: `clockLabel` → "Halftime", `remaining` → 0.5, Sweat hides the field. | `false` | falsy ok |
| `detail` | string\|null | ESPN status text (0.3). | `"Final/OT"` | `g.detail \|\| ''` |
| `period` | int | 0 before kickoff; 1–4; 5 = OT, n>5 = `${n-4}OT`. Live with `!g.period` → "Starting". | `5` | 0/undefined ok |
| `clock` | string | Game clock; `${quarter} ${clock}`. | `"0:00"` | `g.clock \|\| ''` |
| `secs` | int | Seconds left in the current period (`remaining` uses `g.secs ?? 900`; VAS "inside two minutes" uses `< 120`). | `0` | defaults 900 |
| `neutral` | bool | "Neutral site" tag; VAS context. | `false` | falsy ok |
| `confGame` | bool | "Conference game" tag. | `false` | falsy ok |
| `note` | string\|null | Shown as a tag. | `"NFL London Games"` | null ok |
| `tv` | string\|null | Network. | `"Prime Video"`, `"CBSSN"` | null ok |
| `venue` | object\|null | `{name, city, st?, indoor}`; `name` and `city` are shown (2043, 7355); `indoor` is **not** read (weather uses `wx.dome`). | `{"name":"Empower Field at Mile High","city":"Denver","st":"CO","indoor":false}`; London has no `st` | `g.venue?.name` |
| `home`, `away` | team | Section 2.2. | | required |
| `poss` | `'home'`\|`'away'`\|null | Ball possession (live). | `null` | null ok |
| `sit` | object\|null | Live situation (2.3). | `null` | `g.sit \|\| {}` |
| `last` | string\|null | Last play text (sliced to 80/120/140 chars). | `null` | null ok |
| `lastType` | string\|null | Last play type; VAS turnover regex `/^(INT\|FUM\|FUMR\|TO)/i` (6359). | `null` | null ok |
| `lastYl` | `[from, to]`\|null | Yard-line span of the last play for the field animation (NFL `fieldSVG` only, 468; the NCAAF copy dropped it). | `null` | null ok |
| `wx` | object\|null | Weather (2.9). | `{"temp":52,"wind":5,"gust":16,"dir":"NE","pop":0,"src":"Open-Meteo","at":1792108304673}` or `{"dome":true}` | `g.wx \|\| {}` |
| `wk` | string | Week id. **Required on `game` stream events**: `const w = S.weeks.get(g.wk); if (!w) return;` (885). | `"2026-2-06"` | required |
| `rot` | `{home, away}`\|null | Rotation numbers; shown only when `0 < v < 10000` ("anything else in the feed is an internal id", 323). Board sort tiebreak on `rot.away`. | `{"home":110,"away":109}` | `g.rot?.[side]` |
| `books` | map | Pregame lines per book key (2.4). | 12 keys in NFL wk 6 | `g.books?.[k]`; `{}` ok |
| `live` | map\|null | In-game lines per book key, same Line shape with `is_live:true`. Preferred keys `cons` then `dk` (389, 1275, 4357, 4391). | `null` (no live game in any sample) | `g.live?.[k]` |
| `mkt` | Line | Market consensus **current** line, with `at` (ms). Drives `favSide`, the Board phone column default, "moved since open", sweat pregame chance. | `{"s":2.5,"so":[100,-110],"t":40.5,"to":[-110,-110],"ml":[125,null],"integrity":{…},"at":1792125300000}` | `g.mkt?.s` |
| `open` | Line\|null | Opening line with `at`. "Opened +2 ▲0.5", biggest-move glance, Board "Open" column, book table "Open" row (2201). | `{"s":2,"so":[-110,-110],"t":42,"to":[-110,-110],"ml":[110,-135],"integrity":{…},"at":1791756300000}` | `g.open?.s` |
| `close` | Line\|null | Canonical closing line (+ `close_status`, `kickoff_basis`, `resolver_version`). Only honoured when `g.integrity` exists: `canonicalClose(g) { if (!g?.integrity) return null; return g.close \|\| null; }` (611–615). Feeds ATS results, hero "at the close", Sweat watch legs, kickoff toast. | `{…,"at":1792109400000,"close_status":"PROVISIONAL","kickoff_basis":"SCHEDULED_START","resolver_version":"clv-integrity-v1"}`; `null` while pre | null ok |
| `model` | object\|null | Model read (2.7). | see 2.7 | `g.model && …` |
| `integrity` | object | `{ markets, thresholds, retrospective_status }` (2.6). Its mere presence gates `close`. | | required for close/CLV |
| `splits` | object | `{s, t, ml}` each `{tix, money}` or `null` (2.8). | `{"s":{"tix":41,"money":38},"t":{"tix":82,"money":76},"ml":{"tix":22,"money":21}}` | `g.splits?.s?.tix` |
| `tt` | object\|null | Team totals `{home:{pts, over, under, integrity}, away:{…}}` (2.8). | `{"home":{"pts":19.5,"over":-116,"under":-104,…}}` | null ok |
| `h1` | map | First-half lines per book (`s`/`so`/`t`/`to`, `ml` null; integrity keys `h1s`/`h1t`) (2.8). | keys stn, dk, fd, mgm, circa, boom, czr, sp, wynn, pin | `g.h1 \|\| {}` |
| `opens` | map\|null | Each book's own opener `{s, t, ml:[home, away]}` (home perspective) → "opened −2" under the book name (2224). | `{"circa":{"s":1.5,"t":42,"ml":[null,-145]},…}` | `g.opens?.[k]?.s` |
| `pinLimit` | number\|null | Pinnacle **pregame** max risk; "limit $100,000" (2258), Edge Finder low-limit caveat (`< 5000` low, `< 3000` tiny). Never shown on a live card. | `100000` | null ok |
| `pinLive` | object\|null | Pinnacle live child matchup: `{ line: Line(is_live:true, src:'pin', snapshot_ids, market_sources), limit, age }`. VAS merges it as `live.pin` (6171) and reads `src.pin?.limit` (6620). | `{"line":{"s":null,…,"ml":[-104,-114],…},"limit":10000,"age":null}` | null ok |
| `prob` | `{home}`\|null | Live win probability 0–1 (hero "win chance", `drama`). | `null` | `g.prob?.home` |
| `tickets` | int\|null | Public ticket count ("Bets tracked"; hero interest; `drama`). | `212439` | `g.tickets \|\| 10` |
| `fpi` | number\|null | ESPN FPI home win probability 0–1 → "ESPN FPI reference" row (2249–2253). | `0.468` | null ok |
| `spark` | `{s:[[t,v]…], t:[[t,v]…]}` | Sparkline points (ms, home spread / total). Not necessarily time-sorted in the sample. | `{"s":[[1791773436223,1.5],…],"t":[…]}` | `g.spark?.s` |
| `moves` | move[] | This game's recent moves (2.10): "Moving" filter, "Steam" badge within 3 h, Edge caveat "Line moved in the last hour". | `[]` | `g.moves \|\| []` |
| `_w`, `_s` | int, string | Only on **packed** stream games (`2`, `"nfl"`); stripped by `BoardWire.unpackGame`. | | absent on `api/week`/`api/game` |
| `actual_start_at` | ISO | Optional; tmachine prefers it to `start` and labels "Actual kickoff" (4738, 4827). | — | not in samples |
| `pinLiveLimit`, `livePin`, `live[book].age`, `live.pin.limit` | | Optional VAS inputs ("will use if the server ever sends them", 6042–6046). | — | not in samples |

### 2.2 Team object (`home`, `away`)

| Field | Type | Use | Example (NFL / NCAAF) |
|---|---|---|---|
| `id` | string | Follow list (`S.follow` holds team ids), `summary.inj[].team` / `drives[].team` matching (`String(g[g.poss].id)`, 4330). | `"7"` / `"2229"` |
| `abbr` | string | Everywhere. | `"DEN"` / `"FIU"` |
| `name` | string | Search. | `"Denver Broncos"` |
| `short` | string | `teamName = t.short \|\| t.loc \|\| t.abbr`. | `"Broncos"` / `"FIU"` |
| `loc` | string | Search, fallback name. | `"Denver"` |
| `mascot` | string | Not read. | `"Broncos"` |
| `color`, `alt` | hex\|null | End-zone fill; broadcast.js card tint (`--ta`/`--th`). | `"#0a2343"`, `"#fc4c02"` |
| `logo` | URL | `<img>`; hidden on error. | `https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/den.png` |
| `conf` | string | NFL: division name used for both conference and division filters (`'AFC West'`; AFC/NFC filters test `startsWith`). NCAAF: conference (`'SEC'`, `'C-USA'`, `'FCS'`…), filter equality. Hero shows it when both teams share it. | `"AFC West"` / `"C-USA"` |
| `div` | string | NFL only; not read. | `"AFC West"` |
| `fbs` | bool | NCAAF only; not read. | `true` |
| `rank` | int\|null | Rank tag; NCAAF `top25` filter; hero interest. | `null` / `7` |
| `rec` | string | Record. | `"4-2"` |
| `score` | int | 0 before kickoff (the UI prints nothing while pre). | `17` |
| `q` | int[] | Per-period scores; `[]` pre. First-half legs use `q[0]+q[1]` (375); VAS half margin needs length ≥ 2. | `[0,14,0,3,0]` |

### 2.3 Situation object (`sit`)

Read at 460–486, 1016–1018, 6152–6160, 7164. All fields optional.

| Field | Type | Meaning |
|---|---|---|
| `yl` | 0–100 | Yards from the **home** goal line (ESPN convention; "left end zone is the home team's", 458). |
| `dist` | int | Yards to go. |
| `down` | 1–4 | Down (`s.down > 0` enables the down-and-distance line). |
| `to` | `[home, away]` | Timeouts left (pips; NFL `fieldSVG` only). |
| `rz` | bool | Red zone (toast "Red zone", counts in "N in the red zone"). |
| `text` | string | Full situation, "2nd & 9 at SF 19". |
| `short` | string | "2nd & 9". |
| `spot` | string | "SF 19". |

### 2.4 Line object (one book's prices) and the market codes

Used for `books[k]`, `live[k]`, `h1[k]`, `mkt`, `open`, `close`, `pinLive.line`, `hist.open`, `hist.close`, manual numbers.

| Field | Type | Meaning | Example |
|---|---|---|---|
| `s` | number\|null | **Home spread**: negative = home favoured. `sideOf(L,'s','home') = {line: L.s, odds: L.so[0]}`, `'away' = {line: -L.s, odds: L.so[1]}` (290). `favSide: g.mkt.s < 0 ? 'home' : > 0 ? 'away' : null` (368). The favourite prints as `fmtPts(-Math.abs(s))`. | `2.5` (= SEA −2.5 at DEN) |
| `so` | `[home, away]` | Juice on each side of the spread. | `[100, -110]` |
| `t` | number\|null | Total. | `40.5` |
| `to` | `[over, under]` | Juice on the total. | `[-110, -110]` |
| `ml` | `[home, away]` | Moneylines; either may be `null`. | `[125, -145]` |
| `integrity` | object | Per-market, per-side quote evidence: `{ s:{home,away}, t:{over,under}, ml:{home,away} }` for full-game lines; `{ h1s:{home,away}, h1t:{over,under} }` for `h1[k]`; `{ tt:{over,under} }` inside `tt[side]`. Each side is a Quote (2.5) or `null`. **Without it the price is "Unverified" and cannot be tapped** (section 2.5). | |
| `market_sources` | `{s, t, ml}` | Source tag per market (display only, not read). | `{"s":"vsin","t":"vsin","ml":"vsin"}` |
| `is_live` | bool | `false` in `books`, `true` in `live`/`pinLive.line`. Not read at line level (the quote's `is_live` is). | `false` |
| `src` | string | Source tag for the whole line (0.3). | `"vsin"` |
| `freshness` | string | Line-level freshness; fallback when the quote has none (549). | `"FRESH"` |
| `age_ms` | int\|null | Not read at line level. | `94289` |
| `reason_code` | string\|null | | `null` |
| `source_observed_at` | ISO\|null | | `"2026-10-16T04:35:00.000Z"` |
| `provider_received_at` | ISO | Only on `sharp`-sourced lines (fd). | `"2026-10-16T00:15:09.281Z"` |
| `market_status` | string | | `"active"` |
| `at` | ms | Only on `mkt`, `open`, `close`, `hist.open/close`, manual numbers. `open.at` → "Opened <weekday>" (2149, 2223). | `1792125300000` |
| `close_status`, `kickoff_basis`, `resolver_version` | | Only on `close`/`hist.close`. | `"PROVISIONAL"`, `"SCHEDULED_START"`, `"clv-integrity-v1"` |
| `snapshot_ids` | `{mkt:{side:id}}` | Seen on `pinLive.line`; fallback for `quoteSnapshotId` (582). | |
| `limit`, `age` | | On `live.pin` (= `pinLive`): Pinnacle live limit, true age ms. | `10000`, `null` |
| `m`, `seen` | | **Client-added** on manual numbers (`m:true, src:'you', seen:L.at`, 762). A feed line with `seen > L.at` beats the typed number; no sample line carries `seen`, so typed numbers always win until the device deletes them. | |

Market codes: `s` spread, `t` total, `ml` moneyline, `h1s`/`h1t` first-half spread/total (the Board's `h1` tab means `h1s`), `tt` team total (leg-only; `leg.team` = `home`/`away`). Sides: `home`/`away` for `s`, `ml`, `h1s`; `over`/`under` for `t`, `h1t`, `tt`. The derived `canonical_market_key` is `` `${sport}:${eventId}:${market_type}:${period}:-` `` with `period` `first_half` for `h1*` else `full_game` (wire shim 33–38); team totals use the team in the last slot (`nfl:401872995:tt:full_game:home`).

Book keys seen in `books`: `cons` (market consensus, named "Market"), `open` (opening pseudo-book, "Open"), `fd`, `dk`, `mgm`, `circa`, `boom`, `czr`, `stn`, `sp`, `wynn`, `pin`. Also in the catalogue/provenance map: `wg` (Westgate). `cons`/`open` are never bettable and never counted as "best". `bestOf` (305) scans `visibleBooks()` only, so a book absent from the `books` catalogue is never "best" even if it appears in `g.books`.

### 2.5 Quote evidence object (one side of one market)

The per-side records inside `integrity`, `integrity.markets[*].open/current/close`, `hist.*.integrity`, `leg.integrity.entry/close`. Long keys below; the stream packs them (3.5).

| Field | Type | Meaning / use | Example |
|---|---|---|---|
| `snapshot_id` | string | Immutable id. **Required for a price to be bettable** (`quoteSnapshotId`, `edgePrice`, `legFrom.entry_snapshot_id`). | `"033d924f…"` (64 hex) |
| `pair_id` | string | Same on both sides of a two-way market; `quotePairCanDevig` requires equality (574). | `"0bff97018e193a69"` or `"sharp:fd:…:point_spread:2.5"` |
| `american_odds` | int | Must equal the Line's `so/to/ml` entry for that side (576, 596, 708). | `100` |
| `line_value` | number | Absent on `ml`; spread sides are mirror images (`qa.line_value === -qb.line_value`, 579), totals equal. Must equal the Line's `s`/`t`. | `2.5` / `-2.5` |
| `is_live` | bool | Must match `isLive(g)` or the quote is Unverified (558). | `false` |
| `market_status` | string | `'active'`. | |
| `validation_status` | string | `VALID` needed for freshness; `UNVERIFIED` + `MISSING_SOURCE_TIMESTAMP` + `source:'sharp'` = "Feed quote". | `"VALID"` |
| `reason_code` | string\|null | | `null` |
| `source` | string | Source tag. | `"vsin"` |
| `source_observed_at` | ISO\|null | The clock freshness is measured from. | `"2026-10-16T04:35:00.000Z"` |
| `provider_received_at` | ISO | Delivery time (sharp feed). | |
| `freshness`, `age_ms` | | Server's own read; see algorithm below. | `"FRESH"`, `94289` |
| `canonical_event_id`, `canonical_market_key`, `market_type`, `selection`, `sportsbook`, `period` | strings | Position fields; derived on the wire. `quotePairCanDevig` requires both sides to agree on event id, market key, market type, period, sportsbook, source and observed time (571–574). | `"401872995"`, `"nfl:401872995:s:full_game:-"`, `"s"`, `"home"`, `"mgm"`, `"full_game"` |
| `bet_link` | `{provider, id, book}` | Present on sharp-feed quotes; handoff.js turns the price into a sportsbook deep link (6.7). | `{"provider":"sharp","id":"98328560547685","book":"fd"}` |
| `conflict`, `source_conflict`, `timestamp_conflict`, `conflicted`, `missing_from_source`, `max_age_ms`, `timestamp_kind` | optional | Any conflict flag → CONFLICTED / not eligible for handoff. | not in samples |
| Extra keys on the full snapshot records in `hist.*` and `pinLive.line` | | `provider_event_id`, `fixtureId`, `sport`, `team`, `optionMarketId`, `optionId`, `received_at`, `scheduled_start_at`, `actual_start_at`, `actual_start_verified`, `actual_start_source`, `provenance_hash`, `observed_repeat_of` — not read. | |

**Freshness, as the client computes it** (`quoteFreshness`, 547–563) — the server's `freshness` is only partly trusted:

1. If `market_status` (quote or line) upper-cased is `SUSPENDED/REMOVED/CLOSED/INACTIVE`, or supplied freshness is `SUSPENDED` → `SUSPENDED`.
2. If `conflict`, or `validation_status === 'SOURCE_CONFLICT'`, or supplied `CONFLICTED`/`SOURCE_CONFLICT` → `CONFLICTED`.
3. `UNVERIFIED` if: no quote for that side; no evidence (`snapshot_id` + `validation_status === 'VALID'`); the line is a typed number (`L.m`); `source_observed_at` is missing, unparsable or in the future; `market_status` not in `ACTIVE/OPEN/TRADING`; supplied freshness `UNVERIFIED`; or (game given, not final) `is_live !== isLive(g)`.
4. Otherwise `age = serverNow() - source_observed_at`; `limit = isLive(g) ? thresholds.live_ms : thresholds.pregame_ms` (defaults 30 000 / 600 000, overridable by `g.integrity.thresholds`); `STALE` if `age > limit` or supplied `STALE`; `AGING` if `age >= limit * aging_ratio` (0.5); else `FRESH`.

`quoteCanAct` = FRESH or AGING. Only actionable quotes get a `<button data-bet>`; everything else renders as a dead `<span>` with a status chip (`Aging`, `Stale`, `Suspended`, `Conflict`, `Unverified`, or **`Feed quote`** when `quoteIsDeliveryOnly`: `source==='sharp'`, `validation_status==='UNVERIFIED'`, `reason_code==='MISSING_SOURCE_TIMESTAMP'`, `source_observed_at==null`, a parseable `provider_received_at` not in the future, `market_status==='active'`, no conflicts, `is_live` boolean matching the game). Consequence for the rebuilt server: **a quote without a real `source_observed_at` can never be bet on from the board**, even if `freshness` says FRESH. In the captured board every `an`/`pin`/`sharp`-sourced full-game price (DraftKings, FanDuel, Pinnacle, `cons`, `open`) was `UNVERIFIED` with `reason_code: MISSING_SOURCE_TIMESTAMP`; `an1` quotes (DraftKings/FanDuel first-half lines) did carry `source_observed_at` and read `STALE`/`QUOTE_TOO_OLD`; only the VSiN-sourced Nevada books (`mgm`, `circa`, `boom`, `czr`, `stn`, `sp`, `wynn`) were `FRESH`.

### 2.6 `integrity` and the per-market resolution

`g.integrity = { markets, thresholds: {pregame_ms, live_ms, aging_ratio}, retrospective_status }`. `markets` is keyed `"<mkt>:<side>"` for `s:home, s:away, t:over, t:under, ml:home, ml:away, h1s:home, h1s:away, h1t:over, h1t:under` (`canonicalResolution` also accepts a nested `markets[mkt][side]`, 609).

| Field | Type | Use | Example |
|---|---|---|---|
| `close_status` | string | Provenance panel chip; `VERIFIED` → "Verified close", `PROVISIONAL`, `UNAVAILABLE`. | `"PROVISIONAL"` |
| `kickoff_basis` | string | | `"SCHEDULED_START"` |
| `reason_code` | string\|null | `EVENT_NOT_STARTED` with no close → "Awaiting kickoff". | `"ACTUAL_KICKOFF_UNAVAILABLE"` |
| `open` | Quote\|null | "Opening" column. | |
| `current` | Quote\|null | "Current" column; also the **pre-game CLV-so-far** reference on bet cards (`l.line - current.line_value`, 1726–1732) and tmachine's close marker. | |
| `close` | Quote\|null | | |
| `current_freshness`, `close_freshness` | `{status, age_ms, reason_code}` | Fallback status when `current` is suppressed (687–689). | `{"status":"FRESH","age_ms":94300,"reason_code":null}` |
| `canonical_event_id`, `market_type`, `selection`, `sportsbook`, `source`, `actual_start_at` | | Not read. | |
| (hist only) `close_snapshot_id`, `open_snapshot_id`, `current_snapshot_id`, `resolver_version`, `resolved_at`, `scheduled_start_at`, `resolution_id`, `latest_snapshot` | | Present in `api/game` `hist.integrity.markets`; not read. | |

In the pre-game sample: `close_status:"UNAVAILABLE"`, `reason_code:"EVENT_NOT_STARTED"`, `close:null`, `close_freshness:{status:"UNVERIFIED",age_ms:null,reason_code:"MISSING_CLOSE"}`.

### 2.7 `model`

NFL (`js/model.js`, `modelMargin` 1574, `modelPanel` 7467):

| Field | Type | Use | Example |
|---|---|---|---|
| `status` | `OK`/`WAIT`/`OFF`/`LOADING` | Board "Model" column word when no read; everything else requires `OK`. | `"OK"` |
| `note` | string | Tooltip / "No total read" copy. | `"Reads start once both teams have played their previous game, the way the model was tested."` (WAIT), `"Game not in the model schedule."` (OFF) |
| `model` | string | Not read. | `"nfl-vas-portable-v1"` |
| `fairMargin` | number | **Home minus away** ("favourite is home when > 0", 1572); Model column spread = `-fairMargin` for home; 1st-half = half of it. | `-3.947` |
| `fairTotal` | number | Model total. | `43.88` |
| `sd` | number | Not read on the client (comment: margin SD 13.66). | `13.658` |
| `winHome` | 0–1 | Home win chance for the fair moneyline; falls back to a normal at `WIN_SIGMA`. | `0.3695` |
| `spread` | `{status}` | Not read beyond presence. | `{"status":"UNPROVEN"}` |
| `total` | object | `tier` (`PROVEN`/`PASS`/other), `label`, `move`, `direction` (`up`/`down`), `openTotal`, `fairOpen`, `expected`, `currentTotal`, `anchoredAt` (ISO), optional `note`. The Model-read card prints "expects it to rise/fall from `openTotal` toward `expected`" and compares `currentTotal - openTotal`. | `{"tier":"PROVEN","label":"Provisional","move":-1.06,"direction":"down","openTotal":42.5,"fairOpen":41.42,"expected":41.44,"currentTotal":40.5,"anchoredAt":"2026-10-12T04:17:37.766Z"}` |

NCAAF reads a different shape: `g.model.margin` (or `g.model.move.margin`) and `g.model.total` (ncaaf wire.js 1551–1583); `status`/`note` are still read for the column word. The NCAAF week-8 sample only has `{"status":"OFF","note":"Game not in the model schedule."}`; week 7 had 21 `OK` reads (shape not recoverable from the truncated capture).

### 2.8 `splits`, `tt`, `h1`, `opens`

* `splits.s = {tix, money}` are **home-side** percentages (0–100); `splits.t` are **over-side**; `splits.ml` home-side. Either number may be `null`; the whole market may be `null`. `signals()` (428) flags a reverse line move when `tix ≥ 60` or `≤ 40` and the spread moved ≥ 1 the other way, and "bigger bets" when `|money − tix| ≥ 12`.
* `tt = { home: {pts, over, under, integrity:{tt:{over,under}}}, away: {…} }` or `null`; `pts` is the team total, `over`/`under` the prices. Quotes carry `sportsbook:"cons"`, key `…:tt:full_game:home`.
* `h1[book] = Line` with `ml:[null,null]` and `integrity:{h1s:{home,away}, h1t:{over,under}}` (period `first_half`). Books differ from `books` (Westgate none, Boomer's rare).
* `opens[book] = {s, t, ml:[home, away]}` — that book's first number, home perspective.

### 2.9 `wx`

`{temp (°F), wind (mph), gust (mph), dir ("NE"), pop (% rain), cond ("Sunny", optional), src ("Open-Meteo"), at (ms)}` or `{dome:true}` or `null`. Thresholds: Board "Wind N" at ≥ 10 (table) / ≥ 12 (phone rows, hero), hot at ≥ 18; Weather watch and VAS at `wind ≥ 15` or `gust ≥ 25`.

### 2.10 Move object (`week.moves[]`, `game.moves[]`, stream `move`, `hist.moves[]`)

No sample contains a move; shape from 503–529, 904–910, 986–994, 1225–1240, 4804–4829:

| Field | Type | Use |
|---|---|---|
| `id` | string | Dedupe key in `mergeMoves`. |
| `t` | ms | Time; cards show for 20 min, alerts only if within 5 min, "Steam" badge within 3 h. |
| `gid`, `wk` | string | Game and week ids (`move` events: `S.weeks.get(m.wk)`). |
| `mkt` | `'s'`\|`'t'` | |
| `kind` | `steam`\|`key`\|`flip`\|`move` | Words: Steam / Key number / Favorite flipped / Big move. |
| `verified` | bool | `steam` reads as "Steam" only when `verified === true` ("confirmed across two independent feeds"); otherwise "Line move · N books". |
| `books` | string[] | Book keys that moved. |
| `sources` | string[] | Feeds that confirmed it ("N feeds"). |
| `from`, `to` | number | Home spread / total before and after. |
| `dir` | `home`\|`away`\|`over`\|`under` | Direction ("toward <team>"). |
| `key`, `onto` | int, bool | Key number crossed and whether the line landed on it ("Onto 3" / "Through 3"). |
| `matchup`, `home`, `away` | strings | `"SEA @ DEN"` and abbreviations, used when the game is not loaded. |
| `secs` | int | Seconds the steam move took (tmachine). |

---

## 3. `GET api/stream` (Server-Sent Events)

Opened once at boot (`connect()`, 876) and reopened by `reconnect()` when the tab becomes visible with no message for 20 s, on `pageshow` from bfcache, or when a 10-second poller sees no message for 30 s (918–922). The captured stream starts with `retry: 2000` and sends `: ping` comments; it carries no `id:` fields. Every event's `data` is one JSON object; the handler marks the connection alive on **any** named event (878) — comments do not count, so the server must emit a `tick` at least every ~30 s or the client will reconnect in a loop.

### 3.1 `event: snapshot` (first message)

```json
{"now":1792125397430,"season":2026,"cal":[…],"def":"2026-2-06","cur":"2026-2-06","tracked":["2026-2-06","2026-2-07"],
 "week":{…},"books":[…],"bets":[],"liveMs":8000,"me":{"role":"guest","name":"","named":false,"owner":"","shared":true}}
```

| Field | Type | Meaning / use (`loadSnapshot`, 790–806) | Null/missing |
|---|---|---|---|
| `now` | ms | `S.offset = now - Date.now()`. | required |
| `season` | int | `S.season`; used verbatim in `api/week?season=`. | required |
| `cal` | entry[] | The whole season calendar, in order. Entry: `{type, week, label, detail, start, end, id}` (`start`/`end` ISO, not read). Drives the week nav (prev/next by index), `api/week` parameters (`type`, `week`), picker "next week", and `S.cal.find(c => c.id === S.boardWeek)` titles. NFL sample: 22 entries (18 regular + 4 post, `2026-2-01…2026-3-04`); NCAAF: 17 (`…2026-3-999` "CFP"). | `d.cal \|\| []` |
| `def` | string | **Default week id** — the board the app shows (`S.boardWeek = S.def` when nothing chosen, 803; `defWeek()` feeds the Live tab's glance and "biggest move"). | required |
| `cur` | string | Current calendar week id; only a fallback for the picker's "next week" search (2584). | ok if equals `def` |
| `tracked` | string[] | Week ids the server keeps live on this stream. `allGames()` only includes weeks whose `meta.id` is in `S.tracked` (1090) — so the Live tab, Edge Finder, Sweat, VAS and the picker see **only tracked weeks**. | `d.tracked \|\| []` |
| `week` | week | The default week's full payload (section 1), **packed** (3.5). Stored with `meta.tracked = true`. Only one week travels in the snapshot. `game` events for the other tracked week are **dropped** until the board has loaded it (`if (!w) return;`, 885–886); once `api/week` has stored it with `tracked:true`, the stream keeps it current and `openWeek` never refetches it. | `if (d.week)` |
| `books` | book[] | The sportsbook catalogue (2.6 list below). Replaces `S.books` (`d.books \|\| S.books`). | keep previous |
| `bets` | bet[] | This device's whole bet log (section 7). | `d.bets \|\| []` |
| `liveMs` | ms | Live update cadence: "updates every 8s" label (1180) and game-sheet poll interval `Math.max(8000, liveMs)` (2004). | default 8000 |
| `me` | object | `{ role, name, named, owner, shared }` (section 11). | keep default `{role:'owner',name:'',named:true,owner:'',shared:false}` |

`books[]` entry (sample order: circa, pin, stn, boom, czr, mgm, sp, wg, wynn, dk, fd, then 18 feed-less keys bet365, betonline, hardrock, betr, bovada, novig, 1xbet, ps3838, betrivers, betus, bet105, bookmaker, lowvig, mybookie, stake, thescore, thunderpick, versus):

| Field | Type | Use | Example |
|---|---|---|---|
| `key` | string | Map key into `g.books`/`live`/`h1`/`opens`; `data-bk`; `bookName(k)`. | `"circa"` |
| `name` | string | Full name (slip select, tooltips, "Where to bet"). | `"Circa Sports"` |
| `short` | string | Column header / chips. | `"Circa"` |
| `color` | hex\|null | Column dot. | `"#E03131"` |
| `vegas` | bool | Nevada book: appears in "Where to bet", counter sheet, **Edge Finder/VAS bettable set** (NFL: `visibleBooks().filter(b => b.vegas)`, 3964; NCAAF uses all visible books). | `true` |
| `sharp` | bool | "S" tag; `['pin','circa']` are hard-coded as the sharp anchors regardless. | `true` |
| `site`, `ios` | URL\|null | "Open site" / "Get the app" links; `canBetAt`. | |
| `feed` | bool | "Live on the board" vs "Counter numbers"; `feeds` count in the board subtitle (`S.books.filter(b => b.feed).length`, 1472); counter sheet defaults to the first feed-less Vegas book. | `true` |

Every catalogue entry becomes a Board column ("a book with nothing on this slate shows dashes rather than vanishing", 1483) unless the user hides it, so the list length is a UI decision the server makes.

### 3.2 `event: tick` (every ~2 s in the capture)

```json
{"now":1792125398346,"live":0,"at":{"2026-2-06":{"espn":1792125223513,"an":1792125237590,"a1":1792125218114,"wx":1792122752361,"vsin":1792125376054,"pin":1792125053454,"owls":0,"sharp":1792125387398},"2026-2-07":{…}}}
```

`S.offset` is recomputed; `S.liveCount = d.live` (unused); `S.at = d.at || S.at`. `renderFreshness` prints " · feed polled Ns ago" from `Math.max(at[boardWeek].an, at[boardWeek].vsin)` (1703–1707); VAS reads `at[g.wk].an` (6611). Keys per week: `espn`, `an`, `a1`, `wx`, `vsin`, `pin`, `owls`, `sharp` (ms; `0` = never).

### 3.3 `event: game`

One full game object (section 2), **packed**, with `wk`. Handler (883–895): unpack; find `S.weeks.get(g.wk)` (drop if the week is not loaded); re-merge typed numbers; diff prices against the previous copy for the 2.4-second flash; replace the game; run `watchGame(prev, cur)` alerts (kickoff, cover flips on scored plays, red zone); refresh an open game sheet; dispatch `hl:game` (Sweat, VAS trails). The three captured `game` events were complete pre-game objects (ids 401872996/401872997/401873006, all 46 keys incl. `_w`/`_s`), i.e. the lost server re-sent the whole game rather than a delta when something changed.

### 3.4 `event: touch`, `event: move`, `event: bets`

* `touch` — `{ id, wk, …partial }`: a deep merge into the held game (objects merge recursively, arrays and scalars replace; `id`/`wk` skipped, 897–903). Intended for clock-only re-observations ("a book re-observed the same price"). Not in the capture.
* `move` — one move object (2.10) with `gid` and `wk`; merged into `S.moves` and the week's `moves`, then `announceMove` toasts/chimes when alerts cover that game and `m.t` is within 5 minutes (904–910, 986–994).
* `bets` — the **complete** bet list for this device (same as `api/bets` GET). `S.bets = list.filter(b => !pendingDeletes.has(b.id))`; status transitions open→won/lost/push/void produce "Winner/Lost/Push/Void" toasts (911, 1022–1031). **This is the only path that updates the active sport's bets**: `saveBet` (2707) and the void/delete actions do not mutate `S.bets` beyond the optimistic delete, so the server must push a `bets` event after every bets mutation and after grading.

The portfolio layer (portfolio.js 256–280) listens to the *other* sports' streams for `snapshot` (`data.bets`, `data.week.games`), `bets` and `game` only, and expects unpacked-or-packed games with an `id`.

### 3.5 Packing (`/_board/wire.js`, VERSION 2)

Only stream payloads are packed (`snapshot.week.games[]` and `game` events; "`/api/week` and `/api/game` stay plain", shim line 12). A packed game carries `_w: 2` and `_s: "<sport>"`; `BoardWire.unpackGame` is idempotent (keys on `_w`). Packing rewrites every Quote inside `books/live/h1/tt[*].integrity[mkt][side]`, `mkt/open/close.integrity[mkt][side]` and `integrity.markets[*].{open,current,close}`:

| Long key | Short | Long key | Short |
|---|---|---|---|
| `snapshot_id` | `i` | `conflict` | `c` |
| `pair_id` | `p` | `source_conflict` | `C` |
| `american_odds` | `o` | `timestamp_conflict` | `T` |
| `line_value` | `l` | `bet_link` | `b` |
| `is_live` | `L` | `canonical_event_id` | `e` |
| `market_status` | `m` | `canonical_market_key` | `k` |
| `validation_status` | `v` | `market_type` | `mt` |
| `reason_code` | `r` | `selection` | `sl` |
| `source` | `s` | `sportsbook` | `sb` |
| `source_observed_at` | `t` | `period` | `pd` |
| `provider_received_at` | `d` | `timestamp_kind` | `tk` |
| `freshness` | `f` | | |
| `age_ms` | `a` | | |

Derived fields (`canonical_event_id`, `sportsbook`, `market_type`, `selection`, `period`, `canonical_market_key`, `market_status`, `validation_status`) are omitted when they equal the value implied by the quote's position (event = `String(g.id)`, book = map key, market/side = integrity keys, period from the market, `market_status:'active'`, `validation_status:'VALID'`); a field that was **absent** in the source travels as a comma list in `_` (e.g. `"_":"m,v"`), and a different value travels explicitly. Line-level fields (`s`, `so`, `t`, `to`, `ml`, `src`, `freshness`, …) are **not** packed. Sample packed quote: `{"i":"39e6…","p":"sharp:fd:…:point_spread:2.5","o":-105,"l":2.5,"L":false,"v":"UNVERIFIED","r":"MISSING_SOURCE_TIMESTAMP","s":"sharp","d":"2026-10-16T00:15:09.281Z","f":"UNVERIFIED","b":{"provider":"sharp","id":"98328560547685","book":"fd"}}`. The rebuilt server may send unpacked games (the client passes them through); if it packs, it must use this exact map.

---

## 4. `GET api/week?season=<int>&type=<int>&week=<int>`

Called when the board navigates to a week that is not tracked (or whose load failed) (`openWeek`, 809–841), and by the manual-bet picker for the next calendar week (2624). `season` is `S.season`; `type` and `week` come from the matching `cal` entry. 15-second client timeout.

Response (sample `api_week_season_2026_type_2_week_6.json`):

| Field | Type | Use |
|---|---|---|
| `now` | ms | Not read here. |
| `tracked` | bool | Stored as `meta.tracked`. `false` → board subtitle adds " · archive"; a truthy value makes `openWeek` skip re-fetching ("the stream keeps it fresh", 816). Both captured weeks were `true`. |
| `week` | week | Section 1, **unpacked**. Validation: `r.ok && j.week?.id === requestedId && Array.isArray(j.week.games)` — otherwise "The schedule could not be loaded…". |

Error copy on failure: "Week unavailable" / "Schedule unavailable" / "Could not load this week" with a "Retry week" button.

---

## 5. `GET api/game/:id`

Opened with the game sheet, then polled every `max(8000, liveMs)` ms while live, else every 60 s (2004); the Line Time Machine re-fetches every 60 s and 8 s after a live change (4868–4906); Sweat mode reads it once per game to seed the drive (4322–4334). 404 body `{"error":"Not found"}` for an unknown id (captured `api/game` without id).

Response (samples 401872995 final, 401872996 pre):

| Field | Type | Use | Null tolerance |
|---|---|---|---|
| `now` | ms | Not read. | |
| `game` | game | Same shape as section 2 (key sets identical to the week's). Replaced on every stream update while the sheet is open. | required |
| `hist` | object\|null | Line history for the chart and Time Machine (5.1). | `null` → "Loading history…" |
| `summary` | object\|null | ESPN game summary (5.2). | `null` → live panel/injury vectors skipped |
| `injuries` | object\|null | Injury Matrix (5.3). | `null` → matrix skipped |
| `injuryReport` | object\|null | League injury report (5.4). | `null` → panel skipped |
| `reference` | object\|null | Openers & closes for `LinesBoard` (5.5). `null` in both samples. | `null` → panel skipped |

### 5.1 `hist`

| Field | Type | Meaning | Example |
|---|---|---|---|
| `b` | map | `book → { s: [[t, homeSpread, homeJuice]…], t: [[t, total, overJuice]…], ml: [[t, homeML, awayML]…] }`, time-sorted, one point per change (tmachine: "juice is stored for the home side (spread) or the over (total)", 5200). Keys in the sample: `dk, czr, circa, fd, cons, open, mgm, pin, stn, boom, wynn, sp`. `cons` is the "Market" series and the chart's leader. | `[[1790218122987, 1.5, -105], …]` |
| `l` | `{s: [[t,v]…], t: [[t,v]…]}` | In-game consensus line (dashed after kickoff). | 38/40 points on the final game; `[]` pre |
| `open` | Line + `at` | Opening market line (`H.open[mkt]`, `H.open.at`). | |
| `close` | Line + `at`, `close_status`, `kickoff_basis`, `resolver_version` \| null | | `null` pre |
| `moves` | move[] | Markers on the chart / "What moved" log (2.10). | `[]` |
| `recent` | array\|null | Not read. | `[]` / `null` |
| `legacy_open`, `legacy_close` | `{s,t,ml,at}`\|null | Not read. | |
| `classification` | string | Not read. | `"RETROSPECTIVE_MARKET_MOVE"` |
| `integrity` | `{markets}` | Same resolution map as 2.6 with the extra ids/`latest_snapshot`; not read (the sheet uses `game.integrity`). | |

### 5.2 `summary`

| Field | Type | Use | Example |
|---|---|---|---|
| `at` | ms | Not read. | |
| `wp` | number[] | Home win probability per play, **0–100**; chart when `length > 2`. | `[46.9, 44.6, …]` (201 points) |
| `inj` | `[{team, rows:[{id,name,pos,status,date}]}]` | ESPN headline injuries, ≤ 5 per team; `team` is the team id string. VAS QB gate: `pos === 'QB'` and status matching `/^(out\|injured reserve\|ir\b\|suspension\|suspended)/i` voids branches; `/^(doubtful\|questionable\|probable\|day)/i` warns (6394–6395). | `{"team":"7","rows":[{"id":"4241820","name":"Sam Ehlinger","pos":"QB","status":"Out","date":"2026-10-15T23:08Z"}]}` |
| `box` | map | `statKey → {label, home, away}` strings; the order used is `yardsPerPlay, totalYards, netPassingYards, rushingYards, turnovers, thirdDownEff, firstDowns, possessionTime, totalPenaltiesYards` (2329); extra keys ignored. Only present once the game has stats. | `{"firstDowns":{"label":"1st Downs","home":"13","away":"24"},…}` |
| `scoring` | `[{q, clock, team, type, text, a, h}]` | Last 8 shown, newest first; `a`/`h` are the running away/home scores. | `{"q":1,"clock":"6:31","team":"26","type":"FG","text":"Jason Myers 55 Yd Field Goal ","a":3,"h":0}` |
| `drives` | `[{team, desc, result, score, q, start, end, yds, plays}]` | Sweat reads the **last** drive: must have `team === String(g[g.poss].id)`, no `result` (in progress), and `start` like `"SEA 29"`/`"50"` (4329–4332). | |
| `last5` | `[{team, games:[{date, opp, at, res, score}]}]` | Not read. | `{"team":"30","games":[{"date":"2026-09-13T17:00Z","opp":"CLE","at":"vs","res":"W","score":"34-10"}]}` |
| `fpi` | `{home}` | Pre-game only; not read (the game's own `fpi` is). | `{"home":0.586}` |

### 5.3 `injuries` (Injury Matrix, NFL `modelPanel`)

`{ home: row[], away: row[] }`, row = `{name, pos, status, group, pid, share (0–1 snap share), pMiss (0–1), weight, effect}`. The table prints name, pos, status, `share`%, `pMiss`%, `weight.toFixed(2)`; `group`, `pid`, `effect` are not read.

### 5.4 `injuryReport`

`{ at (ms), source ("espn_league_injuries"), away: row[], home: row[] }`, row = `{name, pos, status, date (ISO), comment, type, returnDate}`. The panel prints status, name, pos, comment and "N min ago" from `date` (first 14 rows per side); "Players listed as Active are left out" is a server-side rule.

### 5.5 `reference` (not in samples; `refLinesPanel` 2813–2832 + linesboard.js)

Expected `{ open: { book: { s|t|ml: { line, prices: [a, b], observed_at: [isoA, isoB] } } }, close: {…same…}, history: { book: { s|t|ml: [[t, line, price]…] } } }`. `prices[0]`/`observed_at[0]` are the home/over side; moneyline rows use `LinesBoard.noVig([home, away])`. `history` points: `[t, line, price]`, and for `ml` the implied home win chance is taken from `p[2]`.

---

## 6. Small sport endpoints

### 6.1 `api/manual` — numbers typed in at a window (private to the device)

* `GET api/manual` (boot, 753) → `{ "<gid>": { "<bookKey>": Line } }` or `{}`. The Line needs `s, so, t, to, ml, at` (ms); the client marks it `m:true, src:'you', seen:at`. Typed numbers appear with a thin outline, "typed in", "typed N min ago", and are **never** actionable (`L.m` → UNVERIFIED), never used as sharp anchors, and excluded from the market median.
* `POST api/manual` body (2783): `{"gid":"401872995","book":"wg","s":-3.5,"so":[-110,-110],"t":51.5,"to":[-110,-110],"ml":[-150,130]}` — `s` is the home spread (negative when the home side is the favourite the user picked), `so`/`to`/`ml` are `[home, away]` / `[over, under]` / `[home, away]`; any of `s`, `t`, `ml[i]` may be `null`. Response: the stored Line **including `at`** (it is written straight into `S.mine[gid][book]`). Toast: "<Book> number saved. It shows on your board only."
* `DELETE api/manual?gid=<gid>&book=<bookKey>` (activity.js 261) → any 2xx JSON.

### 6.2 `GET api/keys`

`{"season":2025,"n":286,"margin":{"0":1,"1":16,"3":46,…},"total":{"16":1,…},"built":1790036168327}` — last season's count of games by exact final margin (`margin[m]`) and by exact total (`total[t]`, not read). `n` is the game count. Used by the Key-numbers tool/panel ("How often N NFL-vs-NFL games in 2025 ended by exactly each margin"), the learn card and Edge Finder's key-number bumps. Loaded once; a failure leaves `S.keys = null` and the UI shows "Loading last season's margins…" / generic copy. NCAAF: `n:808`, copy says "FBS-vs-FBS".

### 6.3 `GET api/health` (sport)

Polled by the Tools tab every 15 s (1853–1855) and by the owner's Admin Center (2971). Fields the UI reads:

| Field | Use |
|---|---|
| `sources` | `host → {lastOk (ms), lastErr, fails, pausedFor (ms)}`. Tools lists `site.api.espn.com`, `api.actionnetwork.com`, `data.vsin.com`, `guest.api.arcadia.pinnacle.com`, `api.open-meteo.com` (1928–1939): "OK" when `lastOk && !lastErr`, "Error" when `lastErr`, else "…", plus "N min ago". Admin: `pausedFor > 0` → "backing off Ns", `fails > 0` → "N failed tries", quiet after 10 min. Sample also has `geocoding-api.open-meteo.com`. |
| `clients` | "N phones connected". |
| `weeks[0]` | `{id, games, matched, at, live}` → "14/14 games matched". |
| everything else (`ok`, `season`, `def`, `cur`, `vas`, `integrity`, `polling`, `owls`, `sharp`, `vsin`) | Not read by the football UI. Sample sizes: `vas` (model build status, proof tables), `integrity` (snapshot/journal counters, thresholds), `polling` (`"espn 2026-2-06": {running, attempts, failures, lastStartedAt, …}`), `vsin: {t, stamp:"10/16/2026 12:40 AM ET"}`. |

### 6.4 `GET api/lan`

`{"urls":["https://nfl-ncaaf-production.up.railway.app"],"public":true,"port":5061}` (NCAAF port 5062). "Open on iPhone" draws a QR for `urls[0]`; `public:true` → "This link works anywhere", else "Your phone needs to be on the same Wi-Fi". `port` not read.

### 6.5 `POST api/integrity/signals`

Body (718): `{"event_id":"401872995","model_version":"edge-existing-v1"|"vas-existing-v1","feature_version":"observed-quotes-and-historical-keys-v1","prediction_created_at":"<ISO now>","features_as_of":"<ISO now>","entry_snapshot_id":"<quote snapshot_id>","predicted_probability":0.53,"predicted_line":null,"direction":"home|away|over|under","strength":0.021}`. Success must return `{ signal: { signal_id: "…" } }` — the client caches `RECORDED` per `model|snapshot|p|ev` key and only then renders the Edge row / VAS card / badge / slip edge; any other response renders "Recommendation unavailable: immutable signal evidence could not be saved." (captured as a guest GET: 404).

### 6.6 `POST api/telemetry` (activity.js)

Fire-and-forget, `keepalive`, or `navigator.sendBeacon` on hide/exit. Body `{"events":[{"kind":"visit_open","t":1792125000000,"route":"live","vid":"v_…","data":{"ctx":{visible,vw,vh,sw,sh,dpr,tzo,touch,tz,locale,langs,standalone}}}, {"kind":"page_view",…}, {"kind":"app_action","data":{"action":"APP_BACKGROUND"}}, {"kind":"click","data":{"label":"OPEN_GAME"}}, {"kind":"client_error"}]}` — max 20 events per batch, 120 per minute. Routes: `live board bets tools games homers following mine odds edges week game replays` (+ `tab:<route>` click labels); actions `APP_FOREGROUND APP_BACKGROUND PAGE_EXIT ONLINE OFFLINE`; clicks `OPEN_GAME OPEN_REPLAYS PLAY_REPLAY REPLAY_SPEED OPEN_TICKET OPEN_SPORTSBOOK CLOSE_DIALOG CHANGE_MARKET CHANGE_FILTER CHANGE_WEEK CHANGE_THEME CHANGE_ALERTS OPEN_PHONE OPEN_SUPPORT OPEN_RESULTS`. Responses are ignored (captured GET: 404).

### 6.7 `api/bet-links` (handoff.js)

* `POST api/bet-links` body `{"state":"nv","refs":[{"provider":"sharp","id":"98328560547685","book":"fd"},…]}` (≤ 24 refs) → `{"links": { "<state>|<provider>|<book>|<id or url>": value | null }}` where value = `{ url, appUrl?, type: "outcome"|"event"|"homepage", reason?: "REGION_SELECTION_UNAVAILABLE", state }`. `null` means "no link" (cached 15 s, click shows "This sportsbook has no link for this selection right now."); a value is cached 55 s. Captions: "Open single bet" / "Open game at sportsbook" / "Open sportsbook" / "Open sportsbook · check selection" / "Open NV sportsbook · find selection".
* `GET api/bet-links?state=nv&ref=<urlencoded JSON bet_link>[&app=1]` — the fallback `href` of every handoff anchor; must redirect to the book (the server "validates state before any outbound navigation"). Captured without parameters: 400 `{"error":"Invalid link request"}`.
* The anchor only replaces a price cell when the quote is eligible: has `bet_link` with `book !== 'cons'`, `market_status==='active'`, no conflict flags, boolean `is_live`, `|odds| ≥ 100`, freshness not SUSPENDED/STALE/CONFLICTED, and either a `source_observed_at` within `max_age_ms` (default 30 s live / 600 s pre) with FRESH/AGING, or the sharp "delivery-only" case within 30 s live / 120 s pre. `board.betting-state` (localStorage) holds the two-letter state (default `nv`).

### 6.8 `GET api/betmgm/go?g=<gid>&m=<mkt>&s=<side>`

The BetMGM column renders a real `<a target="_blank">` to this path (1559) with `m ∈ s,t,ml,h1s` and `s ∈ home,away,over,under`; the server redirects to BetMGM Nevada. The board also opens the bet slip on the same tap.

### 6.9 `api/security/*` (owner only, security.js)

`GET api/security/overview|devices|sessions|ips|security|relationships|audit|query?q=&uid=&sid=&user=&ip=&kind=&sev=&risk=`, `GET api/security/device/:id|session/:id|ip/:hash|user/:id`, `GET api/security/all/<same>` (aggregate across apps), `POST api/security/action` `{"action":"block_device|unblock_device|require_reauth|revoke_session|disable_user|enable_user|revoke_user|require_reauth_user","target":"<id>"}`. Field expectations are in 7562–7679 (`activeUsers, activeDevices, …, per, apps, env, commit`; devices `did, users, ua, os, ipCount, sessions, last, risk, riskWhy, blocked`; sessions `sid, deviceId, userId, ips, multiIp, reqs, created, revoked, active`; ips `ipHash, devices, users, events, first, last`; timeline events `t, kind, sev, route, method, status, user, uid, ipHash, app, data{signal|action|cls,msg}`). In THE.BOARD the per-sport Admin/Security tabs are redirected to the terminal-injected owner link (`index.html` inline script), so this surface only renders when `#security` is reached directly.

---

## 7. Bets (`api/bets`, `api/bets/:id`, `api/bets.csv`) and identity (`api/me*`)

### 7.1 Bet object

| Field | Type | Use | Null tolerance |
|---|---|---|---|
| `id` | string | Keys everything (`data-void`, `data-del`, `pendingDeletes`, share). | required |
| `status` | `open`\|`won`\|`lost`\|`push`\|`void` | Tabs, grading toasts, stats (`void` excluded from records and limits). | required |
| `legs` | leg[] | ≥ 1; `legs.length > 1` = parlay ("N-leg parlay"). | required |
| `placed` | ISO\|null | Wager time (user-editable in the slip); `Date.parse(b.placed) \|\| b.created` for limits/CLV ordering; "Placed Oct 15". Portfolio treats timezone-less strings as unknown. | falls back to `created` |
| `created` | ms | Server creation time. | |
| `settled` | ms\|null | "settled 2 hr ago"; results sorted by it. | null while open |
| `stake` | number | Dollars. | required |
| `odds` | int | Ticket odds (single = the leg's; parlay = combined). | |
| `book` | string | **Display name** as typed/selected: `bookFull(key)` ("BetMGM"), `"Other"`, or `""`. Grouped as "By book"; portfolio normalises aliases. | `''` ok |
| `note` | string | | `''` ok |
| `net` | number\|null | Profit/loss once graded (`fmtMoney(b.net, true)`). | null tolerated |
| `uid`, `name` | string | Only in the owner's group ledger (`api/group/activity.bets[]`). | |

### 7.2 Leg object

| Field | Type | Meaning |
|---|---|---|
| `gid` | string | Game id. |
| `mkt` | `s`\|`t`\|`ml`\|`h1s`\|`h1t`\|`tt` | |
| `side` | `home`\|`away`\|`over`\|`under` | |
| `line` | number\|null | The bettor's number **from that side's perspective** (`legFrom` uses `sideOf`: an away leg at a home spread of +2.5 stores `line: -2.5`). `null` for `ml`. |
| `odds` | int | Price taken (defaults −110 when the book had none). |
| `book` | string | Book **key** (`''` for cons/open/unknown). |
| `live` | bool | Taken in-game. |
| `entry_snapshot_id` | string\|null | The quote's `snapshot_id` at tap time; nulled when the user edits line/odds/book. |
| `label` | string | "DEN +2.5", "Over 40.5", "SEA ML", "DEN 1H +1.5", "1H Over 20.5", "DEN o19.5" (`legLabel`, 2351). |
| `matchup` | string | `"SEA @ DEN"` (away @ home abbreviations). |
| `start` | ISO | Kickoff. |
| `state` | `open`\|`won`\|`lost`\|`push`\|`void` | Set by the grader. |
| `team` | `home`\|`away` | Team totals only. |
| `placed` | ISO | Optional per-leg wager time (tmachine). |
| `final` | `{a, h}` | Optional final score for settled legs (share card). |
| `entry_record` | `{sportsbook, entry_created_at}` | Optional; CLV detail fallback. |
| `integrity` | object | CLV evidence: `eligibility_status`/`status`, `line_clv_points`, `clv_fair_probability_pp`, `clv_ev_pct`, `entry` (Quote), `close` (Quote, or `{snapshot, kickoff_basis}`), `entry_freshness{status}`, `close_freshness{status}`, `reason_code`, `kickoff_basis`, `resolution{kickoff_basis}`, `price_clv_status`. Only `VERIFIED_CLV` legs count toward averages. |

### 7.3 Endpoints

| Call | Request | Response |
|---|---|---|
| `GET api/bets` | portfolio.js 167 (`accept: application/json`, `cache: no-store`, `redirect: error`) for the **other** sports; the active sport comes from the stream. | `bet[]` (captured `[]`). Must be JSON (content-type checked); 401/403 → "Open this sport to sign in."; duplicate ids with different content → error. |
| `POST api/bets` | 2707: `{"legs":[{gid,mkt,side,line,odds,book,live,entry_snapshot_id,label,matchup,start}],"placed":"<ISO>|null","stake":100,"odds":<combined, parlays only>,"book":"BetMGM"|"Other"|"","note":""}` | The created bet with `id` (used for the Undo DELETE). Errors shown in `#slErr`. The list itself arrives via the stream's `bets` event. |
| `PATCH api/bets/:id` | `{"status":"void"}`, Undo `{"status":"open"}` (activity.js 294–295). | 2xx JSON. |
| `DELETE api/bets/:id` | 6 s after tap (activity.js 306), or Undo after save (2710). | 2xx JSON. |
| `GET api/bets.csv` | `<a download>` from the portfolio (`/${sport}/api/bets.csv`). | CSV attachment (not captured). |

Grading, `net`, leg `state`, `settled`, `final` and `integrity` are server-side ("It grades itself when the game ends"). Sweat's payout rule mirrors it: pushed/voided legs drop out and the rest multiply at their own prices (4397–4402).

### 7.4–7.6 Identity: `api/me`, `api/me/link`, `api/me/join`, `api/me/claim`, `api/me/name`

| Call | Body | Response / use |
|---|---|---|
| `GET api/me` | — | `{"role":"guest","name":"","bets":0,"claimable":0}`. `claimable > 0` shows the owner "Claim" box ("N bets from before logs were private"). `role`/`name` here are not read (the stream's `me` is). |
| `POST api/me/link` | `{}` | `{ code: "ABCD1234", exp: <ms epoch> }` — an 8-character one-use code shown as "ABCD 1234", countdown from `exp` (10 minutes). |
| `POST api/me/join` | `{ "code": "ABCD1234" }` (whitespace removed, ≥ 8 chars) | `{ moved?: <int> }` → "Linked. This device now shares that log, and brought N bets with it." The server must re-point this device's cookie identity to the other log. |
| `POST api/me/claim` | `{ "code": "<owner code>" }` | `{ claimed?: <int> }` → "Moved N bets into your log…" or "Nothing left to claim." |
| `POST api/me/name` | `{ "name": "Mike" }` (≤ 24 chars, trimmed, non-empty) | `{ name }` → `S.me.name = r.name`, `named = true`. Guests only (the card is hidden for owners). |

---

## 8. The owner's group (`api/group*`, `api/invites*`, `/j/:token`)

Visible only when `S.me.role !== 'guest' && S.me.shared` (section 11). Polled every 20 s while the Admin tab is open (3331). Both base paths answered `404 Not found` (text/plain) to the guest capture.

### 8.1 `GET api/group`

`{ people: person[] }`. Person (3160–3265): `uid` (device id), `name`, `via` (invite label), `last` (ms; "here now" within 15 min), `first` (ms), `open` (open bet[] with `stake`), `won`, `lost`, `net`, `risk`. Missing → `[]`.

### 8.2 `GET api/group/activity` and `GET api/group/activity?since=<ms>`

Full form (3081) → `{ people: stats[], bets: bet[], capped?: bool, betsTotal?: int, now?: ms }`. `stats` per uid: `uid, name, self (this device), n (bets), won, lost, push, net, clvN, clvAvg, clvBeat (0–1), clvStatus ('VERIFIED_CLV' required to show), perWeek, medStake, maxStake, streak, streakKind ('won'|'lost'), lastBet (ms), last, first, via, dev (device description), addr (address text), opens (open count)`. `bets` are every tracked bet with `uid` and `name`, newest first (ledger shows 200). Slim form with `since` (3034, polled every 45 s by the owner while visible and alerts on) → `{ now, events: [{kind, name, dev?, stake?, legs?, book?, net?, uid, t}] }`; the watermark `now` is saved in `ps.grpseen`.

### 8.3 `GET api/group/:uid`

`{ name, bets: bet[] }` for one device, newest first (3274–3312).

### 8.4 `DELETE api/group/person/:uid[?bets=1]`, `POST api/group/sweep`

Clear one device (and its bets when `bets=1`, chosen when the device has `n > 0`); sweep clears every unnamed device with no bets → `{ cleared: <int> }`.

### 8.5 `api/invites`

* `GET api/invites` → `{ base: "https://host", links: [{ id, token, label, uses, last (ms) }] }`. Share URL = `` `${base || location.origin}/j/${token}` ``; opening `/j/:token` lets that phone in for good.
* `POST api/invites` `{ "label": "Mike" }` (≤ 40 chars, may be empty) → `{ token, label, … }`.
* `DELETE api/invites/:id` → 2xx; "Anyone using it is signed out."

---

## 9. Site-wide endpoints the football page calls

### 9.1 `GET /health` (feeds.js, every 5 s)

Reads `status.feeds.sharp` / `status.feeds.owls` (fallback `status.oddsFeed` for owls): `enabled`, `streamHealthy`, `connection` (`'polling'` → "Polling", `'displaced'` → "Connection in use"), `transportLatencyMs`, `lastFrameAt` (ISO) / `lastReceivedAt` (ms), `books[sport]` (array → "N streaming"/"N additional"). Sample: `{"ok":true,"app":"nfl.ncaaf","oddsFeed":{…},"feeds":{"sharp":{"provider":"sharp","enabled":true,"connection":"polling","streamHealthy":false,"books":{"nfl":["draftkings","fanduel"],…},"lastReceivedAt":1792125966250,"transportLatencyMs":null,…},"owls":{…},"reference":{…},"injuries":{…}}}`.

### 9.2 `GET /api/account/me`, `POST /api/account/preferences` (foundation.js)

`GET` → `{ account: { id, username, name, owner, createdAt, preferences: { region: "NV", books: ["stn","boom","mgm"], sports: [...], focusMode: false, booksSet: true }, entitlement: {...} }, csrf, ownerAccess, passkeysAvailable, billing, importSports }` or non-OK for a signed-out device (the page then works device-only). `POST` sends the **whole** `preferences` object with header `x-account-csrf: <csrf>` and expects `{ preferences }` back; `books`/`booksSet`, `region`, `focusMode` are the keys the boards write.

### 9.3 `POST /api/share` (portfolio-view.js 414)

`{ "image": "<base64 PNG 1080×1350>", "sport": "nfl", "title": "DEN +2.5 +100", "text": "…" }` → `{ url: "https://<host>/s/<22 url-safe chars>" }` (validated by regex; anything else → no link).

### 9.4 `/api/notifications` (notifications.js, **not mounted** by the football bundle)

`GET` → `{ enabled, rules: { sports, books, minEV, cooldown }, supportedBooks: [], subscriptions: [], publicKey }`; `POST { subscription, rules }`; `PATCH { enabled:false } | { rules }`; `DELETE { id: sha256(endpoint) }`; service worker `/sw.js` scope `/`. Captured GET: 404 `{"error":"Not found"}` — safe to omit.

---

## 10. localStorage / sessionStorage

All board keys go through `store` with the prefix **`ps.`** (NFL) / **`hl.`** (NCAAF) and are JSON-encoded (126–128). Shared THE.BOARD layers use unprefixed keys.

| Key | Written by | Value |
|---|---|---|
| `ps.theme` | boot, and read inline in `<head>` before paint | `'dark'` (default) / `'light'` / `'auto'` |
| `ps.alerts` | boot | `'off'` / `'mine'` / `'all'` |
| `ps.mkt` | boot | Board market `'s'`/`'t'`/`'ml'`/`'h1'` |
| `ps.phBook` | boot | Phone-board column: `'mkt'` or a book key |
| `ps.filter` | boot | Filter id (`'all'`, `'mine'`, `'bets'`, `'moving'`, `'live'`, `'edges'`, conference/division names; NCAAF adds `'top25'`) |
| `ps.bseg` | boot | `'open'`/`'settled'`/`'stats'` |
| `ps.hiddenBooks` | boot | book key[] |
| `ps.follow` | boot | team id[] |
| `ps.unit` | boot | number (default 100) |
| `ps.tab.v2` | boot | last tab |
| `ps.parlay` | views | `{ at: ms, legs: leg[] }` (kept 24 h, ≤ 12 legs) |
| `ps.kelly` | kelly | `{ bankroll, frac, capPct, minEdge, round }` |
| `ps.limits` | limits | `{ day, week, brk, until }` (cross-tab `storage` event) |
| `ps.hitSort` | hitlist | `'p'`/`'time'` |
| `ps.edgeWeak`, `ps.edgeMarks` | edge | bool |
| `ps.sweatWatch` | sweat | game id[] |
| `ps.bookspeed` | vas | `{ bookKey: { s: ms[], at } }` |
| `ps.grpseen` | group | ms watermark for `api/group/activity?since=` |
| `ps.ok`, `hl.ok` (local), `ps.heal`, `hl.heal` (session) | index.html | **Removed at load** (legacy keys) |
| `tb_myBooks`, `tb_myBooks_pending`, `tb_bookView` | mybooks.js | starred book keys; pending-sync flag; `{ mineOnly, order }` |
| `tb_sheetFold`, `tb_boardSort` | linesboard.js | `{ nfl: { "<section title>": bool } }`; `{ nfl: 'time'|'gap' }` |
| `board.betting-state` | handoff.js | two-letter state, default `nv` |
| `board.ticket-draft` | handoff.js | `{ sport, gid, market, side, book, label, line, odds, created }` (24 h) |
| `board.focus`, `board.dad` | foundation.js, dad.js | `'1'`/`'0'`; `'0'` disables the walker |
| `board.last-subsecond` (session) | feeds.js | `{ ms, at }` |

Nothing in storage is sent to the server except as described above (`grpseen` only as a query parameter).

---

## 11. `me.role`, `me.shared`, `tracked`

`S.me` defaults to `{ role: 'owner', name: '', named: true, owner: '', shared: false }` until the snapshot arrives (171); the sample snapshot sent `{"role":"guest","name":"","named":false,"owner":"","shared":true}`.

| Condition | Effect |
|---|---|
| `isOwner() = S.me?.role !== 'guest'` (2943) | Owner: no "You on this board" (name) card in Tools. Guest: name card shown; `ownerLabel()` uses `S.me.owner` ("the person who runs this board" when empty). |
| `canAdmin() = S.me?.role !== 'guest' && !!S.me?.shared` (activity.js 145) | Shows the Admin tab/nav and allows `#admin`; polls `api/group/activity?since=` for toasts; loads `api/group`, `api/invites`, `api/health`, `api/group/activity`. A guest typing `#admin` is sent to Live. |
| `me.named` | Set true after `api/me/name`; not otherwise read. |
| `me.name` | Pre-fills the name field. |
| `snapshot.tracked` (ids) | Defines `allGames()`; untracked weeks loaded via `api/week` are shown on the Board only. |
| `api/week.tracked` (bool) | `false` → " · archive" subtitle; truthy → no refetch on revisit. |

Nothing else differs by role: prices, bets and tools are identical for guests and owners.

---

## 12. NFL vs NCAAF front end (diff of the two `_board__wire.js`)

| Area | NFL (`/nfl/`, "Pick Six") | NCAAF (`/ncaaf/`, "Hook & Ladder") |
|---|---|---|
| Storage prefix | `ps.` | `hl.` |
| Headline when idle | "NFL" | "College football" |
| Kickoff windows (`windowOf`) | Thursday night / Friday / Saturday / Saturday night / Monday night / London (<12 ET) / Sunday early / Sunday late / Sunday night | Morning (<11:30) / Noon window (<15) / Afternoon window (<18) / Prime time (<21:30) / After dark |
| Board filters | `all mine bets moving live edges AFC NFC` + 8 divisions (`conf` startsWith/equals) | `all top25 mine bets moving live edges SEC "Big Ten" "Big 12" ACC American "Mountain West" "Sun Belt" MAC C-USA Pac-12 Independent` (`top25` = either team has `rank`) |
| Model read | `g.model.status==='OK'`, `fairMargin`, `fairTotal`, `winHome`; Model-read card (`total.tier`) and Injury Matrix | `g.model.margin` (or `model.move.margin`), `g.model.total`; win chance from a normal at `WIN_SIGMA` |
| Constants | `SIGMA 13.5`, `WIN_SIGMA 11.3`, `EDGE_KEYS [3,7,10,14]`, `VAS_KEYS [3,7]` | `SIGMA 16`, `WIN_SIGMA 14.4`, `EDGE_KEYS [3,7,10,14,17,21,28]`, `VAS_KEYS [3,7,10,14]` |
| VAS state words | `FIRED / WATCHING / ARMED / VOID`, plus the "Behind the market" toast | `Measured gap / Watching / Armed / Void`; no VAS alert |
| Edge Finder bettable set | `visibleBooks().filter(b => b.vegas)` | all `visibleBooks()` |
| Field SVG | draws `lastYl` sweep and `sit.to` timeout pips | neither |
| Copy | "NFL-vs-NFL games", "Pick Six", `pick-six-bet.png` | "FBS-vs-FBS games", "Hook & Ladder", `hook-and-ladder-bet.png` |
| Samples | `def/cur 2026-2-06`, tracked `[2026-2-06, 2026-2-07]`, port 5061, 29-book catalogue | `def/cur 2026-2-07`, tracked `[2026-2-07, 2026-2-08]`, port 5062; week 8 has 56 games, 11 `tbd`, `books` only `dk/fd/cons/open`, `opens`/`tt`/`splits` null, `model OFF`; team objects add `fbs` and drop `div`; the week-7 and stream captures are truncated at 2 000 000 / 1 531 369 bytes |

The server contract is otherwise identical; the data differences are in content (conferences, ranks, FCS opponents, catalogue coverage), not shape.

---

## 13. Server-supplied text the UI prints verbatim

* `week.label` ("Week 6", "Super Bowl", "CFP"), `week.detail` ("Oct 14-20").
* `game.detail` ("Final", "Final/OT", "10/18 - 9:30 AM EDT"), `game.note` ("NFL London Games"), `game.tv`, `venue.name/city`, team `name/short/loc/abbr/rec`, `wx.dir/cond`, `sit.text/short/spot`, `last`.
* `model.note` ("Reads start once both teams have played their previous game, the way the model was tested.", "Game not in the model schedule."), `model.total.label` ("Provisional"), `model.total.note`.
* `books[].name/short` ("Circa Sports"/"Circa", "Station Casinos"/"Station", "South Point"/"S. Point", "Westgate SuperBook"/"Westgate", "BetMGM", "DraftKings"/"DK", …).
* `summary.box[*].label` ("1st Downs", "3rd down efficiency", "Total Yards", "Passing", "Rushing", "Penalties", "Turnovers", "Possession", "Yards per play"), `scoring[].type/text`, `drives[].desc/result`, injury `status/pos/comment/type`.
* Status codes rendered through `provenanceLabel` (0.3) and `integrityShort` (`VERIFIED_CLV · +1.5 pts line CLV` with underscores turned into spaces), `clvStatus`, `price_clv_status`.
* Group: `people[].name/via/dev/addr`, activity `events[].name/dev/book`, invite `label`.
* Error strings from any `{error}` body.

Labels **not** supplied by the server (client vocabulary, listed so the server does not duplicate them): "Market"/"Market consensus" (`cons`), "Open"/"Opening line" (`open`), "Unverified", "Feed quote", "Aging", "Stale", "Suspended", "Conflict", "typed in", "last pregame", "best price", "Steam"/"Key number"/"Favorite flipped"/"Big move", "Solid"/"Thin"/"Weak read", "Likely"/"Toss-up"/"Long shot", bet tags "Open/Live/Won/Lost/Push/Void", VAS words.

---

## 14. Open questions

1. **Live-game payloads.** No sample contains a `state:'in'` game, so `live[book]` lines, `prob`, `sit`, `poss`, `last`, `lastType`, `lastYl`, the `touch` event and `live.pin`/`pinLiveLimit` are documented from code only. Whether `live` is `{}` or `null` when a game is live but no book quotes it is unknown (`null` while pre/final).
2. **`move` objects** never appear (all `moves: []`, no `move` events); the shape in 2.10 is from the reader code. `verified`, `sources`, `secs`, `onto` are inferred names.
3. **`tracked:false` weeks** were not captured (both `api/week` responses were tracked); the archive response's `now`/`week.at` semantics are assumed identical.
4. **`hist.recent`, `legacy_open/close`, `classification`, `summary.last5`, `summary.fpi`, `injuries[].effect/group/pid`, `line.market_sources/age_ms/is_live`, `team.mascot/div/fbs`, `venue.indoor/st`, `rot` beyond display, `wx.src`** are never read by the JS; their meaning is only what the names suggest.
5. **`reference`** is `null` in both game samples; the `{open, close, history}` shape in 5.5 is reverse-engineered from `refLinesPanel`/`LinesBoard` and may not match what the lost server sent.
6. **`seen` on feed lines** (`withMine`, 762) is never present in the samples; whether the server ever stamped lines with `seen` is unknown.
7. **`api/group*`, `api/invites*`, `api/integrity/signals`, `api/telemetry`, `api/notifications`, `api/bets.csv`, `api/betmgm/go`, `api/bet-links` success bodies** were not captured (404/400 as a guest); shapes are from the reader code. Whether `api/group`/`api/invites` really answered `text/plain` to owners, or were removed, cannot be told.
8. **`me.owner`** is always `""` in the samples; its intended content is the owner's display name (`ownerLabel`).
9. **NCAAF `model` (`margin`, `move.margin`, `total`)** — the NCAAF `OK` reads are only in the truncated week-7 capture, so the exact object is not recoverable; the field names come from the NCAAF JS.
10. **`cal[].start/end`** are not read by the client; whether `def` is chosen by them or by `cur` is server policy.
11. **Quote `max_age_ms`, `timestamp_kind`, `conflicted`, `missing_from_source`** (handoff.js) never appear in football samples.
12. **`spark` ordering** — points are not time-sorted in the sample (`[[1791773436223,1.5],[1791357449822,2],…]`); `sparkSVG` plots them in array order, so the server should emit them chronologically if the lost one did not.
