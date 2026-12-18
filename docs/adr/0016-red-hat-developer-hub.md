# ADR-0016: Red Hat Developer Hub Is The Portal, Installed As Operator Plus Instance

## Status

Accepted

## Date

2026-12-03

## Layer

Platform

## Context

The portal is where an application is onboarded with a software template and
where the remediation pipelines for that application are visible. The bootstrap
already had a Developer Hub chart, and it was off: one namespace, channel
`fast` (the 1.10 line), operator only, no Backstage instance
([ADR-0006](0006-cluster-bootstrap-topology.md)).

Red Hat Developer Hub 2.1 is installed from the OpenShift catalog. The
documented install is cluster-wide, in the operator-recommended namespace
`rhdh-operator`. A single-namespace install is not supported. The 2.1 line is
channel `fast-2.1`. Channel `fast` still tracks 1.10, and moving from 1.10 to
2.1 is a manual channel change.

The instance is a `Backstage` custom resource. It does not belong in the
operator chart: the operator is cluster-scoped, the instance is one namespace,
and the custom resource cannot sync until the operator has installed the CRD.

## Options Considered

### Option 1: Keep the scaffold

Leave the operator off, on channel `fast`, in `lightwell-developer-hub`,
watching only that namespace.

- **Pros:** Nothing new on a cluster that is already tight on CPU.
- **Cons:** Not 2.1, not cluster-wide, and there is no portal. The product
  does not support that install mode.
- **GA / support status:** The 2.1 procedure rejects a specific-namespace install.

### Option 2: Operator chart and instance chart

Rename the operator chart to `rhdh-operator`. Install channel `fast-2.1` in
namespace `rhdh-operator`, OperatorGroup with an empty spec so it watches every
namespace. Deploy the instance from a second chart, `rhdh`, as a `Backstage`
custom resource in `rhdh-idp`. Two Argo CD Applications, the instance one wave
after the operator.

- **Pros:** Matches the 2.1 install procedure. The instance can be turned off
  without uninstalling the operator, and the other way around. The CRD is
  present before the custom resource is applied.
- **Cons:** Two more Applications, and the instance asks for CPU, memory and a
  database volume. Guest sign-in is what the current instance manifests do;
  an identity provider is still not chosen.
- **GA / support status:** Red Hat Developer Hub 2.1. The procedure lists
  OpenShift 4.18 to 4.21. This project's clusters are 4.21 and 4.22; the 4.22
  catalog used here offers `fast-2.1` as `rhdh-operator.v2.1.0`.

### Option 3: The upstream Backstage Helm chart

Install Developer Hub with the upstream chart instead of the Operator.

- **Pros:** One chart, no CRD wait.
- **Cons:** The 2.1 documentation for OpenShift is the Operator. A second
  install path would drift from the product's update channel.
- **GA / support status:** The supported OpenShift install is the Operator.

## Decision

Option 2. The operator is `deploy/gitops/deployments/platform/rhdh-operator`,
cluster-wide, namespace `rhdh-operator`, channel `fast-2.1`. The instance is
`deploy/gitops/deployments/platform/rhdh`, namespace `rhdh-idp`. Argo CD
Applications `platform-rhdh-operator` (wave 5) and `platform-rhdh` (wave 6).
Both are on in the default values. This supersedes the Developer Hub row of
ADR-0006 (channel `fast`, disabled, single namespace).

The backend secret stays a placeholder in git. A real value is not rendered
into the Application spec ([ADR-0007](0007-in-cluster-credential-delivery.md)).

## Consequences

### Positive

- The portal is part of the bootstrap instead of a chart that never syncs
- The install matches the 2.1 procedure: recommended namespace, all namespaces, the 2.1 channel
- The instance chart is the Backstage resource, the config it mounts, and a read-only identity for this cluster

### Negative

- Two GitHub applications are required before install: an OAuth app for sign-in and a GitHub App for organization import, discovery and publish. Their values stay in `secrets.env`
- The instance loads a catalog location and caches dynamic plugins on a volume. The entities at that location are not resources in the chart. Topology and Tekton read this cluster
- The instance still allows a guest session and sets `NODE_TLS_REJECT_UNAUTHORIZED=0`, which the original instance manifests contained
- The 2.1 procedure's stated OpenShift range stops at 4.21

## Version Pinning

| Component | Pinned version | Where enforced |
|---|---|---|
| Developer Hub operator | channel `fast-2.1` (catalog CSV `rhdh-operator.v2.1.0`) | `platform.rhdhOperator.channel` |

Empty `startingCSV` tracks the channel. Pin it for a reproducible event.

## Demo Impact

The portal is the front door: an application is onboarded with a software
template, and the pipelines for that application are what the audience watches.
The install is what makes that door exist. The instance is configured to
discover GitHub, publish templates and read this cluster's pipelines. The
software template and the catalog annotations are the next content on the
instance, not a second product.

## Validation

**2026-12-03.** Charts render with `helm template` and `helm lint`. On
`cluster-685zm` (OpenShift 4.22.22) the catalog offers package `rhdh`, channel
`fast-2.1`, current CSV `rhdh-operator.v2.1.0`.

**2026-12-04.** Sign-in uses a GitHub OAuth application. Organization import,
repository discovery and template publish use a second GitHub App. Both are
created before install. `make secrets` writes them to `rhdh-github`; the chart
only names that Secret. The initial catalog is the location in the chart
values. Dynamic plugins are cached on a PersistentVolumeClaim. Topology and
Tekton read this cluster.

**2026-12-18.** Installed from `main` on `cluster-7t7sb` (OpenShift 4.22.25,
`rhdh-operator.v2.1.0`, channel `fast-2.1`). The first sync never finished: the
plugin cache claim was wave 1 and the `Backstage` resource wave 2, and with a
`WaitForFirstConsumer` StorageClass the claim stays `Pending` until a pod mounts
it (fixed by moving the claim to wave 2, PR #13). After that the route answered
and an application was created from the Apache CXF template, which published its
repository with `GITHUB_TOKEN`. The GitHub App block of the app config is still
commented out, so publishing uses a classic token with `repo` and `workflow`. How
to onboard: [developer-hub-onboarding.md](../developer-hub-onboarding.md).

## Related Decisions

- [ADR-0006: Cluster Bootstrap Topology](./0006-cluster-bootstrap-topology.md) — supersedes its Developer Hub row
- [ADR-0007: In-cluster Credential Delivery](./0007-in-cluster-credential-delivery.md)
- Behavior: [`developer-hub.spec.md`](../../specs/devsecops/developer-hub.spec.md)

## References

- [Install the Operator (Red Hat Developer Hub 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/install-proc_install_the_operator_for_install)
- [Deploy a custom configuration using the Operator (Red Hat Developer Hub 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/configure-proc_use_the_rhdh_operator_to_run_rhdh_with_your_custom_configuration)
- [Install dynamic plugins with the Operator (Red Hat Developer Hub 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/extend-con_install_with_operator)
- [Enable GitHub authentication (Red Hat Developer Hub 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/get_started-proc_enable_authentication_with_github)
- [Import users and groups from GitHub (Red Hat Developer Hub 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/get_started-proc_import_users_and_groups_from_github)
