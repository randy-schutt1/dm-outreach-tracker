#!/bin/bash
# DM Outreach Tracker — launch script.
# Zero dependencies: just needs Node. No `npm install` required.
set -e
cd "$(dirname "$0")"

PORT="${PORT:-3031}"
export PORT

URL="http://localhost:${PORT}"

# Open the browser only when run interactively (not when the Forge Portal
# launcher spawns this detached — the portal opens the URL itself).
if [ -t 1 ]; then
  ( sleep 1; command -v open >/dev/null && open "$URL" ) &
fi

echo "Starting DM Outreach Tracker on ${URL}"
exec node server.js
