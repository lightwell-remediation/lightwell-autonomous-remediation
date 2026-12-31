---
name: prepare-demo-cluster
description: >-
  Take a brand-new OpenShift cluster, already logged in with oc, to a finished
  demo: install and deploy the whole platform, create the application in
  Developer Hub through its API, and run Renovate so that its pull request
  starts a judged remediation (Inkling and Muse Spark as candidates, GLM 5.3
  as judge) delivered to that same pull request. Use when the user says prepare-demo-cluster, "prepara el
  cluster para la demo" or "cluster nuevo, haz todo el despliegue".
---

# Prepare a cluster for the demo

One pass over [docs/replicate.md](../../../docs/replicate.md), from an empty
cluster to a remediated Renovate pull request, with the Developer Hub
application created by `scripts/dh-create-app.sh` instead of by hand. The
remediation is started only by Renovate
([renovate-trigger.md](../../../docs/renovate-trigger.md)); this skill does not
launch `run-remediation.sh`. It orchestrates existing
commands; it adds none. Run everything from **`main`**, up to date.

Never print a credential: `secrets/secrets.env`, the kubeconfig and the
`oidc-cli` secret stay out of the output. Filter with `grep -c` or `sed` on the
key name only, and note that a filter that prints continuation lines
(`GITHUB_APP_PRIVATE_KEY` is multi-line) leaks it.

## Inputs

| Need | Where |
|---|---|
| A new cluster with `oc` **already logged in** as cluster-admin (`KUBECONFIG` or the current context) | Sized as in [replicate.md § 2](../../../docs/replicate.md#2-bootstrap-the-cluster): 4.22, multinode, ODF with NooBaa. How you got in is not this skill's concern |
| `secrets/secrets.env` filled in | `secrets-setup` skill. `MAAS_IN_CLUSTER=true` and the upstream keys of the in-cluster MaaS: `MAAS_UPSTREAM_API_KEY` (Red Hat MaaS, Claude), `ENMAAS_API_KEY` (EnMaaS, required: Inkling, Muse Spark and GLM 5.3 run the demo), `TMM_API_KEY` optional. `MAAS_BASE_URL`/`MAAS_API_KEY` may stay `CHANGE_ME`: `deploy-all` mints them. Plus `RHDH_GITHUB_TOKEN` and both GitHub applications |
| The upstream provider hosts | From the user (or their previous `local.yaml`). They are not in git on purpose |
| `secrets/github-app.env` (required) | Each step of a Renovate run mints its own App token from it (`lightwell-github-app`). The App must be installed on the repositories the template creates |
| A new application name for Developer Hub | Ask the user, or `lw-apache-cxf-<guid>-dh`. For the Spring Boot template (`--template spring-boot-lw-poc`), `lw-spring-boot-<guid>-dh` |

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
  maas:                        # on by default; these are the hosts it fronts
    models:
      group:
        users: [admin]         # the login that runs make: the key is minted for it
      providers:
        - name: redhat-maas
          endpoint: <Red Hat MaaS host>
          secretName: redhat-maas-credentials
        - name: enmaas
          api: anthropic       # EnMaaS wants x-api-key, not Bearer
          endpoint: <EnMaaS host>
          secretName: enmaas-credentials
        - name: tmm-maas       # optional; leave endpoint "" to skip
          endpoint: ""
          secretName: tmm-maas-credentials
```

The Renovate trigger is on by default (judged mode, Inkling and Muse Spark as
candidates, GLM 5.3 as judge, CVE-2026-68079): the chart's own defaults
(`renovateTrigger` in `deploy/gitops/deployments/agents/remediation-pipeline/values.yaml`). Nothing to add here.

A provider with an empty endpoint is not created, nor its models. The list
replaces the chart's, so keep all three entries. Never commit the hosts or
write them into a tracked file: the repository is public
([in-cluster-maas.md](../../../docs/in-cluster-maas.md#enable-it)).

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
make -C deploy deploy-all        # ~4 min to return; ends with make maas-key
make -C deploy validate          # re-run until green
make -C deploy tpa-dataset-load  # after deployment/server in trusted-profile-analyzer is Available
```

Expect `validate` to fail once or twice in the first ten minutes on the
**Pipelines console plugin** and on **platform-rhda Progressing**. Both settle
on their own: wait about 90 s and run it again, up to six minutes. Anything
else failing, or a failure after that, is real. `validate` ends with a smoke run
of two agents against MaaS: that is the proof the cluster can host a run.

Then check the in-cluster MaaS. `deploy-all` wrote `MAAS_BASE_URL` and
`MAAS_API_KEY` into `secrets.env` and the Secret `lightwell-maas`. The
catalogue must list `claude-sonnet-4-6`, `claude-opus-4-6` and the three the
demo runs on: `inkling-2-small-messages`, `muse-spark-open-messages` and
`glm-5-3-messages`. Each non-Claude model must pass
`scripts/test-glm-maas.sh`: a wire request, a plain turn and a tool turn of
Claude Code. No credential is printed.

```bash
scripts/test-glm-maas.sh --model inkling-2-small-messages
scripts/test-glm-maas.sh --model muse-spark-open-messages
scripts/test-glm-maas.sh --model glm-5-3-messages
```

A 500 right after install is the Authorino TLS race (see the in-cluster MaaS
guide). "missing API key" from an EnMaaS model means its provider lost
`api: anthropic`.

Optional, free of cost: `scripts/test-pipeline.sh` replays the recorded
scenarios (about 30 minutes; 14 passed on 2026-12-28).

### 6. Create the application in Developer Hub

Check the trigger is there. `deploy-all` generated the webhook secret
(`RENOVATE_WEBHOOK_SECRET`, written back to `secrets.env`) and loaded the
records. `dh-create-app.sh` passes the webhook to the template only when both
the Route and the Secret exist; otherwise it says `no Renovate trigger` and the
repository gets no webhook:

```bash
oc get configmap lightwell-osv-records -n lightwell-agents
oc get route lightwell-renovate-trigger -n lightwell-agents
oc get secret lightwell-renovate-webhook lightwell-github-app -n lightwell-agents
```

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

### 7. Run Renovate: its pull request starts the judged remediation

It needs the trigger on `main` (it arrived with
lightwell-autonomous-remediation#23) and the `rhdh-catalog` templates with the
webhook step (rhdh-catalog#2, merged 2026-12-31).
The template registered the webhook (step 6) and runs Renovate on demand only,
so dispatch it once the repository exists **and the first `Generate SBOM` run
(the `push` one on `main`) has finished**. That run commits `sbom.json` to
`main`. If Renovate branches before it lands, the branch lacks that commit, the
remediation's `chore(release)` makes `sbom.yml` add its own `sbom.json`, and the
pull request ends with a conflict on `sbom.json` (seen on 2026-12-31). Wait on
the run, not on a timer:

```bash
R=lightwell-remediation/<name>
gh run list -R $R --workflow sbom.yml --event push --limit 1 --json databaseId --jq '.[0].databaseId' \
  | xargs -I{} gh run watch {} -R $R --exit-status   # also wait for its commit on main:
gh api repos/$R/commits?sha=main --jq '.[0].commit.message'   # "chore: update SBOM for 1.0.0-SNAPSHOT"
gh api repos/$R/hooks --jq '.[].config.url'   # the trigger's Route
gh workflow run renovate.yml -R $R   # "Renovate Dependency & Vulnerability Check"
```

If the run has not been created yet, `gh run list` is empty: repeat once it
appears. The `Maven Build & Verification` run does not matter here.

Renovate opens one pull request per update. On the CXF application,
`cxf-rt-rs-security-oauth2 → 4.2.2.rhlw-00008` starts a remediation of
CVE-2026-68079. `cxf-spring-boot-starter-jaxrs` gets a "nothing to remediate"
comment and no agent session. Runs are PipelineRuns named
`<name>-pr<N>-<suffix>`; several pull requests queue one after the other in
`claim-application`. Judged mode took about 15 minutes with these models
(2026-12-31). Read the PipelineRun, not a log tail.

The candidates are two vendors on purpose, so the judge has two different
answers to arbitrate; on 2026-12-31 only Muse Spark's candidate verified and
the judge selected it. Opus is not a candidate: it hits the 4096 output-token
cap when it writes a whole file. `glm-53-flash-messages` is not EnMaaS (it goes
through TMM) and fails sessions on any tool error: do not use it here.

**Spring Boot application** (`--template spring-boot-lw-poc`): not yet run
through Renovate. Its advisory, CVE-2024-22257, would have to be in
`renovateTrigger.vulnerabilities` (a comma-separated list), and the pull
request would have **no exploit test**: the application has no Spring Security
code, so the evidence is the Lightwell version plus the baseline tests
([spring-boot-app.md](../../../docs/spring-boot-app.md)). Say so before
promising it.

Renovate's and `sbom.yml`'s own workflow runs show **Action required**:
GitHub holds `pull_request` runs created with `GITHUB_TOKEN` for approval.
Expected; the runs from the remediation's push, signed by the App, go green.

### 8. Verify and hand over

Success is the run Succeeded and Renovate's pull request carrying the
`lightwell/remediated` label. Open it and confirm it has, on top of Renovate's
commit, the exploit test with the source change, the `chore(release)` commit,
the "Lightwell remediation" section in the body (with the judge's verdict) and
the comment. Report to the user:

- console URL, Developer Hub URL, TPA URL, cluster expiry (`expiresAt`);
- the application repository and the pull request;
- the state of the application's two Actions;
- anything not verified.

**Never merge the pull request.** A new run on it stops at intake, because it
carries the done label and more than the update. To run again, close it,
rename it (Renovate does not reopen a closed pull request with the same
title), delete its `renovate/*` branch and dispatch Renovate again.

## When something goes wrong

| Symptom | Cause |
|---|---|
| `validate`: Pipelines plugin / platform-rhda | Still converging, retry for up to six minutes |
| `dh-create-app.sh` 400 `requires property "tpaClientSecret"` | An older copy of the script; the mask in `values` is required |
| `dh-create-app.sh` 401 | Backend secret mismatch, see step 6 |
| Actions stuck on Maven | Cold Nexus cache, wait; check `https://nexus-nexus.<domain>/repository/maven-public/` answers 200 |
| MaaS model 401 "missing API key" | EnMaaS provider without `api: anthropic` |
| MaaS 500 on every model just after install | Authorino TLS race, see [in-cluster-maas.md](../../../docs/in-cluster-maas.md) |
| `dh-create-app.sh` "no Renovate trigger" | Trigger turned off in `local.yaml`, or `make secrets` did not run |
| Renovate pull request "has conflicts", only `sbom.json` | Renovate was dispatched before the first `Generate SBOM` push run landed on `main`. Close the pull request, rename it, delete its `renovate/*` branch and dispatch again (step 8), or merge `main` into the branch keeping the branch's `sbom.json` |
| Renovate pull request, no PipelineRun | Webhook delivery in the repository settings; the EventListener's log (`el-renovate-pr`) names the CEL reason |
| Intake: "not installed" | The GitHub App is not installed on the repository |
| Anything else | [replicate.md — When something goes wrong](../../../docs/replicate.md#when-something-goes-wrong) |
