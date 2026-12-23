# Cluster bootstrap

Takes a plain OpenShift cluster to one that can run remediation agents. GitOps
reconciles the platform, the Makefile does the three things GitOps cannot own.

- What the cluster has to provide: [`cluster-bootstrap.spec.md`](../specs/platform/cluster-bootstrap.spec.md)
- Why it is built like this: [ADR-0006](../docs/adr/0006-cluster-bootstrap-topology.md),
  [ADR-0007](../docs/adr/0007-in-cluster-credential-delivery.md),
  [ADR-0008](../docs/adr/0008-agent-runtime-image-delivery.md),
  [ADR-0019](../docs/adr/0019-nexus-lightwell-maven-front-end.md)

## What gets installed

| Component | Why |
|---|---|
| OpenShift GitOps | Reconciles everything below from this repo |
| OpenShift Pipelines | Phase 3 needs it, and the smoke pipeline proves the cluster works |
| RHOAI 3.5 | Dashboard, MLflow, workbenches, pipelines, KServe, TrustyAI, model registry, OGX, Ray, training operator, Feast. A component is on unless it cannot work here |
| RHOAI dashboard flags | `OdhDashboardConfig` with 29 features on and 31 sections visible. The operator creates that singleton nearly empty, so most of the console stays hidden without this |
| CPU hardware profile | RHOAI 3.x will not start a workbench or a model server without one |
| MLflow | sqlite plus a 20Gi PVC. Not wired yet, it is the Phase 4.5 target |
| `lightwell-agents` namespace | ServiceAccount, container budget, credentials, builds and runs |
| Agent runtime image | Two chained BuildConfigs into the internal registry |
| Smoke pipeline | Two agent shaped tasks in parallel, plus a MaaS credential check |
| Trusted Profile Analyzer | `trusted-profile-analyzer` namespace: operator (`stable-v3`), PostgreSQL, a NooBaa bucket, the `trustify` realm in the cluster's Keycloak and the instance with the Lightwell OSV importers ([ADR-0013](../docs/adr/0013-trusted-profile-analyzer-in-cluster.md)). Needs `platform.tpa.keycloak.host`, about 1.2 CPU and 5 GiB, see [its README](gitops/deployments/platform/tpa/README.md) |
| Red Hat Dependency Analytics | Same namespace, wave 4, after TPA ([ADR-0017](../docs/adr/0017-dependency-analytics-tpa-front-end.md)). The IDE plugin's backend URL is the `rhda-backend` route. The backend calls TPA with the `cli` client. See [the guide](../docs/dependency-analytics.md) and [the chart](gitops/deployments/platform/rhda/README.md) |
| Red Hat Developer Hub | Operator in `rhdh-operator`, cluster-wide, channel `fast-2.1` ([ADR-0016](../docs/adr/0016-red-hat-developer-hub.md)). The instance is a Backstage CR in `rhdh-idp`. See [the operator chart](gitops/deployments/platform/rhdh-operator/README.md) and [the instance chart](gitops/deployments/platform/rhdh/README.md) |
| Nexus | Wave 7, namespace `nexus`. The CoP chart `sonatype-nexus` 1.1.12, with its default repositories and administrative user ([ADR-0019](../docs/adr/0019-nexus-lightwell-maven-front-end.md)). Values only: [`platform/nexus`](gitops/deployments/platform/nexus/values.yaml). See [the guide](../docs/nexus.md) |
| Nexus Lightwell registration | Wave 8, same namespace, after `nexus-setup` has completed. Registers the validated and remediated Maven proxies, puts them first in `maven-public`, and adds a Nexus entry to the console application menu. Chart: [`platform/nexus-lightwell`](gitops/deployments/platform/nexus-lightwell/) |

Three RHOAI components stay off, each for a reason written next to it in
[`openshift-ai/values.yaml`](gitops/deployments/platform/openshift-ai/values.yaml):

| Off | Why |
|---|---|
| `kueue` | `Managed` is no longer accepted in 3.5, the webhook denies the whole DSC. Kueue moved to the standalone Red Hat build of Kueue and the DSC only integrates with it, so it wants `Unmanaged` plus `kueue-operator`. Nothing here queues batch work. The dashboard hides the tile to match |
| `trainer` | Kubeflow Trainer v2 needs the JobSet operator, which is not in this cluster catalog. `trainingoperator`, the v1 it replaces, is on |
| `aigateway` | Serves the `maas.opendatahub.io` CRs, and the platform under them (Kuadrant, Authorino, `maas-api`) is installed by the MaaS guide, not by the DSC. We consume an external MaaS instead |

With KServe on, the DSC also reports `KserveLLMInferenceServiceDependencies` as
`PreConditionFailed`, "Red Hat Connectivity Link not installed". KServe itself is
Ready and it does not count against `ComponentsReady`. Install `rhcl-operator`
if anyone wants llm-d style serving here.

## Prerequisites

- OpenShift 4.19 or newer, cluster admin, `oc` and `helm` 3
- A default StorageClass, the image registry Managed with real storage, and the
  `Build` and `ImageRegistry` capabilities enabled
- OpenShift Data Foundation with a CephFS class (ReadWriteMany for the
  dependency cache and the candidates volume) and NooBaa (TPA's bucket).
  Required: preflight fails without either, see
  [replicate.md — Bootstrap the cluster](../docs/replicate.md#3-bootstrap-the-cluster)
- Egress from build pods to GitHub, npm and the Red Hat registries
- `secrets/secrets.env` filled in, see the `secrets-setup` skill

`make preflight` checks all of it and names what is missing, including whether
the operator channels exist in the cluster catalog.

## Install

```bash
cd deploy
make preflight      # read only, tells you which preset matches this cluster
make deploy-all     # preflight + gitops + secrets + deploy, then waits
make build-image    # usually has nothing to start, the chain fires itself
make validate
make tpa-dataset-load  # required: after TPA is Available, zip osv+cve and upload
make tpa-load          # path A: Lightwell records into TPA (TC-7303, docs/workarounds.md)
make tpa-onboard       # baseline of the application in TPA, once per application
```

`make deploy-all` is re-runnable. If it stops halfway, run it again.

ArgoCD reconciles from git, not from your laptop, so a change that is not pushed
does not exist for the cluster. While a branch is in review, point at it:

```yaml
# deploy/values/local.yaml, gitignored
bootstrap:
  targetRevision: feat/roberto/cluster-bootstrap
cluster:
  domain: apps.cluster-xxxxx.dyn.redhatworkshops.io   # oc get ingresses.config cluster -o jsonpath='{.spec.domain}'
platform:
  tpa:
    keycloak:                       # the Keycloak TPA signs in against; `make preflight` prints it
      namespace: keycloak
      crName: keycloak              # oc get keycloak -A
      host: sso.apps.cluster-xxxxx.dyn.redhatworkshops.io   # no scheme. Or platform.tpa.enabled: false
```

`cluster.domain` and `platform.tpa.keycloak.host` are needed on every cluster
(`targetRevision` only to follow a branch, `main` by default). Create the file
before `make deploy-all`.

### Cluster presets

| Preset | When |
|---|---|
| `values/cluster-plain.yaml` | Default. We install the platform |
| `values/cluster-rhoai-existing.yaml` | RHOAI is already there and owned by other automation, we only add what is missing |

```bash
make deploy PRESET=values/cluster-rhoai-existing.yaml
```

## What is not GitOps, and why

| Step | Reason |
|---|---|
| `make gitops` | It installs the reconciler. It cannot reconcile itself into existence |
| `make secrets` | Nothing secret goes in git or into an Application spec |
| the smoke PipelineRun, and every remediation run | One shot and immutable, so under GitOps it is permanent drift. The remediation Pipeline itself is reconciled (`agents-remediation-pipeline`) |

Everything else is reconciled. Delete a Deployment and it comes back.

## Credentials

`make secrets` reads `../secrets/secrets.env` and applies the Secrets below.
Same variable names as the local runtime, so `run-agent.sh` behaves the same on
a laptop and in a pod. It prints no values and writes nothing to git.

| Secret | Namespace | Used by |
|---|---|---|
| `lightwell-maas` | `lightwell-agents` | the agent session |
| `lightwell-github` | `lightwell-agents` | clone, push and the pull request |
| `rhdh-github` | `rhdh-idp` | Developer Hub sign-in (`GITHUB_APP_CLIENT_ID_AUTH`, `GITHUB_APP_CLIENT_SECRET_AUTH`), organization import and publish (`GITHUB_APP_APP_ID_INTEGRATION`, `GITHUB_APP_CLIENT_ID_INTEGRATION`, `GITHUB_APP_CLIENT_SECRET_INTEGRATION`, `GITHUB_APP_PRIVATE_KEY`), plus `GITHUB_TOKEN`. Both GitHub applications are created before install. The script creates the namespace when they are set |
| `lightwell-git-source` | `lightwell-agents` | the image build, while this repo is private |
| `lightwell-repo` | `openshift-gitops` | ArgoCD read access, while this repo is private |
| `lightwell-lightwell` | `lightwell-agents` | `LW_OSV_BASE_URL` only, when set, for `run-remediation.sh` to turn a Lightwell id into a URL. No Lightwell credential: the pipeline resolves Maven through Nexus (ConfigMap `lightwell-maven-settings`, ADR-0019) |
| `nexus-lightwell` | `nexus` | the registration job only. Username and password. Written when `LW_USERNAME`, `LW_PASSWORD`, `LW_MAVEN_REPO_URL` and `LW_MAVEN_VALIDATED_REPO_URL` are all set. The chart names the Secret and does not render it |
| `rhda-backend-postgresql` | `trusted-profile-analyzer` | Dependency Analytics database. Generated when TPA is in-cluster. The backend also reads `oidc-cli` and ConfigMap `ingress-ca`, which the same run copies from the ingress CA |

The same run writes ConfigMap `nexus-lightwell-repos` in `nexus`, keys
`validated` and `remediated`. Those are repository URLs, not credentials, and
the chart does not render them either. Without `LW_MAVEN_VALIDATED_REPO_URL`
the script skips both Nexus objects, and the pipeline cannot resolve a
Lightwell rebuild.

The two `git-source` and `repo` Secrets go away when the repository becomes
public in Phase 4.

## Validation

`make validate` is the gate, not the ArgoCD UI. ArgoCD calls a Subscription
healthy before the operator works, and a DataScienceCluster healthy the moment
the object exists.

It checks the Applications, the operator CSVs, the DSC conditions this project
depends on, MLflow, the namespace, the Secrets and the image, then runs the
smoke pipeline. A hello-world would only prove Tekton is alive. What actually
breaks later is the image, the scheduling, the storage and the credentials, so
the smoke pipeline runs the real image under a random UID, with a per run PVC,
and checks the gateway answers with the pinned model.

## Capacity

No GPU. Measured on the validation cluster, which went from 10.9 CPU and 37.8
GiB of requests to 18.1 CPU and 48.4 GiB after the bootstrap:

| Workload | CPU requests | Memory requests |
|---|---|---|
| OpenShift GitOps | 1.0 | 2.5 GiB |
| OpenShift Pipelines | 0.8 | 1.5 GiB |
| RHOAI operator plus the DSC above | 4.0 | 8 GiB |
| MLflow | 0.5 | 1 GiB, plus a 20Gi PVC |
| Agent session, times two in parallel | 2 x 0.5 (limit 2) | 2 x 1 GiB (limit 4) |
| Image build, while it runs | 1 | 2 GiB |
| Developer Hub, on by default | 1.5 | 5 GiB, plus a 10Gi PVC |

Measured end to end on the validation cluster: 10.9 CPU and 37.8 GiB of
requests before, 20.5 CPU and 51.7 GiB after, so the whole bootstrap costs about
9.6 CPU and 14 GiB. Turning the RHOAI components on is roughly 2.4 CPU of that.

16 CPU and 48 GiB of allocatable capacity is the floor, 32 and 128 is
comfortable. The validation cluster is a single node with 32 and 124.

Storage: a default StorageClass, and an image registry that is Managed with
storage behind it. The dependency cache asks for ReadWriteMany on
`ocs-external-storagecluster-cephfs`, the CephFS class of an RHDP cluster; the
default RBD class cannot do RWX. `make preflight` checks all three. With
internal ODF (AWS) the class is `ocs-storagecluster-cephfs`: set it for
`cache` and `candidates` under `agents.remediationPipeline.values` in
`deploy/values/local.yaml`. A cluster without ODF is not supported.

Two sessions at a time is a documented budget, not a hard cap. The namespace
has a LimitRange with defaults and a ceiling, and no ResourceQuota: a quota that
fails a build at the wrong moment is worse than an over-subscribed node. Change
`agents.concurrency` to move the number, it drives both the ceiling and how many
parallel tasks `make validate` runs.

## Layout

```
deploy/
├── Makefile                  # the entry points
├── bootstrap/                # pre GitOps, applied with oc apply -k
│   ├── gitops-operator/      # Subscription
│   └── argocd-instance/      # cluster-admin binding plus two patches
├── gitops/
│   ├── bootstrap-infra/      # app of apps parent, one Application per component
│   └── deployments/
│       ├── platform/         # openshift-ai-operator, openshift-ai, openshift-pipelines, mlflow, rhdh-operator, rhdh, nexus, nexus-lightwell
│       └── agents/           # agent-workspace, agent-runtime-image, smoke
├── scripts/                  # preflight, install-gitops, setup-secrets, build-image, validate
└── values/                   # the two presets plus local.example.yaml
```

Same shape as `rhai-features-workshop/automation/gitops`, minus the per user
ApplicationSets, which this project has no use for. `bootstrap.pathPrefix` means
the tree can move without touching every Application.

## Sync waves

| Wave | Component |
|---|---|
| -5 | RHOAI operator, Pipelines operator, in-cluster MaaS infrastructure (`platform.maas`, off by default) |
| -4 | DataScienceCluster |
| -1 | RHOAI dashboard flags |
| 0 | MLflow, CPU hardware profile, agent namespace |
| 1 | Image builds |
| 2 | Smoke pipeline, remediation pipeline |
| 3 | Trusted Profile Analyzer |
| 4 | Dependency Analytics, in-cluster MaaS models (`platform.maas`, off by default) |
| 5 | Red Hat Developer Hub operator |
| 6 | Red Hat Developer Hub instance |
| 7 | Nexus. The chart's `nexus-setup` job is part of this Application, so Healthy means the default repositories exist |
| 8 | Lightwell registration. Starts only after wave 7 is Healthy |

Waves order the apply, not readiness, so the first sync shows transient failures
while CRDs appear. Applications retry with backoff, `make deploy-all` waits for
what the next step needs, and `make validate` is where you look.

## Day to day

```bash
make status                 # applications and the agent namespace
make argocd                 # URL, user and password
make lint && make template  # no cluster needed, what CI runs
make build-image FORCE=1    # rebuild after bumping a pin (and the runtime version)
make clean-runs             # delete old PipelineRuns and their PVCs
make undeploy               # remove the app of apps, keep the operators
```

## Things that will bite you

| Symptom | Cause |
|---|---|
| Every Application says `Repository not found` | ArgoCD has no credential for a private repo. Run `make secrets` |
| Applications sync but the path does not exist | `targetRevision` points at a branch that is not pushed |
| `platform-mlflow` is `OutOfSync / Missing` for a few minutes | The MLflow CRD arrives with the DSC. It settles on its own |
| DataScienceCluster is `Degraded` right after install | Dashboard pods still starting. Give it two or three minutes |
| The runtime build fails on clone | No `lightwell-git-source`, so `make secrets` was skipped or `GITHUB_TOKEN` is empty |
| A model error inside a session that validate passed | The key resolves the pinned model only. Re-run `make validate`, the `maas` task checks it |
| An Application is `Synced` and `Healthy` but the cluster does not have what the chart says | With `ServerSideApply` the comparison is a server dry run, so a webhook that denies the real apply denies the dry run too and ArgoCD sees no drift. `make validate` reads the sync operation phase for exactly this. Look at `.status.operationState.syncResult.resources` |
| A fix is pushed and ArgoCD keeps failing on the old revision | A rejected apply leaves the operation `Running` and retrying, and no new sync starts until it ends. Terminate it: `oc patch app <name> -n openshift-gitops --type merge -p '{"operation":null}'` |
| `oc get pipeline` says the smoke Pipeline is missing | It is not. RHOAI's `aipipelines` component brings `pipelines.kubeflow.org`, which also serves `pipelines`, so the short name stops meaning Tekton. Use `oc get pipelines.tekton.dev` |
