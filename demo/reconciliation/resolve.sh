#!/bin/bash
# Hybrid run: rules close what they can with no model; an agent investigates only the open breaks.
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
exec "$REPO/python/.venv/bin/python" "$(dirname "$0")/resolve.py" "$@"
