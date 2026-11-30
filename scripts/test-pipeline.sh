#!/usr/bin/env bash
# test-pipeline.sh — run the Tekton orchestration against recorded documents.
#
# Every phase is a document in and a document out, so the whole sequence
# replays with no session started: the when expressions, the skip
# propagation, the bounded retry, the sentinel that stops a non-regression
# from being retried, and the two workspaces. In seconds, for nothing, and
# with no MaaS, GitHub or Lightwell credentials involved.
#
# It asserts the run's status **and** which tasks were skipped. The status
# alone is not enough: a run that succeeds having skipped the wrong half of
# the sequence looks identical to one that did the work.
#
# Usage:
#   test-pipeline.sh                 every scenario, remediate and remediate-judged
#   test-pipeline.sh delivered ...   the named ones
#
# Scenarios named judged-* replay the dual-agent run (ADR-0014): a scenario
# directory holds parent/, a/ and b/, each its own ConfigMap, and the parent
# starts both candidates as PipelineRuns of their own. The parent's status and
# skips are asserted as for remediate, and each candidate's status besides.
#
# Exit status:
#   0  every scenario behaved as its expectations say
#   1  at least one did not
#   2  configuration error

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly REPO_ROOT="$SCRIPT_DIR/.."
readonly SCENARIOS="$REPO_ROOT/agent-runtime/test/fixtures/scenarios"
readonly NAMESPACE="${NAMESPACE:-lightwell-agents}"
readonly CACHE_CLAIM="${CACHE_CLAIM:-lightwell-maven-cache}"
readonly SERVICE_ACCOUNT="${SERVICE_ACCOUNT:-lightwell-agent}"
readonly CLAIM_ACCOUNT="${CLAIM_ACCOUNT:-lightwell-run-claim}"
readonly ORCHESTRATOR_ACCOUNT="${ORCHESTRATOR_ACCOUNT:-lightwell-orchestrator}"
readonly TRACE_ACCOUNT="${TRACE_ACCOUNT:-lightwell-tracer}"

# The trace task runs under the tracer's identity only where the chart created
# one, which it does when a backend that needs it is selected (ADR-0010).
# Elsewhere it runs as the agent and sends nothing.
trace_spec=""
if oc get serviceaccount "$TRACE_ACCOUNT" -n "$NAMESPACE" >/dev/null 2>&1; then
  trace_spec="
    - pipelineTaskName: trace
      serviceAccountName: $TRACE_ACCOUNT"
fi
readonly STATUS_DIR="$REPO_ROOT/.agent-status"
readonly TIMEOUT="${TIMEOUT:-600}"
readonly EXIT_CONFIG=2

die() { printf 'test-pipeline: %s\n' "$*" >&2; exit "$EXIT_CONFIG"; }
log() { printf 'test-pipeline: %s\n' "$*" >&2; }

command -v oc >/dev/null || die "oc is not installed"
oc whoami >/dev/null 2>&1 || die "not logged in to a cluster"
[ -d "$SCENARIOS" ] || die "scenario directory not found: $SCENARIOS"

# What each scenario must do. The skipped list is the load-bearing half:
# "succeeded" says a run finished, not that it did the right thing.
#
# The attempt counts differ from the same scenarios through
# `remediate.sh --replay`, and only for cannot-verify: the local sequencer
# decides not to re-enter patching and stops at one, while Tekton's retries
# field cannot discriminate between failures, so a second attempt starts and
# the patch step exits on the sentinel having started no session. Two
# attempts, no patching, nothing spent. The substance of "never retried"
# holds; the count does not, and pretending otherwise here would hide it.
#
#   <scenario>|<expected status>|<comma-separated tasks that must be skipped>|<attempts of patch-and-verify>
readonly EXPECTATIONS=(
  "delivered|Succeeded||1"
  "no-action-needed|Succeeded|baseline,demonstrate,patch-and-verify,sbom,deliver|0"
  "red-baseline|Failed|demonstrate,patch-and-verify,sbom,deliver|0"
  "retry-then-verified|Succeeded||2"
  "retry-then-regression|Failed|sbom,deliver|2"
  "cannot-verify|Failed|sbom,deliver|2"
)

# The dual-agent run. A failed candidate does not fail its candidate task —
# it is evidence for the judge — so the candidates' own statuses are asserted
# separately; "-" where the candidate must never have been started. c is the
# combination, started only on a combine verdict.
#
#   <scenario>|<expected status>|<skipped tasks>|<a status>|<b status>|<c status>
readonly NO_COMBINE="publish-judgement,combine,settle"
readonly JUDGED_EXPECTATIONS=(
  "judged-selected|Succeeded|$NO_COMBINE|Succeeded|Failed|-"
  "judged-rejected|Failed|$NO_COMBINE,adopt,sbom,deliver|Succeeded|Succeeded|-"
  "judged-combine|Succeeded||Succeeded|Succeeded|Succeeded"
  "judged-combine-fallback|Succeeded||Succeeded|Succeeded|Failed"
  "judged-no-candidate|Failed|judge,$NO_COMBINE,adopt,sbom,deliver|Failed|Failed|-"
  "judged-red-baseline|Failed|publish-base,candidate-a,candidate-b,collect,judge,$NO_COMBINE,adopt,sbom,deliver|-|-|-"
  "judged-nothing-needed|Succeeded|judge,$NO_COMBINE,adopt,sbom,deliver|Succeeded|Succeeded|-"
  "judged-bad-judgement|Failed|$NO_COMBINE,adopt,sbom,deliver|Succeeded|Failed|-"
)

wanted=("$@")
mkdir -p "$STATUS_DIR"

expectation_for() {
  local name="$1" row
  for row in "${EXPECTATIONS[@]}" "${JUDGED_EXPECTATIONS[@]}"; do
    [ "${row%%|*}" = "$name" ] && { printf '%s' "$row"; return 0; }
  done
  return 1
}

run_scenario() {
  local name="$1"
  local dir="$SCENARIOS/$name"
  local row expected_status expected_skips expected_attempts
  row="$(expectation_for "$name")" || { log "no expectations recorded for $name"; return 1; }
  IFS='|' read -r _ expected_status expected_skips expected_attempts <<<"$row"

  [ -d "$dir" ] || { log "$name: scenario directory missing"; return 1; }

  local cm="replay-$name"
  # Each scenario claims a distinct application, so scenarios can be run
  # concurrently without the one-run-per-application claim refusing them —
  # which would be the claim working, not a problem to configure around.
  oc delete configmap "$cm" -n "$NAMESPACE" --ignore-not-found >/dev/null 2>&1
  oc create configmap "$cm" -n "$NAMESPACE" --from-file="$dir" >/dev/null \
    || { log "$name: could not create the fixtures ConfigMap"; return 1; }

  local run
  run="$(oc create -n "$NAMESPACE" -o name -f - <<YAML | cut -d/ -f2
apiVersion: tekton.dev/v1
kind: PipelineRun
metadata:
  generateName: replay-$name-
  labels:
    app.kubernetes.io/part-of: lightwell-remediation
    lightwell.dev/scenario: $name
    lightwell.dev/application: $cm
  annotations:
    tekton.dev/auto-cleanup-pvc: "true"
spec:
  pipelineRef:
    name: remediate
  taskRunTemplate:
    serviceAccountName: $SERVICE_ACCOUNT
  # Only the claim talks to the Kubernetes API, and only it gets an identity
  # that can. The agent's service account holds no Role, deliberately.
  taskRunSpecs:
    - pipelineTaskName: claim-application
      serviceAccountName: $CLAIM_ACCOUNT$trace_spec
  timeouts:
    pipeline: 0h15m0s
  params:
    - name: application
      value: $cm
    - name: replay
      value: "true"
    - name: cache-claim
      value: $CACHE_CLAIM
  workspaces:
    - name: source
      volumeClaimTemplate:
        spec:
          accessModes: [ReadWriteOnce]
          resources:
            requests:
              storage: 1Gi
    - name: fixtures
      configMap:
        name: $cm
YAML
  )"
  [ -n "$run" ] || { log "$name: could not create the PipelineRun"; return 1; }
  log "$name: started $run"

  local waited=0
  while [ "$waited" -lt "$TIMEOUT" ]; do
    local completion
    completion="$(oc get pipelinerun "$run" -n "$NAMESPACE" \
      -o jsonpath='{.status.completionTime}' 2>/dev/null)"
    [ -n "$completion" ] && break
    sleep 5
    waited=$(( waited + 5 ))
  done

  oc get pipelinerun "$run" -n "$NAMESPACE" -o json 2>/dev/null >"$STATUS_DIR/$name.json" \
    || { log "$name: could not read the run back"; return 1; }
  # The TaskRuns carry retriesStatus, which is where the bounded retry shows
  # up: one entry means a second attempt happened.
  oc get taskruns -n "$NAMESPACE" -l "tekton.dev/pipelineRun=$run" -o json \
    2>/dev/null >"$STATUS_DIR/$name.taskruns.json" || true

  python3 -I "$SCRIPT_DIR/lib/assert-run.py" \
    "$STATUS_DIR/$name.json" "$STATUS_DIR/$name.taskruns.json" \
    "$name" "$expected_status" "$expected_skips" "$expected_attempts"
}

# wait_for <run>: until it has a completionTime, or TIMEOUT.
wait_for() {
  local run="$1" waited=0 completion
  while [ "$waited" -lt "$TIMEOUT" ]; do
    completion="$(oc get pipelinerun "$run" -n "$NAMESPACE" \
      -o jsonpath='{.status.completionTime}' 2>/dev/null)"
    [ -n "$completion" ] && return 0
    sleep 5
    waited=$(( waited + 5 ))
  done
  return 1
}

run_judged_scenario() {
  local name="$1"
  local dir="$SCENARIOS/$name"
  local row expected_status expected_skips expected_a expected_b expected_c
  row="$(expectation_for "$name")" || { log "no expectations recorded for $name"; return 1; }
  IFS='|' read -r _ expected_status expected_skips expected_a expected_b expected_c <<<"$row"
  [ -d "$dir/parent" ] || { log "$name: scenario directory missing"; return 1; }

  local cm="replay-$name" part
  for part in parent a b c; do
    [ -d "$dir/$part" ] || continue
    local part_cm="$cm"; [ "$part" = parent ] || part_cm="$cm-$part"
    oc delete configmap "$part_cm" -n "$NAMESPACE" --ignore-not-found >/dev/null 2>&1
    oc create configmap "$part_cm" -n "$NAMESPACE" --from-file="$dir/$part" >/dev/null \
      || { log "$name: could not create the $part fixtures ConfigMap"; return 1; }
  done

  # generateName prefix capped so the parent's name stays within 33 and its
  # candidates' (<parent>-a) within 35 (ADR-0014).
  local prefix="rj-${name#judged-}"; prefix="${prefix:0:27}-"
  local run
  run="$(oc create -n "$NAMESPACE" -o name -f - <<YAML | cut -d/ -f2
apiVersion: tekton.dev/v1
kind: PipelineRun
metadata:
  generateName: $prefix
  labels:
    app.kubernetes.io/part-of: lightwell-remediation
    lightwell.dev/scenario: $name
    lightwell.dev/application: $cm
  annotations:
    tekton.dev/auto-cleanup-pvc: "true"
spec:
  pipelineRef:
    name: remediate-judged
  taskRunTemplate:
    serviceAccountName: $SERVICE_ACCOUNT
  taskRunSpecs:
    - pipelineTaskName: claim-application
      serviceAccountName: $CLAIM_ACCOUNT
    - pipelineTaskName: candidate-a
      serviceAccountName: $ORCHESTRATOR_ACCOUNT
    - pipelineTaskName: candidate-b
      serviceAccountName: $ORCHESTRATOR_ACCOUNT
    - pipelineTaskName: combine
      serviceAccountName: $ORCHESTRATOR_ACCOUNT
    - pipelineTaskName: cleanup
      serviceAccountName: $ORCHESTRATOR_ACCOUNT$trace_spec
  timeouts:
    pipeline: 0h25m0s
  params:
    - name: application
      value: $cm
    - name: replay
      value: "true"
    - name: cache-claim
      value: $CACHE_CLAIM
    - name: fixtures-a
      value: $cm-a
    - name: fixtures-b
      value: $cm-b
    - name: fixtures-c
      value: $cm-c
  workspaces:
    - name: source
      volumeClaimTemplate:
        spec:
          accessModes: [ReadWriteOnce]
          resources:
            requests:
              storage: 1Gi
    - name: fixtures
      configMap:
        name: $cm
YAML
  )"
  [ -n "$run" ] || { log "$name: could not create the PipelineRun"; return 1; }
  log "$name: started $run"
  wait_for "$run" || log "$name: $run did not finish within ${TIMEOUT}s"

  oc get pipelinerun "$run" -n "$NAMESPACE" -o json 2>/dev/null >"$STATUS_DIR/$name.json" \
    || { log "$name: could not read the run back"; return 1; }
  oc get taskruns -n "$NAMESPACE" -l "tekton.dev/pipelineRun=$run" -o json \
    2>/dev/null >"$STATUS_DIR/$name.taskruns.json" || true

  local ok=0
  python3 -I "$SCRIPT_DIR/lib/assert-run.py" \
    "$STATUS_DIR/$name.json" "$STATUS_DIR/$name.taskruns.json" \
    "$name" "$expected_status" "$expected_skips" 0 || ok=1

  local c expected actual
  for c in a b c; do
    case "$c" in a) expected="$expected_a" ;; b) expected="$expected_b" ;; c) expected="${expected_c:--}" ;; esac
    actual="$(oc get pipelinerun "$run-$c" -n "$NAMESPACE" \
      -o jsonpath='{.status.conditions[?(@.type=="Succeeded")].status}' 2>/dev/null)"
    actual="$(case "$actual" in True) echo Succeeded ;; False) echo Failed ;; "") echo - ;; *) echo Unknown ;; esac)"
    if [ "$actual" = "$expected" ]; then
      printf '  ok    %s candidate %s — %s\n' "$name" "$c" "$actual" >&2
    else
      printf '  FAIL  %s candidate %s — %s, expected %s\n' "$name" "$c" "$actual" "$expected" >&2
      ok=1
    fi
  done
  return "$ok"
}

scenarios=()
if [ "${#wanted[@]}" -gt 0 ]; then
  scenarios=("${wanted[@]}")
else
  for row in "${EXPECTATIONS[@]}" "${JUDGED_EXPECTATIONS[@]}"; do scenarios+=("${row%%|*}"); done
fi

pass=0
fail=0
failed_names=()
for name in "${scenarios[@]}"; do
  printf '\n'
  runner=run_scenario
  case "$name" in judged-*) runner=run_judged_scenario ;; esac
  if "$runner" "$name"; then
    pass=$(( pass + 1 ))
  else
    fail=$(( fail + 1 )); failed_names+=("$name")
  fi
done

printf '\ntest-pipeline: %d passed, %d failed\n' "$pass" "$fail" >&2
[ "$fail" -eq 0 ] || printf 'test-pipeline: failed: %s\n' "${failed_names[*]}" >&2

python3 -I - "$STATUS_DIR/test-pipeline.json" "$pass" "$fail" "${failed_names[*]:-}" <<'PY'
import json, sys, time
path, passed, failed, names = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
json.dump({
    "script": "test-pipeline",
    "finished": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    "passed": passed,
    "failed": failed,
    "failed_scenarios": names.split() if names else [],
    "exit": 0 if failed == 0 else 1,
}, open(path, "w"), indent=2)
PY

[ "$fail" -eq 0 ]
