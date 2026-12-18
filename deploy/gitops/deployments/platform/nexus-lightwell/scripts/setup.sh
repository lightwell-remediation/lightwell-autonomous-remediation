#!/bin/bash
# Runs after the Red Hat CoP chart's nexus-setup job. Declares only the
# Lightwell Maven proxies and puts them first in maven-public.
# Credentials come from the Secret. Repository URLs come from the ConfigMap.
# Nothing secret is printed.
set -euo pipefail

NS=$(cat /var/run/secrets/kubernetes.io/serviceaccount/namespace)
NEXUS_URL="http://${NEXUS_SERVICE}.${NS}.svc:${NEXUS_PORT}"
AUTH="${NEXUS_ADMIN_USER}:${NEXUS_ADMIN_PASSWORD}"

json_escape() {
  local s=$1
  s=${s//\\/\\\\}
  s=${s//\"/\\\"}
  s=${s//$'\n'/\\n}
  printf '%s' "$s"
}

http_code() {
  curl -s -o /tmp/nexus-body -w '%{http_code}' --max-time 60 --connect-timeout 5 "$@" || true
}

wait_for_setup() {
  echo "waiting for job/${SETUP_JOB} to complete..."
  oc -n "$NS" wait --for=condition=complete "job/${SETUP_JOB}" --timeout=1200s
}

wait_for_api() {
  local i=0 code
  echo "waiting for nexus api..."
  while true; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 --connect-timeout 5 \
      "${NEXUS_URL}/service/rest/v1/status" || true)
    if [[ "$code" == "200" ]]; then
      echo "nexus api is ready"
      return
    fi
    echo "waiting for 200 from ${NEXUS_URL}/service/rest/v1/status (HTTP ${code})"
    i=$((i + 1))
    if [[ "$i" -gt 60 ]]; then
      echo "nexus api did not become ready"
      exit 1
    fi
    sleep 10
  done
}

declare_proxy() {
  local name=$1 remote=$2
  local user pass url body method path code
  user=$(json_escape "$LW_USERNAME")
  pass=$(json_escape "$LW_PASSWORD")
  url=$(json_escape "$remote")
  body=$(printf '%s' \
    "{\"name\":\"${name}\",\"online\":true," \
    "\"storage\":{\"blobStoreName\":\"default\",\"strictContentTypeValidation\":true}," \
    "\"proxy\":{\"remoteUrl\":\"${url}\",\"contentMaxAge\":1440,\"metadataMaxAge\":1440}," \
    "\"negativeCache\":{\"enabled\":true,\"timeToLive\":1440}," \
    "\"httpClient\":{\"blocked\":false,\"autoBlock\":true," \
    "\"connection\":{\"retries\":0,\"timeout\":60,\"enableCircularRedirects\":false,\"enableCookies\":false,\"useTrustStore\":false}," \
    "\"authentication\":{\"type\":\"username\",\"username\":\"${user}\",\"password\":\"${pass}\"}}," \
    "\"maven\":{\"versionPolicy\":\"MIXED\",\"layoutPolicy\":\"STRICT\"}}")
  code=$(http_code -u "$AUTH" "${NEXUS_URL}/service/rest/v1/repositories/maven/proxy/${name}")
  if [[ "$code" == "200" ]]; then
    method=PUT
    path="/service/rest/v1/repositories/maven/proxy/${name}"
  else
    method=POST
    path="/service/rest/v1/repositories/maven/proxy"
  fi
  code=$(http_code -u "$AUTH" -H 'accept: application/json' -H 'Content-Type: application/json' \
    -X "$method" "${NEXUS_URL}${path}" -d "$body")
  case "$code" in
    200|201|204) echo "declared ${name}" ;;
    *) echo "declaring ${name} returned HTTP ${code}"; exit 1 ;;
  esac
}

declare_lightwell() {
  local user=${LW_USERNAME:-} password=${LW_PASSWORD:-}
  if [[ -z "$user" || -z "$password" ]]; then
    echo "Lightwell credentials are unset, leaving ${NEXUS_GROUP} unchanged"
    return
  fi
  IFS=',' read -r -a names <<< "$LIGHTWELL_PROXY_NAMES"
  IFS=',' read -r -a vars <<< "$LIGHTWELL_PROXY_URL_VARS"
  local i remote members=()
  for i in "${!names[@]}"; do
    remote=${!vars[$i]:-}
    if [[ -z "$remote" ]]; then
      echo "Lightwell repository URL ${vars[$i]} is unset, leaving ${NEXUS_GROUP} unchanged"
      return
    fi
  done
  for i in "${!names[@]}"; do
    declare_proxy "${names[$i]}" "${!vars[$i]}"
    members+=("${names[$i]}")
  done
  if [[ -n "${GROUP_MEMBERS_AFTER:-}" ]]; then
    IFS=',' read -r -a after <<< "$GROUP_MEMBERS_AFTER"
    members+=("${after[@]}")
  fi
  local joined="" name json code
  for name in "${members[@]}"; do
    joined+="\"${name}\","
  done
  json="{\"name\":\"${NEXUS_GROUP}\",\"format\":\"maven2\",\"online\":true,\"storage\":{\"blobStoreName\":\"default\",\"strictContentTypeValidation\":true},\"group\":{\"memberNames\":[${joined%,}]},\"type\":\"group\"}"
  code=$(http_code -u "$AUTH" -H 'accept: application/json' -H 'Content-Type: application/json' \
    -X PUT "${NEXUS_URL}/service/rest/v1/repositories/maven/group/${NEXUS_GROUP}" -d "$json")
  case "$code" in
    200|204) echo "${NEXUS_GROUP} members: ${members[*]}" ;;
    *) echo "updating ${NEXUS_GROUP} returned HTTP ${code}"; exit 1 ;;
  esac
}

wait_for_setup
wait_for_api
declare_lightwell
echo "done"
