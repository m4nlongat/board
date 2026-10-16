#!/bin/bash
# Double-click to start THE.BOARD 4codds bridge. A Brave window opens; on first run pass any Cloudflare check and
# sign in to 4codds once, then minimise it. Leave this Terminal window open. Close it to stop the bridge.
cd "$(dirname "$0")"
# find node (Finder launches with a minimal PATH)
for N in "/Users/cmanlongat/.local/node/bin/node" /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.nvm/versions/node"/*/bin/node /usr/bin/node; do
  if [ -x "$N" ]; then NODE="$N"; break; fi
done
if [ -z "$NODE" ]; then echo "Node.js not found. Install it from https://nodejs.org then try again."; read -r _; exit 1; fi
echo "Starting THE.BOARD bridge with $NODE …"
exec "$NODE" bridge.mjs
