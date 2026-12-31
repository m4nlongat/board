# THE.BOARD 4codds bridge (no extension)

Relays 4codds live odds to THE.BOARD. The board's server can't fetch 4codds (Cloudflare blocks servers), so this
runs a real Brave on your Mac, opens 4codds, and forwards the prices. No Tampermonkey, nothing to paste.

## Set it up once, then forget it
1. Copy `config.example.json` to `config.json` and fill in your board URL and ingest token.
2. Double-click `install-board-bridge.command`. From then on the bridge starts at every login, restarts itself if it
   stops, and keeps its Brave window off screen. Nothing to keep open.
3. The first time, 4codds asks for a browser check and a sign-in: a notification appears and the Brave window comes
   on screen. Pass it once; the window goes back off screen within a minute.

What it does by itself:
- Reloads 4codds when no prices have come in for 4 minutes (`staleMinutes` in `config.json`).
- Starts Brave again if it is closed or crashes.
- Brings the window back, with a notification, only when 4codds needs a person (a browser check or a sign-in), and
  tells you if a board refuses the prices (a wrong token).
- Log: `~/.the-board-bridge/bridge.log`. To remove it: `node bridge.mjs --uninstall`.
- `"show": true` in `config.json` keeps the window on screen. `start-board-bridge.command` still runs it by hand.

Why a browser on your Mac: Cloudflare blocks 4codds for every server, including Railway and headless browsers in a
data centre (checked again on 2026-12-31: "Sorry, you have been blocked"). A real browser on a home connection is the
only way in, so the bridge makes that browser run by itself instead of asking you to start it.

## Notes
- It uses its own Brave profile under `~/.the-board-bridge/`, separate from your normal browsing.
- `config.json` holds your board URL and ingest token (kept out of git). Copy `config.example.json` to recreate it.
  `ingestUrl` can be one URL (with `ingestToken`) or a list of `{ "url": ..., "token": ... }` entries, one per board,
  each with that board's `INGEST_TOKEN` variable. The bridge feeds every board in the list.
- To start automatically at login: System Settings → General → Login Items → add `start-board-bridge.command`.

## Phone: the bookmark
Open `https://<your board>/api/ingest/bookmark?token=<INGEST_TOKEN>` on the phone. The page offers two bookmarks:
- **Short** (about 280 characters): loads the relay from the board (`/api/ingest/bridge.js`, which answers only to the
  token) into the 4codds tab. Use this one.
- **Long** (about 7,400 characters): the whole relay inside the bookmark. Use it if the short one alerts "did not load":
  a page can refuse a script from another site, and a browser can refuse to save a bookmark this long.
