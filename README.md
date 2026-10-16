# THE.BOARD

The rebuilt server for THE.BOARD: NFL ("Pick Six"), NCAAF ("Hook & Ladder"), NHL and MLB ("Bing Bong Live") boards, the Edges page, the owner's Admin Center, tickets, and the live streams the original front end expects. The front end under `original/frontend/` is served exactly as captured (except `/edges`, which is rendered live by `lib/edges.js`); everything under `lib/` is the new server. Zero npm dependencies; Node 22+.

## Run locally

```
cp .env.example .env.local     # set OWNER_PATH, ADMIN_CODE, SESSION_SECRET
npm start                      # http://localhost:8787
```

Owner panel: `/owner-<OWNER_PATH>` (sign in with `ADMIN_CODE`).

## Deploy to Railway

```
npx @railway/cli@latest login
npx @railway/cli@latest init            # new project
npx @railway/cli@latest volume add -m /data
npx @railway/cli@latest variables --set OWNER_PATH=... --set ADMIN_CODE=... --set SESSION_SECRET=... --set DATA_DIR=/data --set PUBLIC_URL=https://<your-domain>
npx @railway/cli@latest up
```

`railway.json` sets the start command and the `/health` check. State (tickets, devices, activity, line history) lives in `DATA_DIR`, so mount a volume there.

## Layout

| Path | What |
| --- | --- |
| `server.js` | Entry point (loads `.env.local`, starts HTTP) |
| `lib/app.js` | Router: identity, activity log, root routes, owner area, sport APIs, front-end files |
| `lib/sports/football.js` | NFL + NCAAF engine (ESPN, Action Network, Pinnacle, Open-Meteo, nflverse) |
| `lib/sports/nfl-vas.js`, `lib/sports/nfl-vas-data.js` | NFL VAS model: refit of `docs/research-nfl.md` (nflverse play-by-play + ESPN openers), walk-forward ratings, ridge stages, anchored live reads |
| `lib/sports/ncaaf-vas.js`, `lib/sports/ncaaf-vas-data.js` | NCAAF VAS model: refit of `docs/research-ncaaf.md` (sportsdataverse box + ESPN odds), market rating, ridge stages |
| `lib/sports/nhl-vas.js`, `lib/sports/nhl-vas-data.js` | NHL VAS model: refit of `docs/research-nhl.md` (MoneyPuck team logs + ESPN moneyline openers), logistic + ridge |
| `lib/sports/nhl.js` | NHL engine (NHL API, Action Network + Pinnacle + ESPN lines, ESPN injuries, MoneyPuck) |
| `lib/sports/mlb.js` | MLB engine (MLB Stats API, Baseball Savant, Action Network, Pinnacle) |
| `lib/owner.js`, `lib/admin.js` | Owner sign-in, Admin Center data, exports |
| `lib/bets.js` | Tickets and grading, shared by every sport |
| `lib/opportunities.js` | Site-wide price scan vs the sharp reference (Pinnacle, else Circa): `/api/opportunities`, `/stream`, `/go`, `/ack` |
| `lib/edges.js` | The public `/edges` page: live cards from the scan, board status, published proof per model |
| `lib/proof.js` | Proof page data (`/owner-<path>/api/proof`): the holdout numbers each research write-up published |
| `docs/api-*.md` | The API contract reverse-engineered from the front end |
| `docs/research-*.md` | The owner's model write-ups, captured from the original |

## Environment

| Name | Purpose |
| --- | --- |
| `PORT` | Listen port (Railway sets it) |
| `OWNER_PATH` | 32 hex chars; the Admin Center lives at `/owner-<OWNER_PATH>` |
| `ADMIN_CODE` | Owner sign-in code |
| `SESSION_SECRET` | Signs the owner cookie |
| `DATA_DIR` | Where JSON state is written (mount a volume) |
| `PUBLIC_URL` | Public origin for share and invite links |
