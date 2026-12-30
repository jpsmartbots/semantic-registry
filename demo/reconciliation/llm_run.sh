#!/bin/bash
# The same reconciliation with a model reasoning at run time (for comparison with run.sh).
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
exec "$REPO/python/.venv/bin/python" "$(dirname "$0")/llm_run.py" "$@"
