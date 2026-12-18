#!/usr/bin/env bash
# mint-maas-key.sh - mint the API key the pipeline sends to the in-cluster MaaS
# (platform.maas, ADR-0018) and put it in secrets/secrets.env.
#
# maas-api mints a key for the user whose token calls it, and that user has to
# belong to the group the subscription is for. The token is the one of whoever
# runs this, the same login make deploy already uses, so nothing is pasted.
# The key is never printed.
#
# Skips (exit 0) when platform.maas is not installed, and when the key already
# in secrets.env still works against the in-cluster MaaS (--force mints anyway).
#
# Usage:
#   deploy/scripts/mint-maas-key.sh [--force] [--ttl 2160h]
#   Environment: MAAS_KEY_TTL (default 2160h, 90 days), TIMEOUT (default 900 s)
#
# Exit status:
#   0  key in place, or nothing to do
#   1  cluster, group or API problem
#   2  configuration problem

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
# shellcheck source=lib.sh
source "$SCRIPT_DIR/lib.sh"

SECRETS_FILE="${SECRETS_FILE:-$REPO_ROOT/secrets/secrets.env}"
ARGO_NS="${ARGO_NS:-openshift-gitops}"
MAAS_NS="${MAAS_NS:-models-as-a-service}"
SUBSCRIPTION="${MAAS_SUBSCRIPTION:-lightwell-agents}"
TTL="${MAAS_KEY_TTL:-2160h}"
TIMEOUT="${TIMEOUT:-900}"
FORCE=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --force)   FORCE=true; shift ;;
    --ttl)     TTL="${2:?--ttl needs a value}"; shift 2 ;;
    -h|--help) sed -n '2,20p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *)         log_error "unknown argument: $1"; exit 2 ;;
  esac
done

require_cluster
command -v jq >/dev/null 2>&1 || die "jq is not installed"
command -v curl >/dev/null 2>&1 || die "curl is not installed"

if ! oc get application platform-maas-models -n "$ARGO_NS" >/dev/null 2>&1; then
  log_skip "platform.maas is not installed (no platform-maas-models Application), nothing to mint"
  exit 0
fi
[[ -r "$SECRETS_FILE" ]] || { log_error "no $SECRETS_FILE"; exit 2; }

DOMAIN="$(oc get ingresses.config cluster -o jsonpath='{.spec.domain}')"
URL="https://maas.${DOMAIN}"

current() { grep -E "^$1=" "$SECRETS_FILE" | head -1 | cut -d= -f2- || true; }

# A key that still answers is kept, so make deploy-all stays re-runnable.
if [[ "$FORCE" != true && "$(current MAAS_BASE_URL)" == "$URL" ]]; then
  key="$(current MAAS_API_KEY)"
  if [[ -n "$key" && "$key" != "CHANGE_ME" && "$key" != pending-* ]]; then
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 \
      -H "Authorization: Bearer $key" "$URL/v1/models" || true)"
    if [[ "$code" == "200" ]]; then
      log_ok "the key in secrets.env still works against $URL, kept (--force mints a new one)"
      exit 0
    fi
  fi
fi

log_step "Waiting for the subscription $SUBSCRIPTION to be Active (up to ${TIMEOUT}s)"
deadline=$(( SECONDS + TIMEOUT ))
until [[ "$(oc get maassubscription "$SUBSCRIPTION" -n "$MAAS_NS" \
      -o jsonpath='{.status.phase}' 2>/dev/null)" == "Active" \
   && "$(oc get maasauthpolicy "$SUBSCRIPTION" -n "$MAAS_NS" \
      -o jsonpath='{.status.phase}' 2>/dev/null)" == "Active" ]]; do
  (( SECONDS < deadline )) || die "the MaaS subscription or its policy is not Active, see: oc get application platform-maas-models platform-openshift-ai -n $ARGO_NS"
  sleep 10
done
log_ok "subscription and policy Active"

# The caller has to be a member of the subscription's group, or the key is
# refused with an error that does not say why.
group="$(oc get application platform-maas-models -n "$ARGO_NS" \
  -o jsonpath='{.spec.source.helm.valuesObject.group.name}' 2>/dev/null || true)"
group="${group:-lightwell-agents}"
me="$(oc whoami)"
if ! oc get group "$group" -o jsonpath='{.users[*]}' 2>/dev/null | tr ' ' '\n' | grep -qx "$me"; then
  log_skip "$me is not listed in the group $group; if the key is refused, add the user to platform.maas.models.group.users"
fi

token="$(oc whoami -t 2>/dev/null)" || die "no token for this login (a certificate login has none): log in with oc login"

log_step "Minting a key valid for $TTL on $URL"
umask 077
resp="$(mktemp)"
trap 'rm -f "$resp"' EXIT
ok=false
for attempt in 1 2 3 4 5 6 7 8; do
  curl -sS --max-time 60 -X POST "$URL/maas-api/v1/api-keys" \
    -H "Authorization: Bearer $token" -H "Content-Type: application/json" \
    -d "$(jq -n --arg n "lightwell-agents-$(date +%Y%m%d)" --arg t "$TTL" --arg s "$SUBSCRIPTION" \
         '{name:$n, description:"pipeline key, minted by deploy/scripts/mint-maas-key.sh", expiresIn:$t, subscription:$s}')" \
    > "$resp" || true
  if [[ "$(jq -r '.key // empty' "$resp" 2>/dev/null | wc -c)" -gt 20 ]]; then ok=true; break; fi
  # The route and the policy can lag the Active phase by a few seconds.
  log_skip "attempt $attempt: $(jq -c 'del(.key)' "$resp" 2>/dev/null | head -c 200 || echo 'no JSON')"
  sleep 15
done
unset token
[[ "$ok" == true ]] || die "could not mint a key (is $me in the group $group, and is $TTL within the MaaS limit?)"

log_info "key: $(jq -r '.keyPrefix' "$resp")..., expires $(jq -r '.expiresAt' "$resp")"

# secrets.env keeps the key and the URL the pipeline sends. Values go through
# the environment, never the command line.
MAAS_NEW_KEY="$(jq -r .key "$resp")" MAAS_NEW_URL="$URL" python3 - "$SECRETS_FILE" <<'PY'
import os, re, sys
p = sys.argv[1]
s = open(p).read()
for var, val in (("MAAS_BASE_URL", os.environ["MAAS_NEW_URL"]), ("MAAS_API_KEY", os.environ["MAAS_NEW_KEY"])):
    if re.search(rf"^{var}=", s, re.M):
        s = re.sub(rf"^{var}=.*$", lambda _m, v=val: f"{var}={v}", s, flags=re.M)
    else:
        s = s.rstrip("\n") + f"\n{var}={val}\n"
open(p, "w").write(s)
PY
chmod 600 "$SECRETS_FILE"
log_ok "MAAS_BASE_URL and MAAS_API_KEY updated in $SECRETS_FILE"
