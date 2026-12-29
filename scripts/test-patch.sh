#!/usr/bin/env bash
# test-patch.sh — run the patch stage on its own, once or several times, and
# report how it went: from a recorded analysis and demonstration, against a
# real checkout and baseline, with nothing delivered.
#
# Patching is where runs are least stable, and a full run spends twenty to
# thirty minutes and two sessions before it gets there. This holds those
# inputs fixed, so N runs measure the patch stage and nothing else, in about
# five minutes each (orchestration-strategy.spec.md — The Patch Stage Can Be
# Measured on Its Own; Pipeline remediate-patch).
#
# Usage:
#   test-patch.sh --repo <owner/repo> [--fixture <dir>] [--model <id>]
#                 [--runs <n>] [--sequential] [--image <ref>] [--no-follow]
#                 [--node-selector <key=value>]
#
#   --repo        the application to clone. It must be one the recorded test
#                 fits: for the default fixture, a copy of the Apache CXF
#                 Hello World template (seve3, dh-api-test-<guid>, ...).
#                 Nothing is pushed to it.
#   --fixture     recorded inputs, default
#                 agent-runtime/test/fixtures/patch-inputs/cxf-hello-world-cve-2026-68079
#   --model       default: the MaaS Secret's model. A comma-separated list
#                 (glm-5-3-messages,muse-spark-open-messages) runs every model,
#                 --runs times each, and the summary names the model per run
#   --runs        how many runs per model, default 1. They run at the same
#                 time unless --sequential; each is one agent pod and one MaaS
#                 session
#   --node-selector  schedule every pod of the runs, and their affinity
#                 assistant, on nodes with this label. Runs in parallel each
#                 pin their pods to one node (per-run ReadWriteOnce workspace);
#                 a run pinned to a node too small for the agent pod (~4 GiB)
#                 stays Pending. On ln5ds: node-role.kubernetes.io/master=
#   --no-follow   start them and print their names
#
# Exit status: 0 every run verified, 1 at least one did not, 2 configuration
# END-HELP

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
readonly NAMESPACE="${NAMESPACE:-lightwell-agents}"
readonly CACHE_CLAIM="${CACHE_CLAIM:-lightwell-maven-cache}"
readonly SERVICE_ACCOUNT="${SERVICE_ACCOUNT:-lightwell-agent}"
readonly TRACE_ACCOUNT="${TRACE_ACCOUNT:-lightwell-tracer}"

die() { printf 'test-patch: %s\n' "$*" >&2; exit 2; }
log() { printf 'test-patch: %s\n' "$*" >&2; }

REPO=""
FIXTURE="$REPO_ROOT/agent-runtime/test/fixtures/patch-inputs/cxf-hello-world-cve-2026-68079"
MODEL=""
RUNS=1
SEQUENTIAL=0
IMAGE=""
FOLLOW=1
NODE_SELECTOR=""
while [ $# -gt 0 ]; do
  case "$1" in
    --repo)       REPO="${2:?--repo needs owner/repo}"; shift 2 ;;
    --fixture)    FIXTURE="${2:?--fixture needs a directory}"; shift 2 ;;
    --model)      MODEL="${2:?--model needs a value}"; shift 2 ;;
    --runs)       RUNS="${2:?--runs needs a number}"; shift 2 ;;
    --sequential) SEQUENTIAL=1; shift ;;
    --image)      IMAGE="${2:?--image needs a value}"; shift 2 ;;
    --no-follow)  FOLLOW=0; shift ;;
    --node-selector) NODE_SELECTOR="${2:?--node-selector needs key=value}"; shift 2 ;;
    -h|--help)    sed -n '2,/^# END-HELP$/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *)            die "unknown argument: $1" ;;
  esac
done

[ -n "$REPO" ] || die "--repo is required (a copy of the application the fixture fits)"
[[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die "--repo must be owner/repo, not: $REPO"
[[ "$RUNS" =~ ^[1-9][0-9]*$ ]] || die "--runs must be a positive number"
for f in analysis.json exploit-intent.json exploit-test.java fixture.vars; do
  [ -r "$FIXTURE/$f" ] || die "$FIXTURE/$f is missing"
done
RECORD="$(sed -n 's/^RECORD=//p' "$FIXTURE/fixture.vars")"
VULNERABILITY="$(sed -n 's/^VULNERABILITY=//p' "$FIXTURE/fixture.vars")"
[ -r "$REPO_ROOT/$RECORD" ] || die "the fixture's record is not readable: $RECORD"

command -v oc >/dev/null || die "oc is not installed"
oc whoami >/dev/null 2>&1 || die "not logged in to a cluster"
oc get pipeline.tekton.dev remediate-patch -n "$NAMESPACE" >/dev/null 2>&1 \
  || die "no Pipeline remediate-patch in $NAMESPACE — the remediation-pipeline chart is older than this script"

# The application's own token, as run-remediation.sh --repo does (ADR-0011).
# Only the clone needs it; nothing is pushed.
github_secret="lightwell-github"
own_secret="lightwell-github-$(printf '%s' "$REPO" | tr 'A-Z/_' 'a-z--' | tr -c 'a-z0-9.-' '-' | sed 's/[-.]*$//')"
if [ -r "$REPO_ROOT/secrets/github-app.env" ]; then
  "$SCRIPT_DIR/provision-app-repo.sh" --repo "$REPO" --secret "$own_secret" >/dev/null \
    || die "could not mint a token for $REPO"
fi
oc get secret "$own_secret" -n "$NAMESPACE" >/dev/null 2>&1 && github_secret="$own_secret"

trace_spec=""
oc get serviceaccount "$TRACE_ACCOUNT" -n "$NAMESPACE" >/dev/null 2>&1 && trace_spec="
    - pipelineTaskName: trace
      serviceAccountName: $TRACE_ACCOUNT"

# Both ConfigMaps are named after their content, so a run still mounting one
# is never pulled out from under, and the same inputs are not stored twice.
hash_of() { cat "$@" | sha256sum | cut -c1-10; }
inputs_cm="patch-inputs-$(hash_of "$FIXTURE/analysis.json" "$FIXTURE/exploit-intent.json" "$FIXTURE/exploit-test.java")"
if ! oc get configmap "$inputs_cm" -n "$NAMESPACE" >/dev/null 2>&1; then
  oc create configmap "$inputs_cm" -n "$NAMESPACE" \
    --from-file="analysis.json=$FIXTURE/analysis.json" \
    --from-file="exploit-intent.json=$FIXTURE/exploit-intent.json" \
    --from-file="exploit-test.java=$FIXTURE/exploit-test.java" >/dev/null \
    || die "could not create ConfigMap $inputs_cm"
fi
record="$(basename "$RECORD")"
osv_cm="patch-osv-$(hash_of "$REPO_ROOT/$RECORD")"
if ! oc get configmap "$osv_cm" -n "$NAMESPACE" >/dev/null 2>&1; then
  oc create configmap "$osv_cm" -n "$NAMESPACE" --from-file="$record=$REPO_ROOT/$RECORD" >/dev/null \
    || die "could not create ConfigMap $osv_cm"
fi

label="$(printf '%s' "$REPO" | tr 'A-Z/' 'a-z-' | cut -c1-63)"
# patch-<repo>-xxxxx within 35 characters: the retry pod adds
# -patch-and-verify-pod-retry1 and Tekton hashes any name over 63.
repo_part="$(printf '%s' "${REPO#*/}" | tr 'A-Z_.' 'a-z--' | tr -c 'a-z0-9-' '-' | rev | cut -c1-22 | rev | sed 's/^-*//; s/-*$//')"

start_run() {
  oc create -n "$NAMESPACE" -o name -f - <<YAML | cut -d/ -f2
apiVersion: tekton.dev/v1
kind: PipelineRun
metadata:
  generateName: patch-$repo_part-
  labels:
    app.kubernetes.io/part-of: lightwell
    # Not lightwell.dev/application: the claim of a real run counts every
    # running PipelineRun with that label, and this one pushes nothing.
    lightwell.dev/patch-of: $label
  annotations:
    tekton.dev/auto-cleanup-pvc: "true"
    lightwell.dev/record: $record
    lightwell.dev/inputs: $inputs_cm
spec:
  pipelineRef:
    name: remediate-patch
  taskRunTemplate:
    serviceAccountName: $SERVICE_ACCOUNT
$( [ -z "$NODE_SELECTOR" ] || printf '    podTemplate:\n      nodeSelector:\n        "%s": "%s"\n' "${NODE_SELECTOR%%=*}" "${NODE_SELECTOR#*=}" )
$( [ -z "$trace_spec" ] || printf '  taskRunSpecs:%s\n' "$trace_spec" )
  timeouts:
    pipeline: 1h0m0s
  params:
    - name: application
      value: $label
    - name: repository
      value: "$REPO"
    - name: github-secret
      value: $github_secret
    - name: osv
      value: "/osv/$record"
    - name: vulnerability
      value: "$VULNERABILITY"
    - name: model
      value: "$MODEL"
    - name: cache-claim
      value: $CACHE_CLAIM
$( [ -z "$IMAGE" ] || printf '    - name: image\n      value: "%s"\n' "$IMAGE" )
  workspaces:
    - name: source
      volumeClaimTemplate:
        spec:
          accessModes: [ReadWriteOnce]
          resources:
            requests:
              storage: 5Gi
    - name: inputs
      configMap:
        name: $inputs_cm
    - name: osv
      configMap:
        name: $osv_cm
YAML
}

wait_run() {
  local run="$1" waited=0
  while [ "$waited" -lt 3600 ]; do
    [ -n "$(oc get pipelinerun "$run" -n "$NAMESPACE" -o jsonpath='{.status.completionTime}' 2>/dev/null)" ] && return 0
    sleep 15; waited=$((waited + 15))
  done
  return 1
}

log "inputs $inputs_cm ($(basename "$FIXTURE")), record $record, application $REPO"
log "model(s) ${MODEL:-from the MaaS Secret}, $RUNS run(s) each$([ "$SEQUENTIAL" -eq 1 ] && echo ', one after another')"

runs=()
declare -A run_model=()
IFS=',' read -r -a models <<<"${MODEL:-}"
[ "${#models[@]}" -gt 0 ] || models=("")
for model in "${models[@]}"; do
  MODEL="$model"
  for i in $(seq 1 "$RUNS"); do
    run="$(start_run)"
    [ -n "$run" ] || die "could not create PipelineRun $i${model:+ for $model}"
    runs+=("$run")
    run_model[$run]="${model:-default}"
    log "started $run${model:+ ($model)}"
    [ "$SEQUENTIAL" -eq 1 ] && [ "$FOLLOW" -eq 1 ] && wait_run "$run"
  done
done
[ "$FOLLOW" -eq 1 ] || { printf '%s\n' "${runs[@]}"; exit 0; }
for run in "${runs[@]}"; do wait_run "$run" || log "$run did not finish within an hour"; done

# One line per attempt, read off the pods: the workspace is gone with the run.
attempt_line() { # <pod>
  local pod="$1" p v
  p="$(oc logs -n "$NAMESPACE" "$pod" -c step-patch 2>/dev/null)"
  v="$(oc logs -n "$NAMESPACE" "$pod" -c step-verify 2>/dev/null)"
  printf '%s|%s|%s|%s|%s\n' \
    "$(sed -n 's/.*  turns: //p' <<<"$p" | head -1)" \
    "$(sed -n 's/.*  stopped: //p' <<<"$p" | head -1)" \
    "$(grep -c 'denied Bash' <<<"$p")" \
    "$(sed -n 's/^run-agent:   state: //p' <<<"$p" | head -1)" \
    "$(sed -n 's/^run-agent:   state: //p' <<<"$v" | head -1)"
}

verified=0
printf '\n%-26s %-24s %-10s %s\n' RUN MODEL OUTCOME "ATTEMPTS (patch turns, stop, denied, patch state → verification)" >&2
for run in "${runs[@]}"; do
  reason="$(oc get pipelinerun "$run" -n "$NAMESPACE" -o jsonpath='{.status.conditions[0].reason}' 2>/dev/null)"
  seed="$(oc get taskrun -n "$NAMESPACE" -l "tekton.dev/pipelineRun=$run,tekton.dev/pipelineTask=seed" \
    -o jsonpath='{.items[0].status.results[?(@.name=="terminal-state")].value}' 2>/dev/null)"
  attempts=""
  for pod in $(oc get pod -n "$NAMESPACE" -l "tekton.dev/pipelineRun=$run,tekton.dev/pipelineTask=patch-and-verify" \
                 -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}' 2>/dev/null | sort); do
    IFS='|' read -r turns stop denied pstate vstate <<<"$(attempt_line "$pod")"
    attempts+="[${turns:-?}t ${stop:-?} ${denied}d ${pstate:-none}→${vstate:-none}] "
  done
  outcome="not-verified"
  [ "$reason" = "Succeeded" ] && { outcome="verified"; verified=$((verified + 1)); }
  [ "$seed" = "demonstrated" ] || attempts="seed: ${seed:-none} — nothing patched"
  printf '%-26s %-24s %-10s %s\n' "$run" "${run_model[$run]}" "$outcome" "$attempts" >&2
done
printf '\n%d of %d verified\n' "$verified" "${#runs[@]}" >&2
[ "$verified" -eq "${#runs[@]}" ]
