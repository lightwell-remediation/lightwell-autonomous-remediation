# Red Hat Developer Hub instance

One `Backstage` custom resource in `rhdh-idp`. The operator that serves the CRD
is [`../rhdh-operator`](../rhdh-operator). Decision:
[ADR-0016](../../../../../docs/adr/0016-red-hat-developer-hub.md). Behavior:
[`developer-hub.spec.md`](../../../../../specs/devsecops/developer-hub.spec.md).

| Resource | Name | Role |
|---|---|---|
| ConfigMap | `rhdh-app-config` | Title, GitHub sign-in, catalog, this cluster |
| ConfigMap | `rhdh-dynamic-plugins` | GitHub sign-in, discovery and publish, Kubernetes, Topology, Tekton |
| PersistentVolumeClaim | `dynamic-plugins-root` | Cache for dynamic plugins, so a restart does not reinstall them |
| Secret | `rhdh-secrets` | `BACKEND_SECRET`, random, created by `make secrets`. Not in the chart |
| ServiceAccount | `rhdh` | Read-only identity for this cluster |
| Secret | `rhdh-k8s-token` | Token for that service account. The API fills it in |
| ClusterRole | `rhdh-reader` | Pods, routes, Tekton pipeline runs, and the other reads the plugins make |
| Backstage | `developer-hub` | `rhdh.redhat.com/v1alpha5`, local database, route enabled |
| ConsoleLink | `red-hat-developer-hub` | Application launcher entry, when `clusterDomain` is set |

`BACKEND_SECRET` signs the backend's service-to-service tokens, and
`backend.auth.externalAccess` (type `legacy`) accepts a token signed with it, so
it must not be a known value. `make secrets` creates `rhdh-secrets` with 32
random bytes (base64url, which is how Backstage reads it) when it is missing or
still `CHANGE_ME`, and never rotates a good one
([ADR-0007](../../../../../docs/adr/0007-in-cluster-credential-delivery.md)).

On a cluster installed before this change, Argo CD prunes the chart's old
`rhdh-secrets` when it syncs: run `make secrets` right after, and Developer Hub
picks up the new value on its next restart.

## GitHub

Two GitHub applications are required before this chart is installed. Create
them first, put the values in `secrets/secrets.env`, and run `make secrets`.
The chart names the secret `rhdh-github` and does not contain the values
([ADR-0007](../../../../../docs/adr/0007-in-cluster-credential-delivery.md)).
The instance stays unready until that secret exists.

| Application | What it does | Variables |
|---|---|---|
| OAuth app | Authentication | `GITHUB_APP_CLIENT_ID_AUTH`, `GITHUB_APP_CLIENT_SECRET_AUTH` |
| GitHub App | Organization import, repository discovery, template publish | `GITHUB_APP_APP_ID_INTEGRATION`, `GITHUB_APP_CLIENT_ID_INTEGRATION`, `GITHUB_APP_CLIENT_SECRET_INTEGRATION`, `GITHUB_APP_PRIVATE_KEY` |

The integration reads the catalog and publishes templates with the
`GITHUB_TOKEN` key of `rhdh-github`, which `make secrets` fills from
`RHDH_GITHUB_TOKEN`: a long-lived token on the whole organization. It is not
the agents' `GITHUB_TOKEN`, a one-hour token for one repository
([ADR-0012](../../../../../docs/adr/0012-per-deployment-app-repo-and-github-app-token.md)):
with it, a template fails with `401 Unauthorized` on
`commits/main/status` once it expires. Quote the private key in
`secrets.env` so its newlines survive `source`.

Organization import reads `github.organization` (default
`lightwell-remediation`) on the schedule in `github.schedule`.

## Catalog and plugin cache

`catalog.location` is loaded at startup. The default registers the domains,
systems, groups, users and software templates in
`lightwell-remediation/rhdh-catalog`. Those entities are not files in this
chart.

`pluginsCache` is a ReadWriteOnce claim mounted over the operator volume
`dynamic-plugins-root`.

## This cluster

The Kubernetes plugin uses cluster name `openshift` and
`https://kubernetes.default.svc`, and the `token` key of `rhdh-k8s-token`.
It checks the API certificate with
`/var/run/secrets/kubernetes.io/serviceaccount/ca.crt`. The operator profile
sets `automountServiceAccountToken: false`, which leaves that file missing
and the plugin fails with `ENOENT` before it ever calls the API. The chart
turns automount back on so the file is there. The token the plugin sends is
still the one from `rhdh-k8s-token`. Topology and Tekton
read that connection.
Routes and Tekton `pipelines`, `pipelineruns` and `taskruns` are declared as
custom resources, and `rhdh-reader` grants the matching reads.

An application shows its workloads and pipeline runs when its
`catalog-info.yaml` carries `backstage.io/kubernetes-id` or
`backstage.io/kubernetes-namespace`. `backstage.io/kubernetes-label-selector`
further restricts that query. Those annotations are catalog content, not a
resource in this chart. `rhdh-reader` is a ClusterRole, so the reads are not
limited to the `rhdh-idp` namespace. The objects still have to carry the
selector: the smoke pipeline is labeled `app.kubernetes.io/part-of=lightwell`,
and the remediation pipeline is labeled
`app.kubernetes.io/part-of=lightwell-remediation`. The software template
itself is not in this chart either.

## Console

When the bootstrap passes `cluster.domain`, the chart adds a `ConsoleLink` in
the application launcher section `OpenShift Self Managed Services`. The link
is the route the operator creates, `backstage-<instance>-<namespace>.<domain>`.
The icon is the same PNG as the `icon` field of this chart and of the operator
chart.

Turn the instance off with `platform.rhdh.enabled: false`.

## References

- [Share credentials with GitHub (RHDH 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/get_started-proc_share_secrets_with_github)
- [Enable authentication with GitHub (RHDH 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/get_started-proc_enable_authentication_with_github)
- [Import users and groups from GitHub (RHDH 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/get_started-proc_import_users_and_groups_from_github)
- [Enable GitHub repository discovery (RHDH 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/develop-proc_enable_github_repository_discovery)
- [GA plugins (RHDH 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/extend-ref_ga_plugins)
- [Community plugins, Tekton 4.0.5 (RHDH 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/extend-ref_community_supported_plugins)
- [Enable the Tekton plugin (RHDH 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/integrate-proc_enable_the_tekton_plugin)
- [Topology (RHDH 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/integrate-con_visualize_kubernetes_workloads_and_pod_health_with_topology)
