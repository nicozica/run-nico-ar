#!/usr/bin/env bash

set -euo pipefail

# Refuse to publish a dist/ that looks incomplete, since the deploy uses rsync --delete.
# Usage: bash scripts/check-dist-safe.sh <dist-dir> <host> <remote-dir>
# MAX_DELETIONS (default 25) caps how many remote files a sync may remove.

DIST_DIR="${1:?dist dir required}"
HOST="${2:?host required}"
REMOTE_DIR="${3:?remote dir required}"
MAX_DELETIONS="${MAX_DELETIONS:-25}"

for required in index.html about/index.html eink-summary.json; do
  if [[ ! -s "${DIST_DIR}/${required}" ]]; then
    echo "Refusing to deploy: ${DIST_DIR}/${required} is missing or empty." >&2
    exit 1
  fi
done

deletions="$(rsync -an --delete --out-format='%o' "${DIST_DIR}/" "${HOST}:${REMOTE_DIR}/" | grep -c '^del' || true)"
echo "Sync would delete ${deletions} remote file(s) (limit ${MAX_DELETIONS})."

if (( deletions > MAX_DELETIONS )); then
  echo "Refusing to deploy: dist/ looks incomplete (too many remote files would be deleted)." >&2
  exit 1
fi
