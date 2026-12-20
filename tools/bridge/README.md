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
