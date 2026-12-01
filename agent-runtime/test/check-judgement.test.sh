#!/usr/bin/env bash
# check-judgement.test.sh — the judgement gate and the pull request section,
# no agent.
#
# The gate is what keeps an unverified candidate out of a pull request when a
# model is the one choosing, so the cases that matter most are verdicts that
# are well-formed and still contradict the candidates' own verification.
#
# Usage: agent-runtime/test/check-judgement.test.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly LIB="$SCRIPT_DIR/../lib"
readonly TMP="$(mktemp -d)"
trap 'rm -r "$TMP"' EXIT

pass=0
fail=0
ok()  { printf '  ok    %s\n' "$1"; (( pass++ )); return 0; }
nok() { printf '  FAIL  %s\n' "$1"; (( fail++ )); return 0; }

# candidate <dir> <name> <verification-state|NONE> [model]
candidate() {
  local dir="$1" name="$2" state="$3" model="${4:-model-x}"
  mkdir -p "$dir/$name/out"
  printf '{"candidate":"%s","model":"%s"}\n' "$name" "$model" >"$dir/$name/candidate.json"
  : >"$dir/$name/candidate.diff"
  [[ "$state" == NONE ]] || printf '{"terminal_state":"%s"}\n' "$state" >"$dir/$name/out/verification.json"
}

# expect <expected-exit> <name> <candidates-dir> <judgement-or-MISSING>
expect() {
  local expected="$1" name="$2" dir="$3" doc="$4"
  local file="$TMP/${name//[^a-zA-Z0-9]/_}.json"
  if [[ "$doc" == MISSING ]]; then file="$TMP/does-not-exist.json"; else printf '%s' "$doc" >"$file"; fi
  CANDIDATES_DIR="$dir" node "$LIB/check-judgement.js" "$file" >/dev/null 2>&1
  local actual=$?
  if [[ "$actual" == "$expected" ]]; then ok "$name"; else nok "$name — expected exit $expected, got $actual"; fi
}

readonly A='"a":{"remediation":"right version","evidence":"fails then passes","change":"one line","unexplained":"none"}'
readonly B='"b":{"remediation":"right version","evidence":"non-regression only","change":"two files","unexplained":"none"}'
readonly ASSESS="\"assessments\":{$A,$B}"

BOTH="$TMP/both";        candidate "$BOTH" a verified;   candidate "$BOTH" b verified
ONE="$TMP/one";          candidate "$ONE" a verified;    candidate "$ONE" b regression
EARLY="$TMP/early";      candidate "$EARLY" a verified;  candidate "$EARLY" b NONE

printf 'check-judgement gate\n'

expect 0 "selected, verified"          "$BOTH" "{\"terminal_state\":\"selected\",\"selected\":\"a\",$ASSESS,\"rationale\":\"a proves it\"}"
expect 0 "rejected, both verified"     "$BOTH" "{\"terminal_state\":\"rejected\",$ASSESS,\"rationale\":\"both tests assert the defect\"}"
expect 0 "combine, verified fallback"  "$BOTH" "{\"terminal_state\":\"combine\",\"base\":\"a\",\"fallback\":\"a\",\"take\":\"b's manifest change\",$ASSESS,\"rationale\":\"a's test, b's diff\"}"
expect 0 "combine on a regressed base" "$ONE"  "{\"terminal_state\":\"combine\",\"base\":\"b\",\"fallback\":\"a\",\"take\":\"a's version\",$ASSESS,\"rationale\":\"b's adaptation is better\"}"

# The contradictions: a model choosing what did not verify.
expect 1 "selected, regressed"         "$ONE"   "{\"terminal_state\":\"selected\",\"selected\":\"b\",$ASSESS,\"rationale\":\"b looks cleaner\"}"
expect 1 "selected, never verified"    "$EARLY" "{\"terminal_state\":\"selected\",\"selected\":\"b\",$ASSESS,\"rationale\":\"b\"}"
expect 1 "combine, regressed fallback" "$ONE"   "{\"terminal_state\":\"combine\",\"base\":\"a\",\"fallback\":\"b\",\"take\":\"x\",$ASSESS,\"rationale\":\"r\"}"
expect 1 "combine, base never verified" "$EARLY" "{\"terminal_state\":\"combine\",\"base\":\"b\",\"fallback\":\"a\",\"take\":\"x\",$ASSESS,\"rationale\":\"r\"}"
expect 1 "combine, nothing to take"    "$BOTH"  "{\"terminal_state\":\"combine\",\"base\":\"a\",\"fallback\":\"a\",$ASSESS,\"rationale\":\"r\"}"
expect 1 "selected, not a candidate"   "$BOTH"  "{\"terminal_state\":\"selected\",\"selected\":\"c\",$ASSESS,\"rationale\":\"r\"}"

# Malformed.
expect 1 "unrecognised verdict"        "$BOTH" "{\"terminal_state\":\"tie\",$ASSESS,\"rationale\":\"r\"}"
expect 1 "no rationale"                "$BOTH" "{\"terminal_state\":\"selected\",\"selected\":\"a\",$ASSESS}"
expect 1 "a candidate not assessed"    "$BOTH" "{\"terminal_state\":\"selected\",\"selected\":\"a\",\"assessments\":{$A},\"rationale\":\"r\"}"
expect 1 "a criterion left out"        "$BOTH" "{\"terminal_state\":\"selected\",\"selected\":\"a\",\"assessments\":{$A,\"b\":{\"remediation\":\"ok\"}},\"rationale\":\"r\"}"
expect 1 "assesses a stranger"         "$BOTH" "{\"terminal_state\":\"selected\",\"selected\":\"a\",\"assessments\":{$A,$B,\"c\":{}},\"rationale\":\"r\"}"
expect 1 "malformed json"              "$BOTH" "terminal_state: selected"
expect 1 "document absent"             "$BOTH" MISSING
expect 1 "no candidates handed off"    "$TMP/none" "{\"terminal_state\":\"rejected\",$ASSESS,\"rationale\":\"r\"}"

printf '\njudgement-section\n'

SECTION_DIR="$TMP/section"; candidate "$SECTION_DIR" a verified model-x; candidate "$SECTION_DIR" b regression model-y
printf '%s' "{\"terminal_state\":\"selected\",\"selected\":\"a\",$ASSESS,\"rationale\":\"a proves the fix\",\"models\":{\"a\":\"model-x\",\"b\":\"model-y\",\"judge\":\"model-x\"}}" >"$TMP/j.json"
section="$(node "$LIB/judgement-section.js" "$TMP/j.json" "$SECTION_DIR")"
grep -q "Verdict: \*\*selected\*\*, delivering candidate \*\*a\*\*" <<<"$section" && ok "states verdict and delivered candidate" || nok "states verdict and delivered candidate"
grep -q "a proves the fix" <<<"$section" && ok "carries the rationale" || nok "carries the rationale"
grep -q "| b | \`model-y\` | regression | no |" <<<"$section" && ok "lists the candidate not delivered with its state" || nok "lists the candidate not delivered with its state"
grep -q "same model as candidate a" <<<"$section" && ok "discloses a judge sharing a candidate's model" || nok "discloses a judge sharing a candidate's model"
[[ -z "$(node "$LIB/judgement-section.js" "$TMP/does-not-exist.json" "$SECTION_DIR")" ]] && ok "unreadable judgement prints nothing" || nok "unreadable judgement prints nothing"

# A combination: the settlement beside the judgement says what was delivered.
COMBO="$TMP/combo"; mkdir -p "$COMBO/out"
candidate "$COMBO/candidates" a verified model-x; candidate "$COMBO/candidates" b verified model-y
candidate "$COMBO/candidates" c verified model-z
printf '%s' "{\"terminal_state\":\"combine\",\"base\":\"a\",\"fallback\":\"a\",\"take\":\"its narrower manifest change\",$ASSESS,\"rationale\":\"a's test, b's diff\",\"models\":{\"a\":\"model-x\",\"b\":\"model-y\",\"judge\":\"model-j\"}}" >"$COMBO/out/judgement.json"
printf '{"verdict":"combine","delivered":"c","combination_state":"verified"}' >"$COMBO/out/settlement.json"
section="$(node "$LIB/judgement-section.js" "$COMBO/out/judgement.json" "$COMBO/candidates")"
grep -q "delivering the \*\*combination\*\*" <<<"$section" && ok "combination delivered: says so" || nok "combination delivered: says so"
grep -q "| c — a + from b | \`model-z\` | verified | yes |" <<<"$section" && ok "combination row with its model and state" || nok "combination row with its model and state"
grep -q "its narrower manifest change" <<<"$section" && ok "states what was taken" || nok "states what was taken"
printf '{"verdict":"combine","delivered":"a","combination_state":"regression","combination_reason":"a baseline test broke"}' >"$COMBO/out/settlement.json"
section="$(node "$LIB/judgement-section.js" "$COMBO/out/judgement.json" "$COMBO/candidates")"
grep -q "The combination reached \*\*regression\*\* — a baseline test broke. Candidate \*\*a\*\*, the fallback" <<<"$section" \
  && ok "failed combination: fallback delivered, with why" || nok "failed combination: fallback delivered, with why"
grep -q "| a | \`model-x\` | verified | yes |" <<<"$section" && ok "fallback row marked delivered" || nok "fallback row marked delivered"

# An annotation in the judge's prose must not become a GitHub @mention.
printf '%s' "{\"terminal_state\":\"selected\",\"selected\":\"a\",\"assessments\":{\"a\":{\"evidence\":\"e\",\"change\":\"c\"},\"b\":{\"evidence\":\"uses @SpringBootTest and @Autowired\",\"change\":\"c\"}},\"rationale\":\"b loads @SpringBootTest; mail me at x@y.z\",\"models\":{}}" >"$TMP/m.json"
section="$(node "$LIB/judgement-section.js" "$TMP/m.json" "$SECTION_DIR")"
grep -q 'loads `@SpringBootTest`;' <<<"$section" && grep -q 'uses `@SpringBootTest` and `@Autowired`' <<<"$section" \
  && ok "annotations quoted as code, not left as @mentions" || nok "annotations quoted as code, not left as @mentions"
grep -q 'x@y.z' <<<"$section" && ok "an address is left alone" || nok "an address is left alone"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
(( fail == 0 ))
