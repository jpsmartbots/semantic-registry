#!/bin/bash
# Build the daily summary email from the governed definitions and open it.
#   email.sh          the Chief Operating Officer's summary
#   email.sh cfo      the Chief Financial Officer's (same definitions, different metrics)
# Output: ~/calder-demo/out/daily-summary-<who>.html and .eml (the .eml opens in Outlook or Mail).
set -euo pipefail
KIT="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$KIT/../.." && pwd)"
WHO="${1:-coo}"
[ -f "$KIT/email/$WHO.yaml" ] || { echo "No recipient '$WHO' (use coo | cfo)"; exit 1; }
"$REPO/python/.venv/bin/python" "$KIT/daily_email.py" "$HOME/calder-demo" "$HOME/calder.duckdb" "$KIT/email/$WHO.yaml" "$HOME/calder-demo/out"
[ "${2:-}" = "--no-open" ] || open "$HOME/calder-demo/out/daily-summary-$WHO.html"
