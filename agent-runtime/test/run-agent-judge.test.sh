#!/usr/bin/env bash
# run-agent-judge.test.sh — run-agent.sh end to end for the judge, patch
# seeded with a combination, and patch's second attempt — with a stub in
# place of the harness. No model, no network.
#
# The gate tests call lib/check-judgement.js directly, and the replay
# scenarios serve documents without invoking run-agent.sh at all, so neither
# exercises what run-agent.sh does around a session: listing the candidates,
# stamping the models, and calling the role gate. A bug there — an env
# assignment to a readonly variable — failed every role's gate on the first
# real dual-agent run, after 13 green replays. This is the test that would
# have caught it.
#
# Usage: agent-runtime/test/run-agent-judge.test.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly RUNTIME="${RUNTIME:-$SCRIPT_DIR/../run-agent.sh}"
TMP="$(mktemp -d)"
readonly TMP
trap 'rm -rf "$TMP"' EXIT

pass=0
fail=0
ok()  { printf '  ok    %s\n' "$1"; (( pass++ )); return 0; }
nok() { printf '  FAIL  %s\n' "$1"; (( fail++ )); return 0; }

# A stub harness: writes the judgement $VERDICT names and emits the result
# event run-agent.sh reads, as the real one would after a clean session.
mkdir -p "$TMP/bin"
cat >"$TMP/bin/claude" <<'STUB'
#!/usr/bin/env bash
if [ "${STUB_ROLE:-judge}" = patch ]; then
  # Keep the prompt the session was given, and leave a patch the gate accepts.
  while [ $# -gt 0 ]; do
    [ "$1" = -p ] && printf '%s' "$2" >"$WORKSPACE/prompt.txt"
    [ "$1" = --settings ] && cp "$2" "$WORKSPACE/policy.json"
    [ "$1" = --max-turns ] && printf '%s' "$2" >"$WORKSPACE/max-turns"
    shift
  done
  # Simulate a session that edits the exploit test into passing.
  [ -n "${STUB_TOUCH:-}" ] && echo '// weakened' >>"$WORKSPACE/repo/$STUB_TOUCH"
  echo '{"terminal_state":"patched","strategy":"declaration","files_changed":["pom.xml"],"artifacts_moved":[{"coordinates":"g:a","from":"1","to":"2"}],"compiles":true}' >"$WORKSPACE/out/patch.json"
  echo '{"type":"result","subtype":"success","is_error":false,"num_turns":3,"total_cost_usd":0,"permission_denials":[],"result":"done"}'
  exit 0
fi
A='{"remediation":"r","evidence":"e","change":"c","unexplained":"u"}'
printf '{"terminal_state":"selected","selected":"%s","assessments":{"a":%s,"b":%s},"rationale":"stub"}\n' \
  "$VERDICT" "$A" "$A" >"$WORKSPACE/out/judgement.json"
echo '{"type":"result","subtype":"success","is_error":false,"num_turns":3,"total_cost_usd":0,"permission_denials":[],"result":"done"}'
STUB
chmod +x "$TMP/bin/claude"

# workspace <dir>: a checkout, a record, and two candidates — a verified, b regressed.
workspace() {
  local ws="$1"
  mkdir -p "$ws/repo" "$ws/out"
  git -C "$ws/repo" init -q 2>/dev/null
  git -C "$ws/repo" -c user.email=t@t -c user.name=t commit -q --allow-empty -m base
  echo '{"id":"GHSA-test"}' >"$ws/record.json"
  local c state
  for c in a b; do
    state=verified; [ "$c" = b ] && state=regression
    mkdir -p "$ws/candidates/$c/out"
    printf '{"candidate":"%s","model":"model-%s"}\n' "$c" "$c" >"$ws/candidates/$c/candidate.json"
    : >"$ws/candidates/$c/candidate.diff"
    printf '{"terminal_state":"remediable"}\n' >"$ws/candidates/$c/out/analysis.json"
    printf '{"terminal_state":"%s"}\n' "$state" >"$ws/candidates/$c/out/verification.json"
  done
}

# judge <verdict> → exit status of run-agent.sh
judge() {
  local ws="$TMP/ws-$1"
  workspace "$ws"
  ( export PATH="$TMP/bin:$PATH" VERDICT="$1" WORKSPACE="$ws" SECRETS_FILE=/dev/null \
           MAAS_BASE_URL=http://maas.invalid MAAS_API_KEY=stub MAAS_MODEL=judge-model \
           GITHUB_TOKEN=
    "$RUNTIME" --role judge --no-clone --osv "$ws/record.json" ) >"$ws.log" 2>&1
}

printf 'run-agent.sh --role judge\n'

judge a; status=$?
ws="$TMP/ws-a"
[ "$status" = 0 ] && ok "a verified candidate selected: exit 0" \
  || { nok "a verified candidate selected: exit $status"; tail -5 "$ws.log" | sed 's/^/        /'; }
[ -s "$ws/out/candidates.txt" ] && grep -q '^a .*verification=verified' "$ws/out/candidates.txt" \
  && ok "candidates listed with their verification" || nok "candidates listed with their verification"
node -e '
  const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  process.exit(j.models && j.models.judge === "judge-model" && j.models.a === "model-a" && j.models.b === "model-b" ? 0 : 1);
' "$ws/out/judgement.json" && ok "models stamped by the runtime" || nok "models stamped by the runtime"

judge b; status=$?
[ "$status" = 1 ] && grep -q 'only a verified candidate can be delivered' "$TMP/ws-b.log" \
  && ok "a regressed candidate selected: refused by the gate" \
  || { nok "a regressed candidate selected: exit $status"; tail -5 "$TMP/ws-b.log" | sed 's/^/        /'; }

printf '\nrun-agent.sh --role patch, seeded with a combination\n'

# patch <with-brief: yes|no> → exit status; prompt kept in $ws/prompt.txt
patch() {
  local ws="$TMP/patch-$1"
  mkdir -p "$ws/repo" "$ws/out"
  git -C "$ws/repo" init -q 2>/dev/null
  git -C "$ws/repo" -c user.email=t@t -c user.name=t commit -q --allow-empty -m base
  echo '{"id":"GHSA-test"}' >"$ws/record.json"
  echo '{"terminal_state":"remediable","remediating_version":"2"}' >"$ws/out/analysis.json"
  if [ "$1" = yes ]; then
    echo '{"base":"a","other":"b","take":"its narrower change","fallback":"a"}' >"$ws/out/combination.json"
    : >"$ws/out/combination-other.diff"
  fi
  ( export PATH="$TMP/bin:$PATH" STUB_ROLE=patch WORKSPACE="$ws" SECRETS_FILE=/dev/null \
           MAAS_BASE_URL=http://maas.invalid MAAS_API_KEY=stub MAAS_MODEL=m GITHUB_TOKEN=
    "$RUNTIME" --role patch --no-clone --osv "$ws/record.json" ) >"$ws.log" 2>&1
}

patch yes; status=$?
ws="$TMP/patch-yes"
[ "$status" = 0 ] && ok "combination patch: exit 0" \
  || { nok "combination patch: exit $status"; tail -5 "$ws.log" | sed 's/^/        /'; }
grep -q '## This is a combination' "$ws/prompt.txt" 2>/dev/null \
  && ok "combination brief appended to the patch prompt" || nok "combination brief appended to the patch prompt"
grep -qF "$ws/out/combination-other.diff" "$ws/prompt.txt" 2>/dev/null && ! grep -q '{{COMBINATION' "$ws/prompt.txt" \
  && ok "its paths substituted" || nok "its paths substituted"
patch no
! grep -q '## This is a combination' "$TMP/patch-no/prompt.txt" 2>/dev/null \
  && ok "an ordinary patch gets no combination brief" || nok "an ordinary patch gets no combination brief"

printf '\nrun-agent.sh --role patch, second attempt\n'

# retry <verification-state> → prompt kept in $ws/prompt.txt
retry() {
  local ws="$TMP/retry-$1"
  mkdir -p "$ws/repo" "$ws/out"
  git -C "$ws/repo" init -q 2>/dev/null
  git -C "$ws/repo" -c user.email=t@t -c user.name=t commit -q --allow-empty -m base
  echo '{"id":"GHSA-test"}' >"$ws/record.json"
  echo '{"terminal_state":"remediable","remediating_version":"2"}' >"$ws/out/analysis.json"
  echo '{"terminal_state":"demonstrated","test":"com.example.ReplayTest#codeIsSingleUse","file":"src/test/java/com/example/ReplayTest.java","asserts":"a redeemed code is rejected","exercises":"CodeProvider#removeCodeGrant"}' >"$ws/out/exploit.json"
  if [ "$1" != none ]; then
    printf '{"terminal_state":"%s","reason":"the exploit test still fails","exploit_test":{"available":true,"failed_before":true,"passed_after":false},"regressions":[],"missing_or_altered":[],"not_established":"the replay defect is not corrected"}\n' "$1" >"$ws/out/verification.json"
  fi
  ( export PATH="$TMP/bin:$PATH" STUB_ROLE=patch WORKSPACE="$ws" SECRETS_FILE=/dev/null \
           MAAS_BASE_URL=http://maas.invalid MAAS_API_KEY=stub MAAS_MODEL=m GITHUB_TOKEN=
    "$RUNTIME" --role patch --no-clone --osv "$ws/record.json" ) >"$ws.log" 2>&1
}

retry regression
grep -q '## This is the second attempt' "$TMP/retry-regression/prompt.txt" 2>/dev/null \
  && ok "after a regression, the findings are in the prompt" || nok "after a regression, the findings are in the prompt"
grep -q 'com.example.ReplayTest#codeIsSingleUse' "$TMP/retry-regression/prompt.txt" 2>/dev/null \
  && grep -q 'The defect is still there' "$TMP/retry-regression/prompt.txt" \
  && ok "it names the exploit test that still fails" || nok "it names the exploit test that still fails"
retry verified
! grep -q '## This is the second attempt' "$TMP/retry-verified/prompt.txt" 2>/dev/null \
  && ok "a verified previous attempt adds nothing" || nok "a verified previous attempt adds nothing"
retry none
! grep -q '## This is the second attempt' "$TMP/retry-none/prompt.txt" 2>/dev/null \
  && grep -qF "$TMP/retry-none/out/exploit.json" "$TMP/retry-none/prompt.txt" \
  && ok "a first attempt gets no brief, but the demonstration as an input" || nok "a first attempt gets no brief, but the demonstration as an input"

printf '\nrun-agent.sh --role patch, the exploit test\n'

# exploit <case> [touch] → exit status; prompt and policy kept in $ws
exploit() {
  local ws="$TMP/exploit-$1" cls="${3:-com.example.ReplayTest#codeIsSingleUse}"
  mkdir -p "$ws/repo/src/test/java/com/example" "$ws/out"
  git -C "$ws/repo" init -q 2>/dev/null
  echo '<project/>' >"$ws/repo/pom.xml"
  echo 'class ReplayTest {}' >"$ws/repo/src/test/java/com/example/ReplayTest.java"
  git -C "$ws/repo" -c user.email=t@t -c user.name=t add -A
  git -C "$ws/repo" -c user.email=t@t -c user.name=t commit -q -m base
  echo '{"id":"GHSA-test"}' >"$ws/record.json"
  echo '{"terminal_state":"remediable","remediating_version":"2"}' >"$ws/out/analysis.json"
  printf '{"terminal_state":"demonstrated","test":"%s","file":"src/test/java/com/example/ReplayTest.java"}\n' "$cls" >"$ws/out/exploit.json"
  ( export PATH="$TMP/bin:$PATH" STUB_ROLE=patch STUB_TOUCH="${2:-}" WORKSPACE="$ws" SECRETS_FILE=/dev/null \
           MAAS_BASE_URL=http://maas.invalid MAAS_API_KEY=stub MAAS_MODEL=m GITHUB_TOKEN=
    "$RUNTIME" --role patch --no-clone --osv "$ws/record.json" ) >"$ws.log" 2>&1
}

exploit plain; status=$?
ws="$TMP/exploit-plain"
[ "$status" = 0 ] && ok "a patch with the exploit test in reach: exit 0" \
  || { nok "a patch with the exploit test in reach: exit $status"; tail -8 "$ws.log" | sed 's/^/        /'; }
grep -qF 'mvn -B test -Dtest=ReplayTest' "$ws/prompt.txt" 2>/dev/null \
  && ok "the prompt names the exact exploit test command" || nok "the prompt names the exact exploit test command"
grep -qF '"Bash(mvn -B test -Dtest=ReplayTest)"' "$ws/policy.json" 2>/dev/null \
  && ok "the policy allows exactly that command" || nok "the policy allows exactly that command"
! grep -qF 'Dtest=*' "$ws/policy.json" 2>/dev/null \
  && ok "and no test pattern" || nok "and no test pattern"
! grep -q 'changed the exploit test' "$ws.log" \
  && ok "an untouched exploit test passes the gate" || nok "an untouched exploit test passes the gate"

exploit touched src/test/java/com/example/ReplayTest.java; status=$?
[ "$status" != 0 ] && grep -q 'changed the exploit test' "$TMP/exploit-touched.log" \
  && ok "an edited exploit test fails the attempt" || nok "an edited exploit test fails the attempt (exit $status)"

exploit injected "" 'com.example.Replay;rm -rf x#m'
ws="$TMP/exploit-injected"
! grep -q 'Dtest=' "$ws/policy.json" 2>/dev/null && ! grep -qF 'rm -rf' "$ws/prompt.txt" 2>/dev/null \
  && ok "a class name that is not plain gives no command" || nok "a class name that is not plain gives no command"

printf '\nrun-agent.sh, the turn budget\n'

# turns <model> [MAX_TURNS_REASONING] → the --max-turns the session got
turns() {
  local ws="$TMP/turns-$1-${2:-unset}"
  mkdir -p "$ws/repo" "$ws/out"
  git -C "$ws/repo" init -q 2>/dev/null
  git -C "$ws/repo" -c user.email=t@t -c user.name=t commit -q --allow-empty -m base
  echo '{"id":"GHSA-test"}' >"$ws/record.json"
  echo '{"terminal_state":"remediable","remediating_version":"2"}' >"$ws/out/analysis.json"
  ( export PATH="$TMP/bin:$PATH" STUB_ROLE=patch WORKSPACE="$ws" SECRETS_FILE=/dev/null \
           MAAS_BASE_URL=http://maas.invalid MAAS_API_KEY=stub MAAS_MODEL="$1" GITHUB_TOKEN= MAX_TURNS=40
    [ -n "${2:-}" ] && export MAX_TURNS_REASONING="$2"
    "$RUNTIME" --role patch --no-clone --osv "$ws/record.json" ) >"$ws.log" 2>&1
  cat "$ws/max-turns" 2>/dev/null
}

[ "$(turns claude-sonnet-4-6 60)" = 40 ] && ok "a claude-* model keeps MAX_TURNS" || nok "a claude-* model keeps MAX_TURNS"
[ "$(turns glm-5-3-messages 60)" = 60 ] && ok "another model gets MAX_TURNS_REASONING" || nok "another model gets MAX_TURNS_REASONING"
[ "$(turns glm-5-3-messages)" = 40 ] && ok "and MAX_TURNS when it is not set" || nok "and MAX_TURNS when it is not set"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
(( fail == 0 ))
