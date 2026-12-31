#!/usr/bin/env bash
# renovate-records.sh — load the OSV records the Renovate pipeline matches
# updates against into the lightwell-osv-records ConfigMap.
#
# One key per record, from lightwell/datasets/osv: the same records Trusted
# Profile Analyzer holds for the demo, so a pull request and TPA tell the same
# story. remediate-renovate mounts the ConfigMap as a workspace and never
# reaches a vulnerability source over the network
# (specs/devsecops/renovate-trigger.spec.md — The Run Finds the Advisories the
# Bump Fixes). Re-run after the dataset changes; the ConfigMap is replaced.
# Only that ConfigMap is written; TPA is not touched.
#
# Usage: renovate-records.sh [--namespace <ns>] [--dir <records-dir>]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NAMESPACE="${NAMESPACE:-lightwell-agents}"
DIR="${OSV_DATASET_DIR:-$SCRIPT_DIR/../../lightwell/datasets/osv}"
NAME="${RECORDS_CONFIGMAP:-lightwell-osv-records}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --namespace) NAMESPACE="${2:?--namespace needs a value}"; shift 2 ;;
    --dir)       DIR="${2:?--dir needs a value}"; shift 2 ;;
    -h|--help)   sed -n '2,13p' "$0"; exit 0 ;;
    *)           echo "renovate-records: unknown argument: $1" >&2; exit 2 ;;
  esac
done

[[ -d "$DIR" ]] || { echo "renovate-records: no directory $DIR" >&2; exit 2; }

# A ConfigMap key must match [-._a-zA-Z0-9]+, so a file name with a space
# (a stray "… copy.json") cannot be loaded as is; it is skipped, not renamed,
# because its id is already in the file it copies.
args=()
count=0
while IFS= read -r -d '' f; do
  base="$(basename "$f")"
  if [[ ! "$base" =~ ^[-._a-zA-Z0-9]+$ ]]; then
    echo "renovate-records: skipping '$base' — not a valid ConfigMap key" >&2
    continue
  fi
  args+=("--from-file=$base=$f")
  count=$((count + 1))
done < <(find "$DIR" -maxdepth 1 -name '*.json' -print0 | sort -z)

(( count > 0 )) || { echo "renovate-records: no records in $DIR" >&2; exit 2; }

oc create configmap "$NAME" -n "$NAMESPACE" "${args[@]}" --dry-run=client -o yaml \
  | oc apply -f - >/dev/null
echo "renovate-records: $NAME in $NAMESPACE — $count record(s) from $DIR"
