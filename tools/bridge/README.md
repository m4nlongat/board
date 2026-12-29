# THE.BOARD 4codds bridge (no extension)

Relays 4codds live odds to THE.BOARD. The board's server can't fetch 4codds (Cloudflare blocks servers), so this
runs a real Brave on your Mac, opens 4codds, and forwards the prices. No Tampermonkey, nothing to paste.

## Start it
1. Double-click `start-board-bridge.command`.
2. A Brave window opens on 4codds. The first time only: pass any "Checking your browser" box and sign in to 4codds.
3. Minimise the Brave window and the small Terminal window. The board now updates live.

To stop: close the Terminal window (or the Brave window).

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
