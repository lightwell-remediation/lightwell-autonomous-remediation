#!/usr/bin/env bash
# test-glm-maas.sh — does a non-Claude model (GLM through TMM) work behind the
# in-cluster MaaS the way the runtime drives it?
#
# Two layers, in order:
#   1. The wire. Three /v1/messages requests with curl: a plain one, one with
#      `thinking`, one with `cache_control` on a system block. The plain one
#      must answer 200. The other two show whether the translation in front of
#      the model still refuses those fields (it did on 2026-12-23, which is why
#      run-agent.sh drops them for any model not named claude-*); a refusal is
#      reported, not failed.
#   2. The harness. Claude Code, in a container, with the switches run-agent.sh
#      sets for a non-Claude model (CLAUDE_CODE_DISABLE_THINKING=1,
#      DISABLE_PROMPT_CACHING=1): one plain turn and one turn that calls the
#      Bash tool. Both must complete.
#
# Claude Code runs in a container, never from the host: a host binary inherits
# the workstation's provider settings (Vertex, Bedrock, an API key) and can send
# the request somewhere else. The container sees only the variables passed
# here, through an env file that is mode 600 and removed on exit.
#
# The URL and key come from Secret lightwell-maas (MAAS_BASE_URL, MAAS_API_KEY)
# in the agents namespace, or from MAAS_BASE_URL / MAAS_API_KEY when both are
# set. Nothing is printed but status lines; no credential reaches the output.
#
# Usage:
#   scripts/test-glm-maas.sh [--model <id>] [--image <ref>] [--no-switches]
#     --model        default glm-53-flash-messages (the Messages-protocol entry)
#     --image        default localhost/upstream-claude-code:<claudeCodeVersion>,
#                    the base image agent-runtime/build-image.sh --base-only builds
#     --no-switches  run layer 2 without the two switches, to see the refusal
#   NAMESPACE overrides lightwell-agents.
#
# Exit status:
#   0  the plain request and both harness turns completed
#   1  one of them did not
#   2  configuration error (no cluster, no Secret, no podman, no image)

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly REPO_ROOT="$SCRIPT_DIR/.."
readonly NAMESPACE="${NAMESPACE:-lightwell-agents}"

die()  { printf 'test-glm-maas: %s\n' "$*" >&2; exit 2; }
log()  { printf 'test-glm-maas: %s\n' "$*" >&2; }
ok()   { printf '  ok    %s\n' "$*"; }
warn() { printf '  warn  %s\n' "$*"; }
bad()  { printf '  FAIL  %s\n' "$*"; failed=1; }

model="glm-53-flash-messages"
image=""
switches=1
while (($#)); do
  case "$1" in
    --model)       model="${2:?--model needs an id}"; shift 2 ;;
    --image)       image="${2:?--image needs a reference}"; shift 2 ;;
    --no-switches) switches=0; shift ;;
    -h|--help)     sed -n '2,/^set -uo/p' "$0" | sed 's/^# \{0,1\}//;/^set -uo/d'; exit 0 ;;
    *)             die "unknown argument: $1" ;;
  esac
done

command -v curl >/dev/null || die "curl is not installed"
command -v jq >/dev/null || die "jq is not installed"
command -v podman >/dev/null || die "podman is not installed"

if [[ -z "$image" ]]; then
  version="$(sed -n 's/^ *claudeCodeVersion: *"\{0,1\}\([^"]*\)"\{0,1\}.*/\1/p' \
    "$REPO_ROOT/deploy/gitops/bootstrap-infra/values.yaml" | head -1)"
  [[ -n "$version" ]] || die "cannot read claudeCodeVersion from bootstrap-infra values"
  image="localhost/upstream-claude-code:$version"
fi
podman image exists "$image" \
  || die "image $image not found; build it with agent-runtime/build-image.sh --base-only, or pass --image"

if [[ -z "${MAAS_BASE_URL:-}" || -z "${MAAS_API_KEY:-}" ]]; then
  command -v oc >/dev/null || die "oc is not installed and MAAS_BASE_URL / MAAS_API_KEY are not set"
  oc whoami >/dev/null 2>&1 || die "not logged in to a cluster"
  secret_value() {
    oc get secret lightwell-maas -n "$NAMESPACE" -o jsonpath="{.data.$1}" 2>/dev/null | base64 -d
  }
  MAAS_BASE_URL="$(secret_value MAAS_BASE_URL)"
  MAAS_API_KEY="$(secret_value MAAS_API_KEY)"
  [[ -n "$MAAS_BASE_URL" && -n "$MAAS_API_KEY" ]] \
    || die "Secret lightwell-maas in $NAMESPACE has no MAAS_BASE_URL / MAAS_API_KEY"
fi
readonly base="${MAAS_BASE_URL%/}"

failed=0
log "model $model at $base"

# ---- 1. the wire ---------------------------------------------------------
# post <body> -> "<http code> <error message or empty>"
post() {
  local out code
  out="$(curl -sk -m 120 -w '\n%{http_code}' -X POST "$base/v1/messages" \
    -H "Authorization: Bearer $MAAS_API_KEY" \
    -H "content-type: application/json" \
    -H "anthropic-version: 2023-06-01" \
    -d "$1")"
  code="${out##*$'\n'}"
  printf '%s %s' "$code" "$(printf '%s' "${out%$'\n'*}" | jq -r '.error.message // empty' 2>/dev/null)"
}

msg='"messages":[{"role":"user","content":"Reply with the single word ok"}]'
printf '\nwire (curl /v1/messages)\n'
read -r code err <<<"$(post "{\"model\":\"$model\",\"max_tokens\":64,$msg}")"
[[ "$code" == 200 ]] && ok "plain request: 200" || bad "plain request: $code $err"

read -r code err <<<"$(post "{\"model\":\"$model\",\"max_tokens\":2048,\"thinking\":{\"type\":\"enabled\",\"budget_tokens\":1024},$msg}")"
[[ "$code" == 200 ]] && ok "thinking accepted: 200" \
  || warn "thinking refused: $code $err (run-agent.sh drops it for non-Claude models)"

read -r code err <<<"$(post "{\"model\":\"$model\",\"max_tokens\":64,\"system\":[{\"type\":\"text\",\"text\":\"Be brief.\",\"cache_control\":{\"type\":\"ephemeral\"}}],$msg}")"
[[ "$code" == 200 ]] && ok "cache_control accepted: 200" \
  || warn "cache_control refused: $code $err (run-agent.sh disables prompt caching for non-Claude models)"

# ---- 2. the harness --------------------------------------------------------
envfile="$(mktemp)"
chmod 600 "$envfile"
trap 'rm -f "$envfile"' EXIT
{
  printf 'ANTHROPIC_BASE_URL=%s\n' "$base"
  printf 'ANTHROPIC_AUTH_TOKEN=%s\n' "$MAAS_API_KEY"
  for slot in ANTHROPIC_MODEL ANTHROPIC_DEFAULT_SONNET_MODEL ANTHROPIC_DEFAULT_OPUS_MODEL ANTHROPIC_DEFAULT_HAIKU_MODEL; do
    printf '%s=%s\n' "$slot" "$model"
  done
  # TMM does not close the stream after message_stop; bound the wait as the
  # in-cluster MaaS guide describes (Claude Code 2.1.210 or later).
  printf 'CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS=10000\n'
  if ((switches)) && [[ "$model" != claude-* ]]; then
    printf 'CLAUDE_CODE_DISABLE_THINKING=1\nDISABLE_PROMPT_CACHING=1\n'
  fi
} >"$envfile"

# turn <label> <expected substring> <claude args...>
turn() {
  local label="$1" want="$2" out
  shift 2
  out="$(timeout 600 podman run --rm --env-file "$envfile" --entrypoint claude "$image" \
    "$@" --output-format json 2>/dev/null)"
  local is_error result
  is_error="$(jq -r '.is_error' <<<"$out" 2>/dev/null)"
  result="$(jq -r '.result // empty' <<<"$out" 2>/dev/null | head -c 160)"
  if [[ "$is_error" == false && "$result" == *"$want"* ]]; then
    ok "$label: $(jq -r '.num_turns' <<<"$out") turn(s), answered \"$result\""
  else
    bad "$label: ${result:-no answer}"
  fi
}

printf '\nharness (Claude Code in %s, switches %s)\n' "$image" "$( ((switches)) && echo on || echo off)"
turn "plain turn" "ok" -p "Reply with the single word ok"
turn "tool turn" "tool-check-42" -p "Use the Bash tool to run: echo tool-check-42 . Then reply with exactly what it printed." \
  --allowedTools Bash

printf '\n'
if ((failed)); then
  log "$model does not work behind $base the way the runtime drives it"
  exit 1
fi
log "$model works behind $base the way the runtime drives it"
