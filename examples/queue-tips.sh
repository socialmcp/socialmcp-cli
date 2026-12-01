#!/usr/bin/env bash
# Queue one post per line of a file into your posting slots, then show what's coming up.
#
#   ./queue-tips.sh tips.txt
set -euo pipefail

# Weekday mornings; skip this if your posting slots are already set.
socialmcp slots set "09:00 mon-fri"

while IFS= read -r tip; do
  [ -z "$tip" ] && continue
  id=$(socialmcp post --next --quiet -- "$tip") # after --, a tip may start with "-"
  echo "queued $id"
done < "${1:-tips.txt}"

socialmcp posts list --status scheduled
