#!/usr/bin/env bash
# test-candidate-cancel.sh — does cancelling a TaskRun reach its script?
#
# remediation-candidate stops its child PipelineRun when the parent is
# cancelled by trapping SIGTERM: cancelling the parent cancels the candidate
# TaskRun, Tekton deletes its pod, and Kubernetes sends the container SIGTERM.
# Whether the signal gets past Tekton's entrypoint to the step's script is the
# open question in ADR-0014. If it does not, a candidate runs to its own
# timeout after its parent is cancelled — harmless, it never delivers, but it
# spends inference for nothing.
#
# This runs the same pattern — cli image, bash, trap on TERM, sleep & wait —
# in a TaskRun, cancels it, and reads back whether the trap wrote its marker
# to the handoff volume. Costs a few seconds of two small pods.
#
# Usage: test-candidate-cancel.sh
# Exit:  0 the trap ran on cancellation
#        1 it did not, or the probe could not be read back
#        2 configuration error

set -uo pipefail

readonly NAMESPACE="${NAMESPACE:-lightwell-agents}"
readonly CLAIM="${HANDOFF_CLAIM:-lightwell-candidates}"
readonly SA="${SERVICE_ACCOUNT:-lightwell-agent}"
readonly CLI="${CLI_IMAGE:-image-registry.openshift-image-registry.svc:5000/openshift/cli:latest}"

die() { printf 'test-candidate-cancel: %s\n' "$*" >&2; exit 2; }
log() { printf 'test-candidate-cancel: %s\n' "$*" >&2; }

command -v oc >/dev/null || die "oc is not installed"
oc whoami >/dev/null 2>&1 || die "not logged in to a cluster"
oc get pvc "$CLAIM" -n "$NAMESPACE" >/dev/null 2>&1 \
  || die "no $CLAIM claim — the chart that defines remediate-judged is not deployed"

marker=".sigterm-probe-$(date +%s)"

# probe <name-prefix> <script>: a TaskRun with the handoff volume mounted.
probe() {
  oc create -n "$NAMESPACE" -o name -f - <<YAML | cut -d/ -f2
apiVersion: tekton.dev/v1
kind: TaskRun
metadata:
  generateName: $1-
  labels:
    app.kubernetes.io/part-of: lightwell-remediation
    lightwell.dev/probe: candidate-cancel
spec:
  serviceAccountName: $SA
  podTemplate:
    volumes:
      - name: handoff
        persistentVolumeClaim:
          claimName: $CLAIM
  taskSpec:
    steps:
      - name: probe
        image: $CLI
        volumeMounts:
          - name: handoff
            mountPath: /handoff
        script: |
$(printf '%s\n' "$2" | sed 's/^/          /')
YAML
}

reason_of() { oc get taskrun "$1" -n "$NAMESPACE" -o jsonpath='{.status.conditions[0].reason}' 2>/dev/null; }

# The same shape as remediation-candidate's wait.
waiter="$(probe sigterm-probe "#!/usr/bin/env bash
cancel() { echo \"trapped \$(date -u +%T)\" > /handoff/$marker; exit 143; }
trap cancel TERM INT
echo running > /handoff/$marker.started
while :; do sleep 5 & wait \$!; done")"
[ -n "$waiter" ] || die "could not create the probe TaskRun"
log "probe $waiter started"

for _ in $(seq 1 60); do [ "$(reason_of "$waiter")" = Running ] && break; sleep 2; done
[ "$(reason_of "$waiter")" = Running ] || die "probe never reached Running ($(reason_of "$waiter"))"
sleep 10

oc patch taskrun "$waiter" -n "$NAMESPACE" --type merge \
  -p '{"spec":{"status":"TaskRunCancelled"}}' >/dev/null || die "could not cancel the probe"
log "cancelled at $(date -u +%T)"
for _ in $(seq 1 30); do [ -n "$(oc get taskrun "$waiter" -n "$NAMESPACE" -o jsonpath='{.status.completionTime}')" ] && break; sleep 2; done
sleep 5

reader="$(probe sigterm-read "#!/usr/bin/env bash
cat /handoff/$marker.started 2>/dev/null || echo 'never started'
cat /handoff/$marker 2>/dev/null || echo 'no marker'
rm -f /handoff/$marker /handoff/$marker.started")"
[ -n "$reader" ] || die "could not create the reader TaskRun"
for _ in $(seq 1 60); do
  case "$(reason_of "$reader")" in Succeeded|Failed) break ;; esac; sleep 2
done
out="$(oc logs -n "$NAMESPACE" "$(oc get taskrun "$reader" -n "$NAMESPACE" -o jsonpath='{.status.podName}')" 2>/dev/null)"
printf '%s\n' "$out" | sed 's/^/  /' >&2

oc delete taskrun "$waiter" "$reader" -n "$NAMESPACE" --ignore-not-found >/dev/null 2>&1

if printf '%s\n' "$out" | grep -q '^trapped'; then
  log "ok — SIGTERM reached the step's script; cancelling a judged run cancels its candidates"
  exit 0
fi
log "the trap did not run — a cancelled judged run leaves its candidates to their own timeout (ADR-0014)"
exit 1
