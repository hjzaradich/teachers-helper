#!/usr/bin/env bash
# Waits for the GitHub Actions run of the current commit on a branch or tag.
# Prints each job's result and the run's artifact names.
# Exits 0 only if the run succeeded.  Usage: scripts/wait-for-ci.sh <branch-or-tag>
set -euo pipefail
ref="$1"
sha="$(git rev-parse HEAD)"
api='repos/{owner}/{repo}/actions/runs'
id=""
for _ in $(seq 1 60); do            # up to 5 minutes for the run to appear
  id="$(gh api "$api?branch=$ref&head_sha=$sha&per_page=1" --jq '.workflow_runs[0].id // empty')"
  [ -n "$id" ] && break
  sleep 5
done
[ -n "$id" ] || { echo "No run appeared for $ref at $sha" >&2; exit 2; }
for _ in $(seq 1 180); do           # up to 60 minutes for it to finish
  [ "$(gh api "$api/$id" --jq .status)" = completed ] && break
  sleep 20
done
gh api "$api/$id/jobs" --jq '.jobs[] | "\(.name): \(.conclusion)"'
gh api "$api/$id/artifacts" --jq '.artifacts[] | "artifact: \(.name)"'
[ "$(gh api "$api/$id" --jq .conclusion)" = success ]
