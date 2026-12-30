#!/bin/bash
# Run the reconciliation from the governed rules. No model is called.
#   run.sh [--check]     run.sh candidates
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
if [ "${1:-}" = "candidates" ]; then exec "$REPO/python/.venv/bin/python" "$(dirname "$0")/recon.py" candidates; fi
exec "$REPO/python/.venv/bin/python" "$(dirname "$0")/recon.py" run "$@"
