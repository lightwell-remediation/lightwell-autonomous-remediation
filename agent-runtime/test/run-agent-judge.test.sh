#!/usr/bin/env bash
# run-agent-judge.test.sh — run-agent.sh end to end for the judge role, with a
# stub in place of the harness. No model, no network.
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

printf '\n%d passed, %d failed\n' "$pass" "$fail"
(( fail == 0 ))
