#!/bin/bash
# Double-click once: the bridge then runs by itself at every login, restarts if it stops, and keeps its Brave window
# off screen. It brings the window back, with a notification, only when 4codds needs you to pass a check or sign in.
cd "$(dirname "$0")"
for N in "/Users/cmanlongat/.local/node/bin/node" /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.nvm/versions/node"/*/bin/node /usr/bin/node; do
  if [ -x "$N" ]; then NODE="$N"; break; fi
done
if [ -z "$NODE" ]; then echo "Node.js not found. Install it from https://nodejs.org then try again."; read -r _; exit 1; fi
"$NODE" bridge.mjs --install
echo; echo "You can close this window."; read -r -t 20 _
