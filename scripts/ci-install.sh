#!/usr/bin/env bash
# Installs dependencies in CI. Until the SDK (`socialmcp`) is on npm, builds it from its GitHub
# repo and installs that copy; once it's published and package-lock.json is committed, a plain npm ci.
set -euo pipefail
if [ -f package-lock.json ] && npm view socialmcp version >/dev/null 2>&1; then
  npm ci
  exit 0
fi
sdk="${RUNNER_TEMP:-$(mktemp -d)}/socialmcp-node"
rm -rf "$sdk"
git clone --depth 1 https://github.com/socialmcp/socialmcp-node "$sdk"
(cd "$sdk" && npm ci && npm run build)
npm install --no-save --no-package-lock "$sdk"
