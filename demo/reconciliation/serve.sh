#!/bin/bash
# Start the context engine for the reconciliation demo on http://127.0.0.1:7000 (Ctrl+C to stop).
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
exec "$REPO/python/.venv/bin/registry" --config "$HOME/recon-demo" serve --query --db "$HOME/recon-demo.duckdb" "$@"
