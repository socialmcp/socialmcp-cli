#!/usr/bin/env bash
# Announce a release on X and LinkedIn: a short post on X, the full notes on LinkedIn.
# Safe to re-run: the idempotency key returns the first post instead of posting again.
#
#   SOCIALMCP_API_KEY=smcp_... ./announce-release.sh v1.2.0 https://example.com/changelog notes.md
set -euo pipefail

tag="$1"
url="$2"
notes="${3:-}"

args=(post "$tag is out 🎉 $url" --network x,linkedin --idempotency-key "release-$tag" --wait)
if [ -n "$notes" ]; then
  args+=(--override "linkedin=@$notes")
fi

socialmcp "${args[@]}"
