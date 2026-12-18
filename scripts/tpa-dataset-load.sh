#!/usr/bin/env bash
# tpa-dataset-load.sh — zip the curated OSV and CVE advisories and upload them
# to the Trusted Profile Analyzer this repository installs (ADR-0013).
#
# The Lightwell importers stay off until TPA 3.2 (docs/workarounds.md). The
# advisories the demo needs are the JSON files in lightwell/datasets/osv and
# lightwell/datasets/cve. This script builds lightwell/datasets/lw-dataset.zip
# (gitignored) with those two directories at the root of the archive, then
# POSTs it to /api/v3/dataset.
#
# Run it after TPA is up, and before tpa-load and tpa-onboard:
#   make -C deploy deploy-all
#   make -C deploy tpa-dataset-load
#
# Usage:
#   tpa-dataset-load.sh [--namespace lightwell-agents] [--zip-only]
#   tpa-dataset-load.sh --file [file.zip ...]
#     --file     upload these zips and do not rebuild. With no path, asks for one.
#     --zip-only build the archive and stop.
#   LABELS overrides the query (default labels.importer=lightwell-osv).
#   TPA_NS / KC_NS override the TPA and Keycloak namespaces.
#
# The token comes from Secret lightwell-tpa. If that Secret is missing, the
# script builds the same URLs from the ingress domain, the Keycloak CR and
# oidc-cli. Prints no credentials.
#
# Exit 0 when the upload is accepted (or --zip-only wrote the archive),
# 1 if TPA refuses it, 2 if the instance is not ready or the sources are missing.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

AGENT_NS="${AGENT_NS:-lightwell-agents}"
TPA_NS="${TPA_NS:-trusted-profile-analyzer}"
KC_NS="${KC_NS:-keycloak}"
LABELS="${LABELS:-labels.importer=lightwell-osv}"
DATASET_DIR="${DATASET_DIR:-$REPO_ROOT/lightwell/datasets}"
ZIP_OUT="${ZIP_OUT:-$DATASET_DIR/lw-dataset.zip}"

die() { printf 'tpa-dataset-load: %s\n' "$*" >&2; exit 2; }
log() { printf 'tpa-dataset-load: %s\n' "$*"; }

zip_only=0
upload_given=0
files=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --namespace) AGENT_NS="${2:?--namespace needs a value}"; shift 2 ;;
    --zip-only) zip_only=1; shift ;;
    --file)
      upload_given=1
      shift
      while [[ $# -gt 0 && "$1" != --* ]]; do
        files+=("$1")
        shift
      done
      ;;
    *) die "unknown argument: $1" ;;
  esac
done

build_zip() {
  [[ -d "$DATASET_DIR/osv" && -d "$DATASET_DIR/cve" ]] \
    || die "need $DATASET_DIR/osv and $DATASET_DIR/cve"
  command -v python3 >/dev/null 2>&1 || die "needs python3 to build the zip"
  rm -f "$ZIP_OUT"
  python3 - "$DATASET_DIR" "$ZIP_OUT" <<'PY' || die "could not build the dataset zip"
import re, sys, zipfile
from pathlib import Path

root, out = Path(sys.argv[1]), Path(sys.argv[2])
patterns = {
    "osv": re.compile(r"^GHSA-[0-9a-z-]+\.json$"),
    "cve": re.compile(r"^CVE-[0-9]{4}-[0-9]+\.json$"),
}
counts = {}
with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for folder, pattern in patterns.items():
        kept = 0
        for path in sorted((root / folder).iterdir()):
            if not path.is_file():
                continue
            if not pattern.match(path.name):
                print(f"tpa-dataset-load: skipping {folder}/{path.name}", file=sys.stderr)
                continue
            zf.write(path, arcname=f"{folder}/{path.name}")
            kept += 1
        counts[folder] = kept
missing = [name for name, n in counts.items() if n == 0]
if missing:
    sys.exit("tpa-dataset-load: no advisories in " + ", ".join(missing))
print("tpa-dataset-load: packed {osv} osv and {cve} cve".format(**counts))
PY
  [[ -f "$ZIP_OUT" ]] || die "did not write $ZIP_OUT"
  log "wrote $ZIP_OUT"
}

if [[ "$upload_given" -eq 0 ]]; then
  build_zip
  files=("$ZIP_OUT")
fi

if [[ "$zip_only" -eq 1 ]]; then
  [[ "$upload_given" -eq 0 ]] || die "--zip-only builds the curated archive; do not pass --file"
  exit 0
fi

command -v oc >/dev/null 2>&1 || die "needs oc"
command -v curl >/dev/null 2>&1 || die "needs curl"

if [[ "$upload_given" -eq 1 && ${#files[@]} -eq 0 ]]; then
  read -rp "Path to dataset file: " one
  files=("$one")
fi

for f in "${files[@]}"; do
  [[ -f "$f" ]] || die "file not found: $f"
done

ready="$(oc get deployment server -n "$TPA_NS" -o jsonpath='{.status.availableReplicas}' 2>/dev/null || true)"
[[ "${ready:-0}" -ge 1 ]] \
  || die "deployment/server in $TPA_NS is not Available. Finish make deploy-all, wait until TPA is up, then re-run"

secret_key() {
  oc get secret "$1" -n "$2" -o "jsonpath={.data.$3}" 2>/dev/null | base64 -d 2>/dev/null || true
}

if TPA_URL="$(secret_key lightwell-tpa "$AGENT_NS" TPA_URL)" && [[ -n "$TPA_URL" ]]; then
  TPA_TOKEN_URL="$(secret_key lightwell-tpa "$AGENT_NS" TPA_TOKEN_URL)"
  TPA_CLIENT_ID="$(secret_key lightwell-tpa "$AGENT_NS" TPA_CLIENT_ID)"
  TPA_CLIENT_SECRET="$(secret_key lightwell-tpa "$AGENT_NS" TPA_CLIENT_SECRET)"
  log "using lightwell-tpa in $AGENT_NS"
else
  DOMAIN="$(oc get ingresscontroller.operator.openshift.io default \
    -n openshift-ingress-operator -o jsonpath='{.status.domain}' 2>/dev/null || true)"
  KC_HOST="$(oc get keycloak -n "$KC_NS" \
    -o jsonpath='{.items[0].spec.hostname.hostname}' 2>/dev/null || true)"
  TPA_CLIENT_SECRET="$(secret_key oidc-cli "$TPA_NS" client-secret)"
  [[ -n "$TPA_CLIENT_SECRET" ]] || TPA_CLIENT_SECRET="$(secret_key oidc-cli "$KC_NS" client-secret)"
  [[ -n "$DOMAIN" && -n "$KC_HOST" && -n "$TPA_CLIENT_SECRET" ]] \
    || die "no lightwell-tpa in $AGENT_NS and cannot derive the instance (run make secrets)"
  TPA_URL="https://server-trusted-profile-analyzer.${DOMAIN}"
  TPA_TOKEN_URL="https://${KC_HOST}/realms/trustify/protocol/openid-connect/token"
  TPA_CLIENT_ID="cli"
  log "lightwell-tpa is missing; using the ingress domain and the Keycloak in $KC_NS"
fi

[[ -n "$TPA_TOKEN_URL" && -n "$TPA_CLIENT_ID" && -n "$TPA_CLIENT_SECRET" ]] \
  || die "lightwell-tpa is missing TPA_TOKEN_URL, TPA_CLIENT_ID or TPA_CLIENT_SECRET"

log "instance ${TPA_URL%/}"
log "token endpoint ${TPA_TOKEN_URL}"

RESPONSE="$(curl -sS --max-time 30 -k "$TPA_TOKEN_URL" \
  -d grant_type=client_credentials \
  -d "client_id=${TPA_CLIENT_ID}" \
  --data-urlencode "client_secret=${TPA_CLIENT_SECRET}")" || die "the identity provider did not answer"
TOKEN="$(printf '%s' "$RESPONSE" | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')"
[[ -n "$TOKEN" ]] || die "no access token from the trustify realm"
log "access token obtained"

fail=0
for f in "${files[@]}"; do
  size="$(du -h "$f" | cut -f1)"
  out="$(mktemp)"
  log "uploading $f ($size) to ${TPA_URL%/}/api/v3/dataset"
  http="$(curl -sk --max-time 600 -X POST \
    "${TPA_URL%/}/api/v3/dataset?${LABELS}" \
    -H "Authorization: Bearer ${TOKEN}" \
    -H "Content-Type: application/zip" \
    --data-binary "@${f}" \
    -o "$out" -w '%{http_code}')" || http="000"
  if [[ "$http" =~ ^2 ]]; then
    log "accepted $f (HTTP $http)"
  elif [[ "$http" == "504" || "$http" == "000" ]]; then
    log "the route timed out for $f; the server may still be ingesting it"
  else
    log "refused $f (HTTP $http)"
    head -c 400 "$out" >&2 || true
    printf '\n' >&2
    fail=1
  fi
  rm -f "$out"
done

[[ "$fail" -eq 0 ]]
