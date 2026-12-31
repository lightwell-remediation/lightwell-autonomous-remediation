#!/usr/bin/env bash
# test-renovate.sh — unit tests for the deterministic half of
# remediate-renovate (version ordering, OSV ranges, advisory resolution
# against lightwell/datasets/osv, verification, the pull request section,
# pull request revalidation). No cluster, no inference.
#
# Contract: specs/devsecops/renovate-trigger.spec.md
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../deploy/gitops/deployments/agents/remediation-pipeline/files/renovate"
exec node --test renovate.test.js
