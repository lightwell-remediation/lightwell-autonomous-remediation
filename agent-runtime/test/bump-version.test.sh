#!/usr/bin/env bash
# bump-version.test.sh — the commit hash a remediation sets as the pom's fourth version component.
#
# Needs no agent and no cluster: a pom is a file, and the rule is string surgery.
#
# Usage: agent-runtime/test/bump-version.test.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly BUMP="$SCRIPT_DIR/../lib/bump-version.js"
readonly TMP="$(mktemp -d)"
trap 'rm -r "$TMP"' EXIT

pass=0
fail=0

# expect <name> <expected-output> <expected-exit> <pom-body> [hash]
expect() {
  local name="$1" want="$2" code="$3" body="$4" hash="${5-9c1d7e2}"
  local pom="$TMP/pom.xml" out rc
  printf '%s' "$body" >"$pom"
  out="$(node "$BUMP" "$pom" $hash 2>/dev/null)"; rc=$?
  if [[ "$rc" == "$code" && "$out" == "$want" ]]; then
    printf '  ok    %s\n' "$name"; (( pass++ ))
  else
    printf '  FAIL  %s — want "%s"/%s, got "%s"/%s\n' "$name" "$want" "$code" "$out" "$rc"; (( fail++ ))
  fi
}

# in_file <name> <needle> — the pom on disk after the last run contains it.
in_file() {
  if grep -qF -- "$2" "$TMP/pom.xml"; then
    printf '  ok    %s\n' "$1"; (( pass++ ))
  else
    printf '  FAIL  %s — "%s" not in the pom\n' "$1" "$2"; (( fail++ ))
  fi
}

PARENT='<parent><groupId>g</groupId><artifactId>p</artifactId><version>3.2.1</version></parent>'
DEP='<dependencies><dependency><groupId>a</groupId><artifactId>b</artifactId><version>9.9.9</version></dependency></dependencies>'

expect "three numbers get the hash as a fourth" "1.0.1 1.0.1.9c1d7e2" 0 "<project><groupId>g</groupId><artifactId>a</artifactId><version>1.0.1</version></project>"
expect "a numeric fourth is replaced"         "1.0.1.4 1.0.1.9c1d7e2" 0 "<project><version>1.0.1.4</version></project>"
expect "an earlier hash is replaced"          "1.0.1.ab12cd3 1.0.1.9c1d7e2" 0 "<project><version>1.0.1.ab12cd3</version></project>"
expect "the same hash changes nothing"        "" 0 "<project><version>1.0.1.9c1d7e2</version></project>"
expect "a qualifier is kept"                  "1.0.1-SNAPSHOT 1.0.1.9c1d7e2-SNAPSHOT" 0 "<project><version>1.0.1-SNAPSHOT</version></project>"
expect "a qualifier after a fourth is kept"   "1.0.1.3-SNAPSHOT 1.0.1.9c1d7e2-SNAPSHOT" 0 "<project><version>1.0.1.3-SNAPSHOT</version></project>"
expect "the parent's version is not the project's" "1.0.1 1.0.1.9c1d7e2" 0 "<project>$PARENT<artifactId>a</artifactId><version>1.0.1</version>$DEP</project>"
in_file "the parent version is untouched"   "<version>3.2.1</version>"
in_file "a dependency version is untouched" "<version>9.9.9</version>"
expect "a project that inherits its version sets nothing" "" 0 "<project>$PARENT<artifactId>a</artifactId>$DEP</project>"
expect "a property reference is left alone" "" 0 "<project><version>\${revision}</version></project>"
expect "a commented version is ignored"     "2.0.0 2.0.0.9c1d7e2" 0 "<project><!-- <version>0.0.1</version> --><version>2.0.0</version></project>"
expect "a non-numeric version fails"        "" 1 "<project><version>latest</version></project>"
expect "a missing hash fails"               "" 1 "<project><version>1.0.1</version></project>" ""
expect "a hash that is not hex fails"       "" 1 "<project><version>1.0.1</version></project>" "HEAD"

printf '\n%s passed, %s failed\n' "$pass" "$fail"
(( fail == 0 ))
