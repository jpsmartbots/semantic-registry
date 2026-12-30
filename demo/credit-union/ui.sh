#!/bin/bash
# Open the registry UI (catalog, object pages, knowledge graph) on http://localhost:4000
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
exec "$REPO/python/.venv/bin/registry" --config "$HOME/aldermoor-demo" ui --port "${1:-4000}"
