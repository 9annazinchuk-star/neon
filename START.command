#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null; then echo 'Install Node.js 22+ from nodejs.org, then rerun.'; read -r; exit 1; fi
(sleep 1; open http://localhost:8765/admin) &
node server.js
