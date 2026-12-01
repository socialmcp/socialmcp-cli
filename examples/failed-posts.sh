#!/usr/bin/env bash
# Retry every post that failed, using --json and jq. Exit codes tell a script what went wrong
# (see the README): 6 is a posting limit, 7 means SocialMCP couldn't be reached.
set -euo pipefail

socialmcp posts list --status failed,missed --all --json \
  | jq -r '.posts[].id' \
  | while read -r id; do
      socialmcp posts retry "$id"
    done
