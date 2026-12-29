---
name: prepare-demo-cluster
description: >-
  Take a brand-new OpenShift cluster, already logged in with oc, to a finished
  demo: install and deploy the whole platform, create the application in
  Developer Hub through its API, and launch a judged remediation that uses
  only Sonnet. Use when the user says prepare-demo-cluster, "prepara el
  cluster para la demo" or "cluster nuevo, haz todo el despliegue".
---

# Prepare a cluster for the demo

One pass over [docs/replicate.md](../../../docs/replicate.md), from an empty
cluster to a pull request, with the Developer Hub application created by
`scripts/dh-create-app.sh` instead of by hand. It orchestrates existing
commands; it adds none. Run everything from **`main`**, up to date.

Never print a credential: `secrets/secrets.env`, the kubeconfig and the
`oidc-cli` secret stay out of the output. Filter with `grep -c` or `sed` on the
key name only, and note that a filter that prints continuation lines
(`GITHUB_APP_PRIVATE_KEY` is multi-line) leaks it.

## Inputs

| Need | Where |
|---|---|
| A new cluster with `oc` **already logged in** as cluster-admin (`KUBECONFIG` or the current context) | Sized as in [replicate.md § 3](../../../docs/replicate.md#3-bootstrap-the-cluster): 4.22, multinode, ODF with NooBaa. How you got in is not this skill's concern |
| `secrets/secrets.env` filled in | `secrets-setup` skill. Needs the MaaS key with `claude-sonnet-4-6`, `RHDH_GITHUB_TOKEN`, both GitHub applications |
| `secrets/github-app.env` | `provision-app-repo` skill, once |
| A new application name for Developer Hub | Ask the user, or `lw-apache-cxf-<guid>-dh` |

## Steps

Tell the user which step you are on. Stop and report on the first real failure.

### 1. Branch

```bash
git checkout main && git pull --ff-only origin main
```

A modified file blocks nothing; leave the user's uncommitted changes alone.

### 2. Check which cluster you are on

The session is already logged in; do not log in or switch contexts. Confirm it
is the cluster the user means before changing anything, and ask if it is not
obvious:

```bash
oc whoami && oc whoami --show-server
oc get ingresses.config cluster -o jsonpath='{.spec.domain}'
```

`<guid>` below is the part of that domain after `apps.cluster-`. Stop if the
user is not cluster-admin, or if the platform is already installed (an
`openshift-gitops` namespace with Applications from this repository): that is
not a new cluster.

### 3. Cluster values and preflight

Write `deploy/values/local.yaml` (gitignored; no credentials) for this cluster:

```yaml
bootstrap:
  targetRevision: main
cluster:
  domain: apps.cluster-<guid>.dyn.redhatworkshops.io
platform:
  tpa:
    keycloak:
      namespace: keycloak      # oc get keycloak -A
      crName: keycloak
      host: sso.apps.cluster-<guid>.dyn.redhatworkshops.io
```

Never reuse the previous cluster's file: it carried its domain and a feature
branch. Then `make -C deploy preflight` must say `preflight passed`.

### 4. Application repo and token for the bootstrap

```bash
scripts/provision-app-repo.sh <guid>
```

Its last line, `FAIL  lightwell-github could not be applied`, is expected on a
fresh cluster: `secrets.env` is updated and `make deploy-all` creates the
Secret from it.

### 5. Deploy and validate

Long runs: in the background, one call per script, no polling of logs.

```bash
make -C deploy deploy-all        # ~4 min to return; RHOAI and the image keep coming up
make -C deploy validate          # re-run until green
make -C deploy tpa-dataset-load  # after deployment/server in trusted-profile-analyzer is Available
```

Expect `validate` to fail once or twice in the first ten minutes on the
**Pipelines console plugin** and on **platform-rhda Progressing**. Both settle
on their own: wait about 90 s and run it again, up to six minutes. Anything
else failing, or a failure after that, is real. `validate` ends with a smoke run
of two agents against MaaS: that is the proof the cluster can host a run.

Optional, free of cost: `scripts/test-pipeline.sh` replays the recorded
scenarios (about 30 minutes; 14 passed on 2026-12-28).

### 6. Create the application in Developer Hub

```bash
scripts/dh-create-app.sh <name> --check    # token accepted, template found, nothing created
scripts/dh-create-app.sh <name>            # creates it; last line is the repository URL
```

The template publishes the repository **public** under `lightwell-remediation`.
It sets the TPA variables and Actions secret and registers the component. Then
wait for its two GitHub Actions to finish, which uploads the inventory to TPA:

```bash
gh run list -R lightwell-remediation/<name> --limit 5 --json name,status,conclusion
```

On a cold Nexus the first Maven build took about 14 minutes (2026-12-28) even
though Nexus answered in under a second: it is time, not a fault. The
remediation does not need them, but the demo shows their result, so start the
remediation without waiting and check them at the end.

If `--check` answers 401, `BACKEND_SECRET` of `rhdh-secrets` is not what the
pod runs with (a cluster installed before the random secret: run
`make -C deploy secrets` and restart Developer Hub).

### 7. Judged remediation with Sonnet only

```bash
scripts/run-remediation.sh lightwell/datasets/osv/GHSA-7mxw-qv85-693m.json \
  --vulnerability CVE-2026-68079 --judged --repo lightwell-remediation/<name> \
  --model-a claude-sonnet-4-6 --model-b claude-sonnet-4-6 \
  --judge-model claude-sonnet-4-6 --combine-model claude-sonnet-4-6
```

Run it in the background and read the PipelineRun, not a log tail. `--repo`
mints a one-hour GitHub App token scoped to that repository and writes it to the
`lightwell-github-<owner>-<repo>` Secret, so there is no token to refresh by
hand. A run takes 15 to 20 minutes.

With one model for both candidates the diversity the judge is meant to arbitrate
is gone; the pipeline still runs and the judge still decides. Say so if the user
presents the result as a dual-model comparison. A run against a fresh repository
has no `remediate/*` branch, which the script checks.

### 8. Verify and hand over

Success is the run `delivered` and a pull request URL. Open the PR and confirm
it has the exploit test, the source change, the `chore(release)` commit and a
body that says what was and was not proven. Report to the user:

- console URL, Developer Hub URL, TPA URL, cluster expiry (`expiresAt`);
- the application repository and the pull request;
- the state of the application's two Actions;
- anything not verified.

**Never merge the pull request.** After the demo, close it and delete its
`remediate/*` branch, or the next run on that repository gets the answer.

## When something goes wrong

| Symptom | Cause |
|---|---|
| `validate`: Pipelines plugin / platform-rhda | Still converging, retry for up to six minutes |
| `dh-create-app.sh` 400 `requires property "tpaClientSecret"` | An older copy of the script; the mask in `values` is required |
| `dh-create-app.sh` 401 | Backend secret mismatch, see step 6 |
| Actions stuck on Maven | Cold Nexus cache, wait; check `https://nexus-nexus.<domain>/repository/maven-public/` answers 200 |
| `analyze` "Authentication failed" | Token for another repository: pass `--repo` |
| Anything else | [replicate.md — When something goes wrong](../../../docs/replicate.md#when-something-goes-wrong) |
