# Replicate the demo

From an empty OpenShift cluster to the demo: an application created from
Red Hat Developer Hub, a Renovate pull request that moves a dependency to the
Lightwell rebuild, and the remediation agents answering **on that same pull
request** with the exploit test that proves the fix, the application change
the update alone did not make, and the version commit. The application's
GitHub Action then regenerates the inventory and Trusted Profile Analyzer
shows it clean. Every step is a command in this repository; the platform
itself is reconciled by OpenShift GitOps.

How the trigger works and why: [renovate-trigger.md](renovate-trigger.md),
[ADR-0021](adr/0021-renovate-pull-request-trigger.md). The pipeline started by
hand, without Renovate, is in [Annex A](#annex-a--the-pipeline-started-by-hand);
it is also the only path without a Lightwell account.

The Renovate path was validated on 2026-12-31 on an RHDP *OpenShift Container
Platform Cluster* (4.22, multinode, CNV): single mode in 7 minutes with
Inkling, judged mode in about 15 with Inkling and Muse Spark as candidates and
GLM 5.3 as judge. The Developer Hub template's webhook step was merged the same
day and has not yet been run from a fresh application; until then, register
the webhook by hand as step 3 says.

The `prepare-demo-cluster` skill runs this whole guide on a new cluster.

| Step | What you get | Time |
|---|---|---|
| [0. Try it with nothing](#0-try-it-with-nothing) | Every pipeline branch replayed on a laptop | 1 min |
| [1. Accounts and credentials](#1-accounts-and-credentials) | `secrets/secrets.env` and `secrets/github-app.env` | 15 min |
| [2. Bootstrap the cluster](#2-bootstrap-the-cluster) | GitOps, Pipelines, RHOAI, TPA, Developer Hub, Nexus, the agents and the Renovate trigger | 15 min |
| [3. Create the application](#3-create-the-application-in-developer-hub) | A repository from the template, connected to the trigger | 5 min |
| [4. Renovate opens the pull request](#4-renovate-opens-the-pull-request-the-agents-remediate-it) | The same pull request, remediated | 15–20 min |
| [5. Run it again](#5-run-it-again) | A clean pull request for the next demo | 2 min |

## 0. Try it with nothing

No cluster, no credentials, no model. Every phase is a document in and a
document out, so the whole sequence replays from recorded documents:

```bash
git clone https://github.com/lightwell-remediation/lightwell-autonomous-remediation
cd lightwell-autonomous-remediation
for s in agent-runtime/test/fixtures/scenarios/*/; do
  scripts/remediate.sh --replay "$s"
done
```

Needs `bash` and Node.js. Six scenarios, and three of them are meant to stop:
a run that refuses to deliver is the outcome under test, so its exit 1 is the
pass.

| Scenario | Last line | Exit |
|---|---|---|
| `delivered` | `remediated, verified and delivered` | 0 |
| `retry-then-verified` | `remediated, verified and delivered` | 0 |
| `no-action-needed` | `nothing to remediate — no-action-needed` | 0 |
| `red-baseline` | `nothing was changed` | 1 |
| `retry-then-regression` | `the regression persists after 2 attempts` | 1 |
| `cannot-verify` | `verification could not establish the evidence` | 1 |

What each covers: [scenarios README](../agent-runtime/test/fixtures/scenarios/README.md).

## 1. Accounts and credentials

| You need | For | Notes |
|---|---|---|
| An OpenShift 4.19+ cluster, cluster-admin | Everything | An RHDP OpenShift cluster works; sizing below |
| An EnMaaS API key (`ENMAAS_API_KEY`) and its host | The demo's models: Inkling and Muse Spark as candidates, GLM 5.3 as judge and for the combination, through the in-cluster MaaS ([in-cluster-maas.md](in-cluster-maas.md)) | The host goes in `deploy/values/local.yaml`, never in git |
| RHDP MaaS endpoint and an API key **with access to `claude-sonnet-4-6`** | The platform's default model: `make validate`'s smoke run, and Annex A | Every Annex A run was validated with `claude-sonnet-4-6`, and the other models available tried and failed ([model comparison](measurements/model-comparison-2026-10-19.md)). A MaaS key does not get that model by default: request access to it before starting. The `/v1/models` check below shows whether your key has it |
| GitHub fine-grained PAT | The bootstrap's application repository (step 2) and Annex A | Scoped to that copy only: Contents and Pull requests read/write, Metadata read. `scripts/provision-app-repo.sh` mints it |
| The remediation GitHub App, in `secrets/github-app.env` (`GH_APP_ID`, `GH_APP_PRIVATE_KEY_FILE`) | Every step of a Renovate run that talks to GitHub mints its own token from it, for that one repository, for one hour | Installed on the repositories the template creates. `make secrets` puts it in `lightwell-github-app` |
| `RENOVATE_WEBHOOK_SECRET` | Nothing to do: leave `CHANGE_ME`. It is not issued by any service; `make secrets` generates it (or keeps the one in the cluster), writes it to `secrets.env` and `lightwell-renovate-webhook`. GitHub signs each webhook delivery with it (HMAC) and the EventListener refuses one whose signature does not match | `scripts/dh-create-app.sh` hands it to the template |
| Developer Hub: an OAuth app, a GitHub App for the integration and `RHDH_GITHUB_TOKEN` | Sign-in, catalog, and publishing the application from the template. The token needs Webhooks read/write on the organization, for the template's webhook step | [developer-hub.md](developer-hub.md) |
| Lightwell username, password, both Maven repository URLs and the OSV records URL | Renovate proposes the Lightwell rebuild through Nexus, so the main path needs them (Annex A's path B does not). They go to Nexus only: its proxies hold the credentials, and every Maven call of the pipeline resolves through `maven-public`, anonymously ([Nexus](nexus.md), [ADR-0019](adr/0019-nexus-lightwell-maven-front-end.md)). No pipeline pod receives them. Both URLs are required; without `LW_MAVEN_VALIDATED_REPO_URL` the proxies are not created and `verify` fails with an error that looks like a bad patch. `LW_OSV_BASE_URL` only turns a Lightwell id into a URL; a record fetched by URL needs the credentials, so pass the dataset file |

Sizing: 16 CPU / 48 GiB allocatable is the floor, 32 / 128 is comfortable. No
GPU. Breakdown in [deploy/README.md — Capacity](../deploy/README.md#capacity).

Fill the credentials in, once. Leave the `TPA_*` values empty to use the
in-cluster TPA (see [Limitations](#limitations-of-milestone-1)):

```bash
cp secrets/secrets.template.env secrets/secrets.env
chmod 600 secrets/secrets.env
$EDITOR secrets/secrets.env
```

`secrets/secrets.env` is gitignored, and it is the only place real values
live. Every variable is explained in the template and in
[agent-runtime.md — Configure](agent-runtime.md#configure). Check the model
alias resolves before going further:

```bash
source secrets/secrets.env
curl -s -H "Authorization: Bearer $MAAS_API_KEY" "$MAAS_BASE_URL/v1/models"
```

**In-cluster MaaS.** The bootstrap installs a MaaS in the cluster by default
(`platform.maas.enabled: true`, [in-cluster-maas.md](in-cluster-maas.md)). It
fronts the hosted MaaS and, optionally, EnMaaS (GLM 5.3, Muse Spark), so one
run can mix vendors. It needs the provider hosts in `deploy/values/local.yaml`
and the upstream keys in `secrets.env`. `make deploy-all` then replaces
`MAAS_BASE_URL` and `MAAS_API_KEY` with the in-cluster endpoint and a key minted
on it. To run against the hosted MaaS alone, as above, set
`MAAS_IN_CLUSTER=false` in `secrets.env` and `platform: {maas: {enabled: false}}`
in `local.yaml`.

## 2. Bootstrap the cluster

**Which cluster.** On the Red Hat Demo Platform, order **Field Sourced
Content – OpenShift Base**:

- Cloud provider **CNV**, SNO or multi-node, sized to the floor below.
- Base workloads: **none**. Leave *OpenShift AI 3* unchecked, because this
  bootstrap installs RHOAI 3.5 itself, and two owners of the
  DataScienceCluster fight. For a cluster that already has RHOAI, see the
  presets in [deploy/README.md](../deploy/README.md#cluster-presets).
- *Existing GitOps Repo*: unchecked. The steps below drive the bootstrap.

Other catalog items work too, validated 2026-12-02 on **OpenShift Container
Platform Cluster (Multi-Cloud)** (OpenShift 4.22.22, one node, 31 CPU / 124 GiB,
external ODF, RHBK operator and cert-manager preinstalled, **no** OpenShift
GitOps). What the bootstrap needs from whichever one you pick: ODF with a
`cephfs` StorageClass (the dependency cache) and NooBaa (TPA's bucket), and the
RHBK operator with a `Keycloak` custom resource (TPA signs in against it, see
`platform.tpa.keycloak.host` below). `make preflight` checks every one.

**ODF with NooBaa is a requirement, not an option** (decided 2026-12-22).
`make preflight` fails without a CephFS class or the
`openshift-storage.noobaa.io` class. A cluster with only block storage — an
AWS sandbox with EBS, for instance — is not supported: the cache and the
candidates volume have no ReadWriteMany class, and TPA's `filesystem` mode
leaves its volume `Pending` on a `WaitForFirstConsumer` class, which holds the
`platform-tpa` sync before the instance is ever created. The item to order
from **OpenShift Container Platform Cluster** is: Cloud Provider **cnv**,
OpenShift **4.22**, cluster size **multinode**. Cloud Provider **aws** is
expected to work too but has not been validated; there ODF is internal, so
its CephFS class is `ocs-storagecluster-cephfs` and preflight prints the
override to put in `deploy/values/local.yaml`.

The *Field Sourced Content* item comes with OpenShift GitOps already installed. `make deploy-all`
detects it and leaves the operator alone. It adds the cluster-admin lines to
the ArgoCD RBAC policy without replacing it, and `make validate` judges only
the Applications this bootstrap created.

**Cluster values — `deploy/values/local.yaml`** (gitignored, no credentials). Create
it before `make deploy-all`; it is applied last and wins over the preset. On
every cluster set at least the domain and the Keycloak host; add
`bootstrap.repoURL` only if you forked the repository, and
`bootstrap.targetRevision` only to follow a branch (the default is `main`):

```bash
oc login ...
cp deploy/values/local.example.yaml deploy/values/local.yaml
oc get ingresses.config cluster -o jsonpath='{.spec.domain}'   # -> cluster.domain
make -C deploy preflight    # prints the Keycloak it found: namespace/name and host
```

```yaml
# deploy/values/local.yaml
bootstrap:
  targetRevision: main                  # a branch while a change is in review; ArgoCD
                                        # reads git, so push it first
cluster:
  domain: apps.cluster-<guid>.dyn.redhatworkshops.io
platform:
  tpa:
    keycloak:                           # skip the block with platform.tpa.enabled: false
      namespace: keycloak               # oc get keycloak -A
      crName: keycloak
      host: sso.apps.cluster-<guid>.dyn.redhatworkshops.io   # public host, no scheme
```

The Renovate trigger is on by default: judged mode, Inkling and Muse Spark as
candidates, GLM 5.3 as judge and for the combination, CVE-2026-68079
(`renovateTrigger` in `deploy/gitops/deployments/agents/remediation-pipeline/values.yaml`). Override any of it in `local.yaml` under
`agents.remediationPipeline.values.renovateTrigger`, or turn it off with
`enabled: false` there.

The bootstrap also needs an application repository and a token for it
(`APP_REPO`, `GITHUB_TOKEN`), which `validate` and Annex A use. On a fresh
cluster run this first; its last line, `FAIL  lightwell-github could not be
applied`, is expected, because the namespace does not exist yet and
`make deploy-all` creates the Secret from `secrets.env`
([Annex A.1](#a1-the-application-repository)):

```bash
scripts/provision-app-repo.sh <guid>
```

```bash
cd deploy
make preflight      # read only: names what is missing and which preset fits
make deploy-all     # GitOps operator, Secrets, then the app-of-apps; waits
make validate       # the gate: Applications, operators, DSC, Secrets, image, smoke run
make tpa-dataset-load  # required: after TPA is Available, zip osv+cve and upload
cd ..
```

`tpa-dataset-load` comes last because it needs the Trusted Profile Analyzer
instance up (`deployment/server` Available). It zips `lightwell/datasets/osv` and
`lightwell/datasets/cve` (the zip is not in git) and posts that archive. The
Lightwell importers stay off until TPA 3.2
([workarounds](workarounds.md)). **`tpa-dataset-load` is required**:
without it TPA holds no advisory, and every SBOM, the one an application's
GitHub Action uploads included, shows 0 vulnerabilities (seen on jthxh,
2026-12-22; after the upload the same SBOM showed eleven advisories,
GHSA-7mxw-qv85-693m among them). Run it again whenever a file under
`lightwell/datasets/` changes.
The application's own inventory reaches TPA from its GitHub Action, so there
is no baseline to register by hand. `deploy-all` also loads the same dataset
into the ConfigMap `lightwell-osv-records` (`make renovate-records`, again
after the dataset changes), so the run and TPA agree on which advisories an
update fixes.

`make deploy-all` returns in about four minutes, while RHOAI and the runtime
image are still coming up on their own; the whole platform is ready about ten
minutes later (11.5 minutes in total on Field Sourced Content, 2026-10-27).
`make validate` before then reports what is still missing rather than a broken
install — run it again. `make deploy-all` is re-runnable. `make validate` is green when the seventeen ArgoCD
Applications are Synced and Healthy (Developer Hub, Nexus, and the Lightwell registration among them), the DataScienceCluster is Ready, the
runtime image is built in the internal registry, and two agent-shaped tasks
run in parallel against MaaS. Details, presets for a cluster that already has
RHOAI, and what is deliberately not GitOps: [deploy/README.md](../deploy/README.md).

**Developer Hub.** Before signing in, point the GitHub OAuth app at the new
cluster ([developer-hub.md](developer-hub.md)).

Check the trigger is in place: the next step connects the application to it
only if both exist.

```bash
oc get route lightwell-renovate-trigger -n lightwell-agents
oc get secret lightwell-renovate-webhook lightwell-github-app -n lightwell-agents
```

## 3. Create the application in Developer Hub

```bash
scripts/dh-create-app.sh <name> --check    # token accepted, template found, nothing created
scripts/dh-create-app.sh <name>            # creates it; last line is the repository URL
```

The template (`lw-apache-cxf-demo`, in
[rhdh-catalog](https://github.com/lightwell-remediation/rhdh-catalog))
publishes the repository **public** under `lightwell-remediation`, sets the
TPA variables and Actions secret, registers the component and registers the
webhook to the trigger's Route with `RENOVATE_WEBHOOK_SECRET`. The script says
`no Renovate trigger` and leaves the webhook out when the Route or the Secret
is missing. Check it:

```bash
gh api repos/lightwell-remediation/<name>/hooks --jq '.[].config.url'
```

To register it by hand (event `pull_request`, content type JSON, the same
secret), use the repository's Settings → Webhooks with the Route as the URL.

The application's GitHub Actions build it and upload its inventory to TPA. On
a cold Nexus the first Maven build took about 14 minutes (2026-12-28): it is
time, not a fault. The remediation does not wait for them.

If `--check` answers 401, `BACKEND_SECRET` of `rhdh-secrets` is not what the
pod runs with: run `make -C deploy secrets` and restart Developer Hub.

## 4. Renovate opens the pull request, the agents remediate it

The template runs Renovate on demand only. First let the repository settle:
the initial `Generate SBOM` run (event `push`) commits `sbom.json` to `main`.
If Renovate branches before that commit lands, the branch lacks it, the
remediation's `chore(release)` makes `sbom.yml` add its own `sbom.json`, and
the pull request ends with a conflict on that file (seen 2026-12-31). Wait for
the run and its commit, then start Renovate:

```bash
R=lightwell-remediation/<name>
gh run list -R $R --workflow sbom.yml --event push --limit 1 --json databaseId --jq '.[0].databaseId' \
  | xargs -I{} gh run watch {} -R $R --exit-status   # empty until the run exists: repeat
gh api repos/$R/commits?sha=main --jq '.[0].commit.message'   # "chore: update SBOM for 1.0.0-SNAPSHOT"
gh workflow run renovate.yml -R $R   # "Renovate Dependency & Vulnerability Check"
```

The `Maven Build & Verification` run does not matter here.

Renovate opens one pull request per update. Each one reaches the
`renovate-pr` EventListener, which starts a PipelineRun named
`<name>-pr<N>-<suffix>` in `lightwell-agents`; watch it in the console under
**Pipelines**. Several pull requests queue one after the other in
`claim-application`.

- `cxf-rt-rs-security-oauth2 → 4.2.2.rhlw-00008` fixes CVE-2026-68079 among
  others. The run demonstrates it on the pull request's base, finds that the
  update alone does not fix it (`AuditedCodeDataProvider` replays the audited
  code), patches the application and verifies with no regression.
- `cxf-spring-boot-starter-jaxrs` fixes no advisory in the records: a
  "nothing to remediate" comment, no agent session.

The phases: intake → claim → resolve → baseline → (judged: two candidates →
judge) → patch and verify → deliver → outcome. What each does:
[renovate-trigger.md — How a run goes](renovate-trigger.md#how-a-run-goes).

What success looks like, on Renovate's own pull request:

- The run Succeeded and the pull request carries `lightwell/remediated`.
- On top of Renovate's commit: `fix(security): remediate CVE-2026-68079`
  with the exploit test (red on the base, green after) and the application
  change, then `chore(release): set version …`.
- A "Lightwell remediation" section in the body: the advisory, the test, the
  change, the verification, the judge's verdict in judged mode, and the other
  advisories the update fixes that this run did not remediate. And a comment
  with the outcome.
- `sbom.yml` regenerates the inventory on the pull request and TPA shows the
  new version with no vulnerabilities.

Renovate's and `sbom.yml`'s own workflow runs show **Action required**: GitHub
holds `pull_request` runs created with `GITHUB_TOKEN` for approval. Expected;
the runs from the remediation's push, signed by the App, go green.

## 5. Run it again

**Never merge the pull request.** A new run on it stops at intake: it carries
the done label and more than the update. For a clean one, close it, rename it
(Renovate does not reopen a closed pull request with the same title), delete
its `renovate/*` branch and start Renovate again (step 4).

## Annex A — The pipeline started by hand

The pipeline the Renovate run reuses, started with a vulnerability record
instead of a pull request: the agent opens its own `remediate/*` pull request.
It is how the Milestone 1 submission was validated (2026-10-27, RHDP *Field
Sourced Content – OpenShift Base*, OpenShift 4.22.18, RHOAI 3.5.2), and the
only path without a Lightwell account:

| | Path A — with Lightwell | Path B — without Lightwell |
|---|---|---|
| Who | You have a Lightwell account | Anyone |
| Application | The Apache CXF demo: the fix is a Lightwell rebuild plus a code change | [`document-intake-service`](target-app.md): the fix is an upstream release plus a code change, all from Maven Central |
| Extra credentials | Lightwell username, password and repository URL | None |

Steps 1 and 2 above apply to both paths, with the Renovate trigger left off; on
path B leave the `LW_*` values empty.

### A.1 The application repository

The agent clones the application, pushes a branch and opens a pull request, so
it needs **a repository you own**: create your own copy from a template. Never
run against the template itself.

| | Path A — with Lightwell | Path B — without Lightwell |
|---|---|---|
| Template | [`lw-apache-cxf-demo-template`](https://github.com/lightwell-remediation/lw-apache-cxf-demo-template) | [`document-intake-service`](https://github.com/lightwell-remediation/document-intake-service) |

```bash
# Path A
gh repo create <you>/<app> --private --template lightwell-remediation/lw-apache-cxf-demo-template
# Path B
gh repo create <you>/<app> --private --template lightwell-remediation/document-intake-service
```

**Automated:** the `provision-app-repo` skill does this step and mints the token for it (`scripts/provision-app-repo.sh <name>`, add `--template document-intake-service` for path B; [ADR-0012](adr/0012-per-deployment-app-repo-and-github-app-token.md)). The commands above are what it runs.

On a **fresh cluster, run it before `make deploy-all` (step 2)** and expect its
last line to be `FAIL  lightwell-github could not be applied`: the script also
tries to write the `lightwell-github` Secret, and the `lightwell-agents`
namespace does not exist yet. That is harmless. `APP_REPO` and `GITHUB_TOKEN`
are already in `secrets/secrets.env`, and `make deploy-all` creates the Secret
from that file. Run it after step 2 instead and it updates the Secret directly.

Note `<you>/<app>`: it is `APP_REPO` in `secrets.env`, and the repository the
GitHub token is scoped to.

After every run, on either path: **never merge** the agent's pull request,
close it, and **delete its `remediate/*` branch**. A full clone fetches
remote branches, so a leftover one gives the next run the answer.

The Developer Hub path has a Spring Boot variant, `--template spring-boot-lw-poc`
(CVE-2024-22257 → `spring-security-core 5.7.11.rhlw-00006`): see
[spring-boot-app.md](spring-boot-app.md).

Neither template contains the answer. The CXF template is published from our
private sample with the answer stripped from every commit
([ADR-0004](adr/0004-demo-repository-ground-truth-isolation.md),
`scripts/sync-demo.sh`); `document-intake-service` never had it
([target-app.md](target-app.md)).

### A.2 The remediation pipeline

Step 2 already deployed it: the `agents-remediation-pipeline` Application
reconciles the Pipeline, its Tasks and the dependency cache, like the rest of
the platform. Check it is there:

```bash
oc get pipelines.tekton.dev remediate -n lightwell-agents
```

`scripts/push-secrets.sh` (MaaS, GitHub, and Lightwell if set) is the
command to run whenever `secrets/secrets.env` changes. `make deploy-all`
already put the Secrets in from the same file, so on a first install it
changes nothing. It is the command to run again
whenever `secrets/secrets.env` changes, such as when switching path below: it
merges what the file sets into the Secrets and leaves other keys alone.

The agent runtime image is already in the cluster too: step 2 built it as
`lightwell-agent-runtime:<version>`. The version is set in one place,
`agents.runtimeImage.version` in `deploy/gitops/bootstrap-infra/values.yaml`,
and ArgoCD hands it to both the image build and the Pipeline. A version is
never reused, so a run always knows which runtime it ran. If the image is
missing (a failed build), `scripts/build-runtime-image.sh` builds it. Why one
Task per phase:
[ADR-0009](adr/0009-tekton-pipeline-orchestration.md); the full guide:
[orchestration.md](orchestration.md).

### A.3 Replay in the cluster

The same six scenarios as step 0, now as PipelineRuns on the cluster. No
session starts and nothing is spent:

```bash
scripts/test-pipeline.sh
```

It checks each run's status and **which tasks were skipped**, because a run
that succeeds having skipped the work looks identical from the status alone.

### A.4 A real remediation started by hand

The run takes the vulnerability record, in OSV format, as a file and mounts
it as a ConfigMap, so it does not depend on any record source being reachable
from the cluster.

**Path A.** The record is the curated OSV file in
[`lightwell/datasets/osv`](../lightwell/datasets/osv). The script mounts that
file as a ConfigMap, so the run does not fetch one: the public record on
osv.dev does not carry the Lightwell rebuild versions in this file. Pass the
file, or its id — an id that names a file in that directory resolves to it:

```bash
scripts/run-remediation.sh lightwell/datasets/osv/GHSA-7mxw-qv85-693m.json --vulnerability CVE-2026-68079
```

`--vulnerability` holds the analysis to that CVE. This file names one
(`CVE-2026-68079`); omit the flag and the script reads the alias.

A Lightwell id that is not a file in the dataset (`RHLW-2026-<hash>`) is
still fetched by the first phase from `LW_OSV_BASE_URL`, with the credentials
from step 1. The agent never sees them.
`scripts/find-lightwell-record.sh CVE-2026-68079` prints the id, and only
record names. The older `x_RHLW-CVE-2026-68079-4.2.2` form no longer exists
on the server (404). The script still accepts that form, but a run with it
fails in `analyze`.

**Path B.** The record is public (osv.dev) and committed here:

```bash
scripts/run-remediation.sh deploy/pipelineruns/osv/GHSA-hfrx-6qgj-fp6c.json
```

The committed file is mounted, so the run needs no network to get it. An id
with no file in `lightwell/datasets/osv` and no path on disk, such as
`GHSA-hfrx-6qgj-fp6c`, is fetched from osv.dev instead, with no credentials.

**The dual-agent run.** The same record, with two candidates and an LLM judge
that selects one, combines both, or rejects, and a pull request only when one
stands ([dual-agent-run.md](dual-agent-run.md)). Validated 2026-12-02 on a fresh
cluster, 17 minutes, candidate a (`claude-sonnet-4-6`) verified and selected over
candidate b (`claude-haiku-4-5`) that did not:

```bash
scripts/run-remediation.sh lightwell/datasets/osv/GHSA-7mxw-qv85-693m.json --vulnerability CVE-2026-68079 --judged \
  --model-a claude-sonnet-4-6 --model-b claude-haiku-4-5 \
  --judge-model claude-sonnet-4-6 --combine-model claude-sonnet-4-6
```

Watch it in the console under **Pipelines** in `lightwell-agents`. The
phases: claim → analyse → baseline → demonstrate → patch and verify (one
bounded retry) → deliver → outcome.

What success looks like:

- The run ends `delivered` and prints the pull request URL.
- The pull request contains the exploit test (red before the change, green
  after), the source change, a `chore(release)` commit that sets the version, and
  a body that says what was proven and what was not. The application's own
  GitHub Action regenerates the SBOM and uploads it to TPA when the pull
  request opens ([orchestration.md](orchestration.md)).
- Path A moves Apache CXF to the Lightwell rebuild; path B moves
  `commons-fileupload` to the release the record names, plus the code change
  that turns its new limit on.
- Cost: about $1 per remediation on `claude-sonnet-4-6`
  ([measurements](measurements/model-comparison-2026-10-19.md)).

**The first run is the slowest.** On the 2026-10-27 validations, path B took
15 minutes against an empty cache and path A 19 minutes right after it; on a
second fresh cluster the same day, 16.5 and 14.7 minutes with the cache
already warmed by an earlier run. An earlier cluster measured 48 minutes cold
against 12 warm on path A, 37 of them Maven resolving the dependency tree into
an empty cache. The cache is a PVC kept across runs and across
`helm uninstall`, so warm it with one run before a demo
([measurements](measurements/pipeline-runs-2026-10-17.md)).

**Several applications on one cluster.** A run names its application with
`--repo owner/repo`; without it, `APP_REPO` from the `lightwell-github` Secret
is used ([ADR-0011](adr/0011-target-repository-run-parameter.md)). Runs
against different applications — both paths, or one advisory that reaches
several applications — can run at the same time; a second run against the
same application is refused by the claim.

Each application can have its own token, scoped to its repository, in the
Secret `lightwell-github-<owner>-<repo>`; the run prints which Secret it took
the token from. With the GitHub App (skill `provision-app-repo`)
`run-remediation.sh --repo` mints it for you. Without the App, create it with
a fine-grained PAT for that repository, read from stdin:

```bash
oc create secret generic lightwell-github-<owner>-<app-a> -n lightwell-agents \
  --from-file=GITHUB_TOKEN=/dev/stdin
```

An application with no Secret of its own uses the token in `lightwell-github`,
which then has to reach it:

```bash
for app in <you>/<app-a> <you>/<app-b>; do
  scripts/run-remediation.sh GHSA-hfrx-6qgj-fp6c --repo "$app" --no-follow
done
```

Each concurrent run is one more agent pod (up to 2 CPU / 6 GiB) and one more
MaaS session; size the parallelism to the cluster and the gateway's limits.

## Limitations of Milestone 1

- **One advisory per Renovate run.** The update can fix several; the pull
  request lists the others as not remediated. Remediating each, proven by its
  own test, is planned in the [ROADMAP](ROADMAP.md).
- **A single agent can be fooled by its own test.** A test can assert the
  defect instead of the contract and every deterministic gate passes. The pull
  request names the test it rests on so a reviewer can read the assertion. The
  answer is the judged mode (two candidates and an LLM judge,
  [dual-agent-run.md](dual-agent-run.md)), `renovateTrigger.mode: judged` or
  `--judged` in Annex A.
- **Runs start from Renovate or by hand**, not from a Lightwell alert. That
  trigger is Milestone 2.
- **No Agent Sandbox / OpenShell yet.** The agent's isolation is the pod plus
  a per-role permission policy ([agent-runtime.md](agent-runtime.md)).
- **Developer Hub needs two GitHub applications before install.** Per cluster, the OAuth app's callback must be changed to its route ([developer-hub.md](developer-hub.md)). The operator and the instance come up with the bootstrap ([ADR-0016](adr/0016-red-hat-developer-hub.md)). Create an OAuth app for sign-in and a GitHub App for organization import, discovery and template publish, and put both in `secrets/secrets.env` before `make secrets`. Add `RHDH_GITHUB_TOKEN`, a long-lived token on the whole organization that the integration uses to read the catalog and publish templates; the agents' `GITHUB_TOKEN` lasts one hour and sees one repository, and a template run with it fails with `401 Unauthorized`. The chart only references `rhdh-github`. The instance loads the catalog location from the chart (domains, systems, groups, users and software templates), caches dynamic plugins on a PersistentVolumeClaim, and Topology and Tekton read this cluster. The catalog entities themselves are not files in the chart.
- **Trusted Profile Analyzer needs a Keycloak and ODF.** The bootstrap
  installs TPA in the same cluster (`platform.tpa`,
  [ADR-0013](adr/0013-trusted-profile-analyzer-in-cluster.md)), signs it in
  against the Keycloak that already runs there and keeps its documents in a
  NooBaa bucket. Set `platform.tpa.keycloak.host` in `deploy/values/local.yaml`
  (preflight prints the Keycloak it finds), or `platform.tpa.enabled: false`
  to run without TPA: the run records that there was nothing to validate
  against and delivers without that section. On path A the importers need
  the `LW_*` values to load the Lightwell records. The same bootstrap installs
  Red Hat Dependency Analytics in that namespace (`platform.rhda`,
  [ADR-0017](adr/0017-dependency-analytics-tpa-front-end.md)). Its route is
  the backend URL for the IDE plugin, so a workstation analyzes against this
  TPA rather than `https://rhda.rhcloud.com`. See
  [dependency-analytics.md](dependency-analytics.md).
- **The Lightwell rebuilds are credentialed.** Without a Lightwell account,
  take Annex A's path B; the replays of step 0 and A.3 work on either path,
  since they use recorded phase outputs and no vulnerability record.

## When something goes wrong

| Symptom | Cause |
|---|---|
| `dh-create-app.sh` says `no Renovate trigger` | The trigger is off in `local.yaml`, or `make secrets` did not run: step 2 |
| A Renovate pull request "has conflicts", only on `sbom.json` | Renovate was dispatched before the first `Generate SBOM` push run landed on `main` (step 4). Close the pull request, rename it, delete its `renovate/*` branch and dispatch again (step 5), or merge `main` into the branch keeping the branch's `sbom.json` |
| A Renovate pull request starts no PipelineRun | The webhook's recent deliveries in the repository settings; the `el-renovate-pr` pod's log names the CEL reason (branch, bot login, fork) |
| `intake` stops: "not installed" | The GitHub App is not installed on that repository |
| `intake` stops on a pull request already remediated | Expected: step 5 |
| `verify` fails resolving dependencies | The Lightwell proxies are not in `maven-public`: set both repository URLs, `make secrets`, then delete Job `nexus-lightwell` so it runs again ([Nexus](nexus.md#troubleshooting)) |
| `LW_OSV_BASE_URL is not set` (Annex A, path A) | Add it to `secrets/secrets.env`, then `scripts/push-secrets.sh lightwell` |
| `analyze` fails with "the run is for CVE-…" | The analysis picked a sibling CVE from the advisory; the gate refused it before anything was spent on a patch. Re-run |
| `demonstrate` (or a later phase) fails with `stopped: api_error` and `Claude's response exceeded the 4096 output token maximum` | The agent tried to write a whole file in one reply, past the cap that keeps each request inside the MaaS gateway's ~60 s window ([agent-runtime.md — Known limitations](agent-runtime.md#known-limitations)). `demonstrate` and `patch` retry this once on their own when the session changed nothing; it was seen in both on 2026-10-27, before those retries existed. If it reaches you, nothing was pushed: re-run |
| `run-agent.sh` rejects a role, or a gate is "not found" | The chart points at an image older than `agent-runtime/` — rebuild, Annex A.2 |
| No Pipelines menu in the console | Since OpenShift Pipelines 1.22 the menu needs the console plugin enabled. The bootstrap enables `pipelines-console-plugin` with a PostSync Job in `platform-openshift-pipelines`; check that Job's log in `openshift-operators`, then reload the console |
| No GitOps (Applications) menu in the console | Same cause. The bootstrap enables `gitops-plugin` with a PostSync Job in `platform-openshift-gitops-console`; check the `gitops-console-plugin-enabler` Job's log in the Argo CD namespace (`openshift-gitops`), then reload the console |
| ArgoCD Application stuck, cluster changes do not stick | It reconciles from git: push, or set `bootstrap.targetRevision` |

More: [deploy/README.md — Things that will bite you](../deploy/README.md#things-that-will-bite-you),
[orchestration.md — Things that cost time to find](orchestration.md#things-that-cost-time-to-find),
[agent-runtime.md — Troubleshooting](agent-runtime.md#troubleshooting).
