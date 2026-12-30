#!/bin/bash
# Print today's answer to every governed metric, straight from the engine.
# Run it before the demo: these are the numbers Claude should land on.
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
exec "$REPO/python/.venv/bin/python" "$(dirname "$0")/todays_numbers.py" "$HOME/aldermoor-demo" "$HOME/aldermoor.duckdb"
