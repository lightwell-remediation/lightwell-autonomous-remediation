#!/usr/bin/env bash
# test-judge.sh — run the judge on its own over a recorded pair of candidates,
# with one or several judge models, and report each verdict.
#
# The judge's verdict decides what a dual-agent run delivers, and a full run
# spends twenty minutes and two candidates before it gets there. This holds the
# candidates fixed — recorded from a real run's workspace while its judge ran —
# so judge models are compared on the same input (orchestration-strategy.spec.md
# — The Judge Can Be Measured on Its Own; Pipeline remediate-judge).
#
# Usage:
#   test-judge.sh --repo <owner/repo> --fixture <dir> [--model <id>[,<id>...]]
#                 [--runs <n>] [--image <ref>] [--no-follow]
#                 [--node-selector <key=value>]
#
#   --repo        the application the candidates were made on. Cloned for the
#                 judge to read; nothing is pushed to it.
#   --fixture     agent-runtime/test/fixtures/judge-inputs/<name>: candidates.tar.gz
#                 (candidates/<name>/ as collect leaves it) and fixture.vars
#                 (RECORD, VULNERABILITY, and the recorded run's verdict)
#   --model       judge model(s), comma-separated; default the MaaS Secret's
#   --runs        runs per model, default 1, all at the same time
#   --node-selector  see test-patch.sh
#   --no-follow   start them and print their names
#
# Exit status: 0 every run reached a judgement that stands, 1 otherwise,
# 2 configuration error
# END-HELP

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
readonly NAMESPACE="${NAMESPACE:-lightwell-agents}"
readonly CACHE_CLAIM="${CACHE_CLAIM:-lightwell-maven-cache}"
readonly SERVICE_ACCOUNT="${SERVICE_ACCOUNT:-lightwell-agent}"
readonly TRACE_ACCOUNT="${TRACE_ACCOUNT:-lightwell-tracer}"

die() { printf 'test-judge: %s\n' "$*" >&2; exit 2; }
log() { printf 'test-judge: %s\n' "$*" >&2; }

REPO=""
FIXTURE=""
MODEL=""
RUNS=1
IMAGE=""
FOLLOW=1
NODE_SELECTOR=""
while [ $# -gt 0 ]; do
  case "$1" in
    --repo)       REPO="${2:?--repo needs owner/repo}"; shift 2 ;;
    --fixture)    FIXTURE="${2:?--fixture needs a directory}"; shift 2 ;;
    --model)      MODEL="${2:?--model needs a value}"; shift 2 ;;
    --runs)       RUNS="${2:?--runs needs a number}"; shift 2 ;;
    --image)      IMAGE="${2:?--image needs a value}"; shift 2 ;;
    --no-follow)  FOLLOW=0; shift ;;
    --node-selector) NODE_SELECTOR="${2:?--node-selector needs key=value}"; shift 2 ;;
    -h|--help)    sed -n '2,/^# END-HELP$/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *)            die "unknown argument: $1" ;;
  esac
done

[ -n "$REPO" ] || die "--repo is required"
[[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die "--repo must be owner/repo, not: $REPO"
[ -n "$FIXTURE" ] || die "--fixture is required"
[[ "$RUNS" =~ ^[1-9][0-9]*$ ]] || die "--runs must be a positive number"
for f in candidates.tar.gz fixture.vars; do
  [ -r "$FIXTURE/$f" ] || die "$FIXTURE/$f is missing"
done
RECORD="$(sed -n 's/^RECORD=//p' "$FIXTURE/fixture.vars")"
VULNERABILITY="$(sed -n 's/^VULNERABILITY=//p' "$FIXTURE/fixture.vars")"
RECORDED_VERDICT="$(sed -n 's/^VERDICT=//p' "$FIXTURE/fixture.vars")"
[ -r "$REPO_ROOT/$RECORD" ] || die "the fixture's record is not readable: $RECORD"

command -v oc >/dev/null || die "oc is not installed"
oc whoami >/dev/null 2>&1 || die "not logged in to a cluster"
oc get pipeline.tekton.dev remediate-judge -n "$NAMESPACE" >/dev/null 2>&1 \
  || die "no Pipeline remediate-judge in $NAMESPACE — the remediation-pipeline chart is older than this script"

# The application's own token, as run-remediation.sh --repo does (ADR-0011).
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

# Named after their content, like test-patch.sh's.
hash_of() { cat "$@" | sha256sum | cut -c1-10; }
inputs_cm="judge-inputs-$(hash_of "$FIXTURE/candidates.tar.gz")"
if ! oc get configmap "$inputs_cm" -n "$NAMESPACE" >/dev/null 2>&1; then
  oc create configmap "$inputs_cm" -n "$NAMESPACE" \
    --from-file="candidates.tar.gz=$FIXTURE/candidates.tar.gz" >/dev/null \
    || die "could not create ConfigMap $inputs_cm"
fi
record="$(basename "$RECORD")"
osv_cm="patch-osv-$(hash_of "$REPO_ROOT/$RECORD")"
if ! oc get configmap "$osv_cm" -n "$NAMESPACE" >/dev/null 2>&1; then
  oc create configmap "$osv_cm" -n "$NAMESPACE" --from-file="$record=$REPO_ROOT/$RECORD" >/dev/null \
    || die "could not create ConfigMap $osv_cm"
fi

label="$(printf '%s' "$REPO" | tr 'A-Z/' 'a-z-' | cut -c1-63)"
repo_part="$(printf '%s' "${REPO#*/}" | tr 'A-Z_.' 'a-z--' | tr -c 'a-z0-9-' '-' | rev | cut -c1-22 | rev | sed 's/^-*//; s/-*$//')"

start_run() {
  oc create -n "$NAMESPACE" -o name -f - <<YAML | cut -d/ -f2
apiVersion: tekton.dev/v1
kind: PipelineRun
metadata:
  generateName: judge-$repo_part-
  labels:
    app.kubernetes.io/part-of: lightwell
    # Not lightwell.dev/application: nothing here is claimed or pushed.
    lightwell.dev/judge-of: $label
  annotations:
    tekton.dev/auto-cleanup-pvc: "true"
    lightwell.dev/record: $record
    lightwell.dev/inputs: $inputs_cm
spec:
  pipelineRef:
    name: remediate-judge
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
              storage: 1Gi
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
log "judge model(s) ${MODEL:-from the MaaS Secret}, $RUNS run(s) each${RECORDED_VERDICT:+; recorded verdict: $RECORDED_VERDICT}"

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
  done
done
[ "$FOLLOW" -eq 1 ] || { printf '%s\n' "${runs[@]}"; exit 0; }
for run in "${runs[@]}"; do wait_run "$run" || log "$run did not finish within an hour"; done

stood=0
printf '\n%-26s %-24s %-10s %-6s %s\n' RUN MODEL VERDICT TURNS "SELECTED / BASE-FALLBACK" >&2
for run in "${runs[@]}"; do
  pod="$(oc get pod -n "$NAMESPACE" -l "tekton.dev/pipelineRun=$run,tekton.dev/pipelineTask=judge" \
           -o jsonpath='{.items[0].metadata.name}' 2>/dev/null)"
  logs="$( [ -n "$pod" ] && oc logs -n "$NAMESPACE" "$pod" -c step-run 2>/dev/null || true)"
  [ -n "$logs" ] || logs="$( [ -n "$pod" ] && oc logs -n "$NAMESPACE" "$pod" --all-containers 2>/dev/null || true)"
  verdict="$(sed -n 's/^run-agent:   verdict: //p' <<<"$logs" | head -1)"
  turns="$(sed -n 's/.*  turns: //p' <<<"$logs" | head -1)"
  choice="$(sed -n -e 's/^run-agent:   selected: //p' -e 's/^run-agent:   base \/ fallback: //p' <<<"$logs" | head -1)"
  grep -q '^run-agent: judgement stands' <<<"$logs" && stood=$((stood + 1)) || verdict="${verdict:-none} (not standing)"
  printf '%-26s %-24s %-10s %-6s %s\n' "$run" "${run_model[$run]}" "${verdict:-none}" "${turns:-?}" "${choice:-—}" >&2
done
printf '\n%d of %d judgements stand%s\n' "$stood" "${#runs[@]}" "${RECORDED_VERDICT:+ (recorded run: $RECORDED_VERDICT)}" >&2
[ "$stood" -eq "${#runs[@]}" ]
