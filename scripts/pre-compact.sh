#!/usr/bin/env bash
# Refresh the code graph before a session compacts.
#
# Why: compaction drops the code the agent had in context. The graph is the
# cheap way to get it back, but only if it is current. `graphify update`
# re-extracts changed files without calling a model, so this is safe to run
# on every compaction boundary, including on a machine with no API key.
#
# Usage:
#   scripts/pre-compact.sh ~/work/shop-app            # one repo
#   scripts/pre-compact.sh ~/work/*/                  # several
#
# dsh has no pre-compaction shell hook: compaction is an internal capability
# seam (compaction/start, compaction/summary, compaction/end events). So the
# orchestrator must call this itself as part of its compaction step. Until the
# orchestrator exists, run it by hand before long tasks.
#
# Exit codes: 0 all refreshed (or skipped), 1 at least one repo failed.

set -u

if ! command -v graphify >/dev/null 2>&1; then
  echo "pre-compact: graphify not found on PATH" >&2
  exit 1
fi

if [ "$#" -eq 0 ]; then
  echo "usage: $0 <repo-path> [repo-path...]" >&2
  exit 1
fi

failed=0
for repo in "$@"; do
  if [ ! -d "$repo" ]; then
    echo "pre-compact: skip (not a directory): $repo" >&2
    continue
  fi
  # Only refresh repos that already have a graph. Building one is a deliberate,
  # slower action; compaction should never trigger it behind the owner's back.
  if [ ! -f "$repo/graphify-out/graph.json" ]; then
    echo "pre-compact: skip (no graph yet): $repo"
    continue
  fi
  echo "pre-compact: updating graph in $repo"
  if graphify update "$repo"; then
    echo "pre-compact: ok $repo"
  else
    echo "pre-compact: FAILED $repo" >&2
    failed=1
  fi
done

exit "$failed"
