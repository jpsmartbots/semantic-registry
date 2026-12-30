#!/usr/bin/env bash
# Build and upload smartbots-registry to the private GitLab package registry
# (project smartbots3/smartbots-registry, id 89213184).
# Usage:  GITLAB_PUBLISH_USER=<deploy-token username> GITLAB_PUBLISH_TOKEN=<token> ./scripts/publish.sh
# The token needs only the `write_package_registry` scope (a deploy token works on the free plan).
# GitLab refuses re-uploads of an existing version file: bump `version` in pyproject.toml first.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${GITLAB_PUBLISH_USER:?set GITLAB_PUBLISH_USER to the deploy token username}"
: "${GITLAB_PUBLISH_TOKEN:?set GITLAB_PUBLISH_TOKEN to a token with write_package_registry}"
PROJECT_ID="${GITLAB_PROJECT_ID:-89213184}"
rm -rf dist
uv build
TWINE_USERNAME="$GITLAB_PUBLISH_USER" TWINE_PASSWORD="$GITLAB_PUBLISH_TOKEN" \
  uvx twine upload --non-interactive \
  --repository-url "https://gitlab.com/api/v4/projects/${PROJECT_ID}/packages/pypi" dist/*
echo "done — install with:"
echo "  pip install smartbots-registry --extra-index-url https://<user>:<token>@gitlab.com/api/v4/projects/${PROJECT_ID}/packages/pypi/simple"
