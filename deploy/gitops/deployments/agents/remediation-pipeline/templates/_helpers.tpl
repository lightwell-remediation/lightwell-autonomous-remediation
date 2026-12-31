{{/*
Environment for any step that runs the agent runtime.

The Secrets' keys are already named after the variables the runtime reads, so
envFrom carries them without a mapping. The Lightwell one is optional on
purpose: the replay scenarios start no session and need no credentials, and a
missing optional Secret leaves the variables unset rather than failing to
schedule the pod.
*/}}
{{- define "remediation.agentEnv" -}}
envFrom:
  - secretRef:
      name: {{ .Values.secrets.maas }}
  - secretRef:
      name: {{ .Values.secrets.github }}
env:
  {{- if .Values.maven.mirrorUrl }}
  # Maven resolves through Nexus (maven.mirrorUrl, ADR-0019). The global
  # settings carry the mirror; the application's own settings.xml still
  # applies. LW_MAVEN_REPO_URL is only there so that settings.xml, which
  # names a repository from it, sees a valid URL: the mirror replaces it.
  - name: MAVEN_ARGS
    value: "-gs /etc/lightwell/maven/settings.xml"
  - name: LW_MAVEN_REPO_URL
    value: {{ .Values.maven.mirrorUrl | quote }}
  {{- end }}
  # Overrides the GITHUB_TOKEN envFrom brings in: each run names the Secret its
  # token comes from, so every application can have one scoped to its own
  # repository (ADR-0011). secretKeyRef.name is one of the fields Tekton
  # substitutes parameters into; envFrom's name is not documented as one.
  - name: GITHUB_TOKEN
    valueFrom:
      secretKeyRef:
        name: $(params.github-secret)
        key: GITHUB_TOKEN
  - name: WORKSPACE
    value: $(workspaces.source.path)
  # The image prepares /home/claude-agent/.m2 group-writable for an arbitrary
  # UID, and the cache workspace is mounted there (see the workspace
  # declaration). Under the restricted-v2 SCC the UID has no passwd entry, so
  # HOME has to be stated or Maven writes its repository somewhere else and
  # the cache is never hit.
  - name: HOME
    value: /home/claude-agent
  - name: MAX_TURNS
    value: {{ .Values.agent.maxTurns | quote }}
  # The budget for models not named claude-* (run-agent.sh — Turn budget).
  - name: MAX_TURNS_REASONING
    value: {{ .Values.agent.maxTurnsReasoning | quote }}
  # The cache is shared by concurrent runs, and Maven Resolver's default lock
  # (rwlock-local) only coordinates threads inside one JVM: two pods writing
  # the same cold entry would race on a partial download. file-lock takes
  # POSIX advisory locks on the volume itself, and file-gav is the only name
  # mapper it works with (ADR-0011).
  - name: MAVEN_OPTS
    value: {{ .Values.cache.mavenOpts | quote }}
{{- end -}}

{{/*
The dependency cache, as a plain volume rather than a Tekton workspace.

Not a stylistic choice. With the affinity assistant in `coschedule: workspaces`
mode — this cluster's setting and the Tekton default — a TaskRun may bind only
one PVC-backed *workspace*, and these tasks need the run's workspace as well
as the cache. Tekton's documented fix is `coschedule: pipelineruns`, but that
is a cluster-wide setting owned by the operator and shared with every other
pipeline here, so it is not ours to change for one chart's convenience.

The restriction exists because an RWO claim can only attach to one node. This
claim is RWX, so there is no node affinity to preserve and nothing the
assistant would have protected.

What it costs: the cache is bound by claim name rather than per run, so a run
against a scratch cache sets the parameter instead of rebinding a workspace.
*/}}
{{- define "remediation.cacheVolume" -}}
- name: maven-cache
  persistentVolumeClaim:
    claimName: $(params.cache-claim)
{{- if .Values.maven.mirrorUrl }}
- name: maven-settings
  configMap:
    name: lightwell-maven-settings
{{- end }}
{{- end -}}

{{/* The cache and, when Maven resolves through Nexus, its global settings:
every step that runs Maven mounts both. */}}
{{- define "remediation.cacheMount" -}}
volumeMounts:
  - name: maven-cache
    mountPath: /home/claude-agent/.m2
  {{- if .Values.maven.mirrorUrl }}
  - name: maven-settings
    mountPath: /etc/lightwell/maven
    readOnly: true
  {{- end }}
{{- end -}}

{{- define "remediation.githubSecretParam" -}}
- name: github-secret
  type: string
  description: >-
    The Secret the GITHUB_TOKEN comes from: the application's own
    (lightwell-github-<app>) or the deployment's default (ADR-0011).
  default: {{ .Values.secrets.github | quote }}
{{- end -}}

{{- define "remediation.cacheParam" -}}
- name: cache-claim
  type: string
  description: >-
    The dependency cache claim. Outlives every run; see Two Lifetimes, Two
    Volumes in the orchestration spec.
  default: {{ .Values.cache.claimName | quote }}
{{- end -}}

{{/*
The vulnerability record a phase hands the runtime, as $osv.

A URL is fetched by the first phase that needs one, into the run's workspace
(run-agent.sh, "Task input"). Every later phase reads that copy, so a run makes
one request to Lightwell rather than one per phase, and every phase works from
the same document even if the source changes mid-run. The workspace is per run,
so the first phase never finds a stale copy there.
*/}}
{{- define "remediation.record" -}}
osv="$(params.osv)"
case "$osv" in
  http://*|https://*)
    [ -r "$WORKSPACE/input/osv.json" ] && osv="$WORKSPACE/input/osv.json" ;;
esac
{{- end -}}

{{/*
The agent runtime image. No default: bootstrap-infra passes it from
agents.runtimeImage.version, the single place the version is set.
*/}}
{{- define "remediation.agentImage" -}}
{{- required "image.agent is set by the agents-remediation-pipeline Application in bootstrap-infra (agents.runtimeImage.version)" .Values.image.agent -}}
{{- end -}}

{{- define "remediation.agentResources" -}}
computeResources:
{{ toYaml .Values.resources.agent | indent 2 }}
{{- end -}}

{{- define "remediation.cliResources" -}}
computeResources:
{{ toYaml .Values.resources.cli | indent 2 }}
{{- end -}}

{{/*
Shared shell prologue for every phase step.

`state_of` reads the terminal state out of a phase document. It is the single
place that knows the field name, and it is deliberately tolerant: a missing or
malformed document yields an empty string, which the caller turns into a
terminal state of "none" rather than into a crash that hides what happened.
*/}}
{{- define "remediation.prologue" -}}
set -uo pipefail

OUT="$(workspaces.source.path)/out"
mkdir -p "$OUT"

state_of() {
  node -e '
    try {
      const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      process.stdout.write(String(d.terminal_state || ""));
    } catch { process.stdout.write(""); }
  ' "$1" 2>/dev/null
}

# when expressions compare the result verbatim, so a trailing newline here
# would make every comparison fail.
emit() { printf '%s' "${1:-none}"; }
{{- end -}}

{{/*
The dual-agent handoff (ADR-0014), as a plain volume for the same reason as
the cache: these tasks already bind the run's workspace, and the affinity
assistant allows one PVC-backed workspace per TaskRun. RWX because a parent
and its two candidates run on whichever nodes they land on. Mounted at
/handoff; each dual-agent run owns /handoff/<parent-run>/.
*/}}
{{- define "remediation.handoffVolume" -}}
- name: handoff
  persistentVolumeClaim:
    claimName: $(params.handoff-claim)
{{- end -}}

{{- define "remediation.handoffMount" -}}
- name: handoff
  mountPath: /handoff
{{- end -}}

{{- define "remediation.handoffParam" -}}
- name: handoff-claim
  type: string
  description: >-
    Where a dual-agent run's candidates are handed off: /handoff/<parent-run>/
    holds the base (checkout and baseline) and one directory per candidate.
  default: {{ .Values.candidates.claimName | quote }}
{{- end -}}

{{/*
TRACE_CANDIDATE for the agent steps of a candidate, so its sessions are named
<run>-<role>-<candidate> in the parent's trace grouping (ADR-0010). Appended to
the env list agentEnv opens, so it must follow that include directly. Empty —
the default, and what remediate passes — leaves the session name unchanged.
*/}}
{{- define "remediation.candidateEnv" -}}
- name: TRACE_CANDIDATE
  value: $(params.candidate)
{{- end -}}

{{- define "remediation.candidateParam" -}}
- name: candidate
  type: string
  description: >-
    The candidate this phase works for in a dual-agent run (a, b). Empty in a
    single-sequence run, which is what remediate passes.
  default: ""
{{- end -}}

{{/*
The Renovate pipeline's scripts (configmap-renovate-scripts.yaml), mounted
read-only at /opt/renovate in every remediate-renovate task that needs them.
*/}}
{{- define "remediation.renovateScriptsVolume" -}}
- name: renovate-scripts
  configMap:
    name: lightwell-renovate-scripts
{{- end -}}

{{- define "remediation.renovateScriptsMount" -}}
- name: renovate-scripts
  mountPath: /opt/renovate
  readOnly: true
{{- end -}}

{{/*
The GitHub App key (renovateTrigger.githubApp.secret, keys app-id and
private-key), mounted only in the remediate-renovate steps that talk to GitHub:
intake, deliver and outcome. Never in a step that runs an agent session.
Optional, so a deployment without it falls back to the GITHUB_TOKEN of the
Secret the run names (renovate-trigger.spec.md — The Run Brings Its Own
Credential; ADR-0021).
*/}}
{{- define "remediation.githubAppVolume" -}}
{{- if .Values.renovateTrigger.githubApp.secret }}
- name: github-app
  secret:
    secretName: {{ .Values.renovateTrigger.githubApp.secret }}
    optional: true
    defaultMode: 0400
{{- end }}
{{- end -}}

{{- define "remediation.githubAppMount" -}}
{{- if .Values.renovateTrigger.githubApp.secret }}
- name: github-app
  mountPath: /etc/lightwell/github-app
  readOnly: true
{{- end }}
{{- end -}}

{{/*
Shell: replace GITHUB_TOKEN with an installation token for the repository in
$1, minted now from the App key, when the key is mounted. Returns non-zero, with
the reason on stderr, when the key is there and no token could be had. The
token is never printed.
*/}}
{{- define "remediation.githubAppToken" -}}
app_token() {
  local key=/etc/lightwell/github-app/private-key
  [ -r "$key" ] || { echo "github-token: no GitHub App key mounted, using the GITHUB_TOKEN of $(params.github-secret)" >&2; return 0; }
  local token
  token="$(GH_APP_ID="$(cat /etc/lightwell/github-app/app-id)" GH_APP_PRIVATE_KEY_FILE="$key" \
             node /opt/renovate/github-token.js "$1")" || return 1
  GITHUB_TOKEN="$token"
  export GITHUB_TOKEN
}
{{- end -}}
