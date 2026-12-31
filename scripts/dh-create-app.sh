#!/usr/bin/env bash
# dh-create-app.sh — create an application in Red Hat Developer Hub from its
# software template through the Scaffolder API, with the same values the form
# asks for, so no one has to fill it in by hand.
#
# It is what a person does in Create → Apache CXF Hello World: the template
# publishes the repository, sets the TPA variables and the
# TPA_OIDC_CLIENT_SECRET Actions secret, and registers the component. The
# application's GitHub Action then builds it and uploads its inventory to TPA.
#
# How it signs in: the instance accepts the legacy external-access token that
# the chart configures (backend.auth.externalAccess, type legacy, secret
# BACKEND_SECRET from Secret rhdh-secrets). The script signs a short-lived
# HS256 JWT with that secret (sub backstage-server, 10 minutes), as the
# Backstage auth architecture documents. The secret and the OIDC client secret
# are read from the cluster, never printed, and never put on a command line.
#
# Usage:
#   scripts/dh-create-app.sh <name> [--org <github-org>] [--template <name>]
#                            [--dry-run] [--check] [--no-wait] [--no-trigger]
#     <name>        repository name; replaces every lw-apache-cxf-sample
#                   reference in the generated source
#     --org         default lightwell-remediation
#     --template    template metadata.name in the catalog, default
#                   apache-cxf-hello-world
#     --dry-run     print the request without the secret and stop
#     --check       sign in and look the template up, create nothing
#     --no-wait     return as soon as the task is created
#     --no-trigger  do not connect the repository to the Renovate remediation
#                   trigger, even when it is deployed (the template's
#                   github:webhook step needs Webhooks write on the
#                   Developer Hub GitHub token)
#
# Needs: oc logged in to the cluster, curl, jq, node. The repository is
# published PUBLIC by the template (repoVisibility: public).
#
# Exit status: 0 task completed, 1 task failed or API error, 2 usage

set -uo pipefail

die() { printf 'dh-create-app: %s\n' "$*" >&2; exit 2; }
log() { printf 'dh-create-app: %s\n' "$*" >&2; }
fail() { printf 'dh-create-app: %s\n' "$*" >&2; exit 1; }

name=""
org="lightwell-remediation"
template="apache-cxf-hello-world"
dry=0
check=0
wait=1
trigger=1
while (($#)); do
  case "$1" in
    --org)      org="${2:?--org needs a value}"; shift 2 ;;
    --template) template="${2:?--template needs a value}"; shift 2 ;;
    --dry-run)  dry=1; shift ;;
    --check)    check=1; shift ;;
    --no-wait)  wait=0; shift ;;
    --no-trigger) trigger=0; shift ;;
    -h|--help)  sed -n '2,/^set -uo/p' "$0" | sed 's/^# \{0,1\}//;/^set -uo/d'; exit 0 ;;
    -*)         die "unknown argument: $1" ;;
    *)          [[ -z "$name" ]] || die "one name only"; name="$1"; shift ;;
  esac
done
[[ -n "$name" ]] || die "usage: dh-create-app.sh <name> [--org O] [--template T] [--dry-run] [--check] [--no-wait] [--no-trigger]"
[[ "$name" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] || die "name must be lowercase letters, digits and dashes"

for t in oc curl jq node; do command -v "$t" >/dev/null || die "$t is not installed"; done

RHDH_NS="${RHDH_NS:-rhdh-idp}"
AGENTS_NS="${AGENTS_NS:-lightwell-agents}"
TPA_NS="${TPA_NS:-trusted-profile-analyzer}"

# ---- cluster values: the fields of the form -------------------------------
route() { oc get route "$1" -n "$2" -o jsonpath='{.spec.host}' 2>/dev/null; }

dh_host="$(oc get route -n "$RHDH_NS" -o jsonpath='{.items[0].spec.host}' 2>/dev/null)"
rhda_host="$(route rhda-backend "$TPA_NS")"
nexus_host="$(route nexus nexus)"
tpa_host="$(oc get route -n "$TPA_NS" -o jsonpath='{.items[?(@.spec.to.name=="server")].spec.host}' 2>/dev/null)"
domain="$(oc get ingresses.config cluster -o jsonpath='{.spec.domain}' 2>/dev/null)"
kc_host="$(oc get route keycloak -n keycloak -o jsonpath='{.spec.host}' 2>/dev/null)"
[[ -n "$kc_host" ]] || kc_host="sso.${domain}"

for v in dh_host rhda_host nexus_host tpa_host domain; do
  [[ -n "${!v}" ]] || fail "could not read $v from the cluster (is oc logged in, and is the platform up?)"
done

base="https://${dh_host}"
# The templates take the Nexus base URL and add the repository paths
# themselves (pattern ^https?://[^/\s]+$ in rhdh-catalog since 2026-12-30).
values="$(jq -n \
  --arg name "$name" --arg org "$org" \
  --arg rhda "https://${rhda_host}" \
  --arg nexus "https://${nexus_host}" \
  --arg tpa "https://${tpa_host}" --arg sso "https://${kc_host}" \
  '{name:$name, organization:$org,
    dependencyAnalyticsBackendUrl:$rhda,
    artifactRepositoryManager:"nexus",
    artifactRepositoryUrl:$nexus,
    tpaRoute:$tpa, ssoRoute:$sso,
    tpaRealm:"trustify", tpaClientId:"cli"}')"

if ((dry)); then
  log "dry run: POST $base/api/scaffolder/v2/tasks"
  jq -n --arg ref "template:default/$template" --argjson v "$values" \
    '{templateRef:$ref, values:($v + {tpaClientSecret:"****"}), secrets:{tpaClientSecret:"<from Secret oidc-cli>"}}'
  exit 0
fi

# ---- the two secrets, straight into variables, never printed --------------
backend_secret="$(oc get secret rhdh-secrets -n "$RHDH_NS" -o jsonpath='{.data.BACKEND_SECRET}' 2>/dev/null | base64 -d)"
[[ -n "$backend_secret" ]] || fail "Secret rhdh-secrets/BACKEND_SECRET not readable in $RHDH_NS"
client_secret="$(oc get secret oidc-cli -n "$TPA_NS" -o jsonpath='{.data.client-secret}' 2>/dev/null | base64 -d)"
[[ -n "$client_secret" ]] || fail "Secret oidc-cli/client-secret not readable in $TPA_NS"

# HS256 JWT, {sub: backstage-server, exp: now+600}. Backstage reads the
# configured secret as base64url and signs with the decoded bytes (legacy
# external access handler, backend-defaults), so the key is decoded here too.
# It travels in the environment of node, not in argv, so ps does not show it.
token="$(BACKSTAGE_KEY="$backend_secret" node -e '
  const c = require("crypto");
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const body = b({alg: "HS256"}) + "." + b({sub: "backstage-server", exp: Math.floor(Date.now() / 1000) + 600});
  const sig = c.createHmac("sha256", Buffer.from(process.env.BACKSTAGE_KEY, "base64url")).update(body).digest("base64url");
  process.stdout.write(body + "." + sig);
')"
unset backend_secret

# The bearer header goes in a 0600 file removed on exit: curl -H @file keeps
# the token out of argv, where ps would show it.
hdr="$(mktemp)"
chmod 600 "$hdr"
trap 'rm -f "$hdr"' EXIT
printf 'Authorization: Bearer %s\n' "$token" >"$hdr"
unset token
api() { # api METHOD PATH [any 3rd arg = send stdin as the body]
  local method="$1" path="$2"
  curl -sS -m 60 -X "$method" -w '\n%{http_code}' \
    -H "@$hdr" -H 'Content-Type: application/json' \
    ${3:+--data @-} "$base$path"
}
split() { body="${1%$'\n'*}"; code="${1##*$'\n'}"; }

# ---- the template must be in the catalog ----------------------------------
out="$(api GET "/api/catalog/entities/by-name/template/default/$template")"; split "$out"
case "$code" in
  200) ;;
  401|403) fail "the instance refused the service token (HTTP $code): is backend.auth.externalAccess still configured?" ;;
  404) fail "template:default/$template is not in the catalog yet (the catalog location may still be loading)" ;;
  *)   fail "catalog answered HTTP $code" ;;
esac
log "template:default/$template found on $dh_host"
((check)) && { log "check passed: token accepted, nothing created"; exit 0; }

# ---- create the task ------------------------------------------------------
# The schema marks tpaClientSecret required in values, so the form sends a
# mask there and the real value only in secrets, as the web form does.
request="$(jq -n --arg ref "template:default/$template" --argjson v "$values" --arg s "$client_secret" \
  '{templateRef:$ref, values:($v + {tpaClientSecret:"****"}), secrets:{tpaClientSecret:$s}}')"
unset client_secret

# The remediation trigger (ADR-0021): when the Renovate trigger is deployed,
# the template registers the repository webhook. Same mask-in-values,
# value-in-secrets pattern. --no-trigger leaves it out.
if ((trigger)); then
  hook_host="$(route lightwell-renovate-trigger "$AGENTS_NS")"
  hook_secret="$(oc get secret lightwell-renovate-webhook -n "$AGENTS_NS" -o jsonpath='{.data.secretToken}' 2>/dev/null | base64 -d)"
  if [[ -n "$hook_host" && -n "$hook_secret" ]]; then
    request="$(printf '%s' "$request" | jq --arg u "https://$hook_host" --arg s "$hook_secret" \
      '.values += {remediationWebhookUrl:$u, remediationWebhookSecret:"****"} | .secrets += {remediationWebhookSecret:$s}')"
    log "the template connects the repository to the remediation trigger (https://$hook_host)"
  else
    log "no Renovate trigger in $AGENTS_NS: the repository gets no remediation webhook"
  fi
  unset hook_secret
fi
out="$(printf '%s' "$request" | api POST /api/scaffolder/v2/tasks body)"; split "$out"
unset request
[[ "$code" == 201 || "$code" == 200 ]] || fail "creating the task answered HTTP $code: $(printf '%s' "$body" | jq -r '.error.message // .' 2>/dev/null | head -c 300)"
task="$(printf '%s' "$body" | jq -r '.id')"
log "task $task created for $org/$name ($base/create/tasks/$task)"
((wait)) || { printf '%s\n' "$task"; exit 0; }

# ---- follow it ------------------------------------------------------------
for _ in $(seq 1 90); do
  sleep 5
  out="$(api GET "/api/scaffolder/v2/tasks/$task")"; split "$out"
  [[ "$code" == 200 ]] || fail "reading the task answered HTTP $code"
  status="$(printf '%s' "$body" | jq -r '.status')"
  case "$status" in
    completed)
      log "task completed"
      printf 'https://github.com/%s/%s\n' "$org" "$name"
      exit 0 ;;
    failed|cancelled)
      out="$(api GET "/api/scaffolder/v2/tasks/$task/events")"; split "$out"
      printf '%s' "$body" | jq -r '.[] | select(.type=="log" and (.body.message|test("rror|ailed"))) | .body.message' 2>/dev/null | tail -5 >&2
      fail "task $status — details at $base/create/tasks/$task" ;;
  esac
done
fail "task still $status after 7.5 minutes — $base/create/tasks/$task"
