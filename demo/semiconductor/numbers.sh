#!/bin/bash
# Print today's answer to every governed metric, plus what a query without the definitions returns.
# Run it before the demo: these are the numbers Claude and the email should land on.
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
exec "$REPO/python/.venv/bin/python" "$(dirname "$0")/todays_numbers.py" "$HOME/calder-demo" "$HOME/calder.duckdb"
