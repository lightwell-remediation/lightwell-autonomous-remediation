#!/usr/bin/env bash
# test-run-remediation-record.sh — which record a run would mount.
#
# No cluster. run-remediation.sh --resolve-only must pick the curated file in
# lightwell/datasets/osv before it fetches anything, and must not call oc.
#
# Usage: scripts/test-run-remediation-record.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
readonly RUN="$SCRIPT_DIR/run-remediation.sh"
readonly DATASET="$ROOT/lightwell/datasets/osv"
readonly TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

pass=0
fail=0

# expect <name> <stdout> — remaining args are the script's
expect() {
  local name="$1" want="$2"
  shift 2
  local out err actual
  err="$TMP/${name//[^A-Za-z0-9]/_}.err"
  out="$("$RUN" "$@" 2>"$err")"
  actual=$?
  if [ "$actual" -eq 0 ] && [ "$out" = "$want" ]; then
    printf '  ok    %s\n' "$name"
    pass=$((pass + 1))
  else
    printf '  FAIL  %s — exit %s\n    want: %s\n    got:  %s\n' "$name" "$actual" "$want" "$out" >&2
    [ ! -s "$err" ] || sed 's/^/    err:  /' "$err" >&2
    fail=$((fail + 1))
  fi
}

expect_fail() {
  local name="$1"
  shift
  local err actual
  err="$TMP/${name//[^A-Za-z0-9]/_}.err"
  "$RUN" "$@" >/dev/null 2>"$err"
  actual=$?
  if [ "$actual" -eq 2 ]; then
    printf '  ok    %s\n' "$name"
    pass=$((pass + 1))
  else
    printf '  FAIL  %s — expected exit 2, got %s\n' "$name" "$actual" >&2
    fail=$((fail + 1))
  fi
}

record="$DATASET/GHSA-7mxw-qv85-693m.json"
expect "dataset path" "$(printf '%s\n' "file $record" "vulnerability CVE-2026-68079")" \
  --resolve-only "$record"
expect "dataset id" "$(printf '%s\n' "file $record" "vulnerability CVE-2026-68079")" \
  --resolve-only GHSA-7mxw-qv85-693m
expect "flag wins" "$(printf '%s\n' "file $record" "vulnerability CVE-2024-0001")" \
  --resolve-only GHSA-7mxw-qv85-693m --vulnerability CVE-2024-0001

mkdir -p "$TMP/empty" "$TMP/several"
printf '%s\n' '{"aliases":["CVE-2020-1","CVE-2020-2"]}' >"$TMP/several/GHSA-several-aaaa.json"
OSV_DATASET_DIR="$TMP/several" \
  expect "several aliases stay unset" "file $TMP/several/GHSA-several-aaaa.json" \
  --resolve-only GHSA-several-aaaa
# The warning is the point of several aliases: the run is not held to one.
grep -q 'names CVE-2020-1 CVE-2020-2' "$TMP/several_aliases_stay_unset.err" \
  && { printf '  ok    several aliases warn\n'; pass=$((pass + 1)); } \
  || { printf '  FAIL  several aliases warn\n' >&2; fail=$((fail + 1)); }

# An id with no curated file is still fetched, and only then.
OSV_DATASET_DIR="$TMP/empty" OSV_API_URL="https://osv.example/v1/vulns" \
  expect "id missing from dataset" "url https://osv.example/v1/vulns/GHSA-7mxw-qv85-693m" \
  --resolve-only GHSA-7mxw-qv85-693m

expect "lightwell hash id" "$(printf '%s\n' "lightwell RHLW-2026-2d8697b26ccd16c3" "vulnerability CVE-2026-68079")" \
  --resolve-only RHLW-2026-2d8697b26ccd16c3 --vulnerability CVE-2026-68079
expect "lightwell id carries the CVE" "$(printf '%s\n' "lightwell x_RHLW-CVE-2026-68079-4.2.2" "vulnerability CVE-2026-68079")" \
  --resolve-only x_RHLW-CVE-2026-68079-4.2.2

expect_fail "not a record" --resolve-only nope

# Resolution finishes before any cluster call.
cat >"$TMP/oc" <<'EOF'
#!/bin/sh
echo "$*" >>"${OC_LOG:?}"
exit 1
EOF
chmod +x "$TMP/oc"
export OC_LOG="$TMP/oc.log"
PATH="$TMP:$PATH" "$RUN" --resolve-only GHSA-7mxw-qv85-693m >/dev/null 2>&1
if [ ! -e "$OC_LOG" ]; then
  printf '  ok    does not call oc\n'
  pass=$((pass + 1))
else
  printf '  FAIL  does not call oc — called: %s\n' "$(cat "$OC_LOG")" >&2
  fail=$((fail + 1))
fi

printf '%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
