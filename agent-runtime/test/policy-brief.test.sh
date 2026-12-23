#!/usr/bin/env bash
# policy-brief.test.sh — the policy a session is told about is the one it runs under.
#
# Every role policy must produce a brief that lists each of its allow and deny
# rules verbatim, the runtime must pass that brief to the harness, and a policy
# that cannot be parsed must stop the run rather than launch a session that
# was told nothing.
#
# Contract: specs/platform/agent-runtime.spec.md — Session Knows Its Policy
#
# Usage: agent-runtime/test/policy-brief.test.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly BRIEF="$SCRIPT_DIR/../lib/policy-brief.js"
readonly POLICIES="$SCRIPT_DIR/../claude"
readonly RUNTIME="$SCRIPT_DIR/../run-agent.sh"

pass=0
fail=0

ok()   { printf '  ok    %s\n' "$1"; (( pass++ )); }
nok()  { printf '  FAIL  %s\n' "$1"; (( fail++ )); }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

for policy in "$POLICIES"/settings*.json; do
  name="$(basename "$policy")"
  if ! brief="$(node "$BRIEF" "$policy")"; then
    nok "$name: no brief"
    continue
  fi
  missing=0
  while IFS= read -r rule; do
    grep -qF -- "- \`$rule\`" <<<"$brief" || { nok "$name: rule not in brief: $rule"; missing=1; }
  done < <(node -e '
    const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).permissions;
    for (const r of [...(p.allow || []), ...(p.deny || [])]) console.log(r);
  ' "$policy")
  (( missing == 0 )) && ok "$name: every rule is in the brief"
  grep -q "is refused" <<<"$brief" && ok "$name: says anything else is refused" \
    || nok "$name: does not say anything else is refused"
done

# A role with no shell is told so, instead of finding out by trying.
if node "$BRIEF" "$POLICIES/settings.analyze.json" | grep -q "no shell"; then
  ok "analyze is told it has no shell"
else
  nok "analyze is not told it has no shell"
fi
if node "$BRIEF" "$POLICIES/settings.demonstrate.json" | grep -q "no shell"; then
  nok "demonstrate is told it has no shell, but its policy allows mvn"
else
  ok "demonstrate is not told it has no shell"
fi

# A policy change reaches the brief with no prompt edited.
cat >"$tmp/new.json" <<'JSON'
{ "permissions": { "allow": ["Read", "Bash(mvn -B verify:*)"], "deny": [] } }
JSON
node "$BRIEF" "$tmp/new.json" | grep -qF -- '- `Bash(mvn -B verify:*)`' \
  && ok "a new allowed command appears in the brief" \
  || nok "a new allowed command does not appear in the brief"

# An unreadable policy fails, so run-agent.sh dies before the harness starts.
printf '{ not json' >"$tmp/broken.json"
if node "$BRIEF" "$tmp/broken.json" >/dev/null 2>&1; then
  nok "a broken policy produced a brief"
else
  ok "a broken policy fails"
fi
node "$BRIEF" "$tmp/missing.json" >/dev/null 2>&1 \
  && nok "a missing policy produced a brief" || ok "a missing policy fails"

# The runtime hands the brief to the harness.
grep -qF -- '--append-system-prompt "$SESSION_POLICY"' "$RUNTIME" \
  && ok "run-agent.sh passes the brief to claude" \
  || nok "run-agent.sh does not pass the brief to claude"
grep -qF -- '|| die "cannot describe the policy' "$RUNTIME" \
  && ok "run-agent.sh dies when the brief cannot be built" \
  || nok "run-agent.sh launches without a brief"

# In the image, run-agent.sh sits in /usr/local/bin and finds lib/ through
# an environment variable per script: without it the brief cannot be built and
# every role exits 2 before its session (seen on jthxh, 2026-12-23).
grep -qE '^\s*POLICY_BRIEF=/opt/agent-runtime/lib/policy-brief\.js' "$SCRIPT_DIR/../Containerfile" \
  && ok "the image points POLICY_BRIEF at lib/policy-brief.js" \
  || nok "the Containerfile does not set POLICY_BRIEF"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
(( fail == 0 ))
