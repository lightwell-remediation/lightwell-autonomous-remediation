# Developer Hub Specification

## Purpose

Red Hat Developer Hub is the internal developer portal. An application is
onboarded there with a software template, and the remediation pipelines that
ran for that application are visible from it.

This spec covers how the portal is installed on the cluster and what that
portal is for. The operator and the instance are two charts and two Argo CD
Applications. The instance signs users in with GitHub, imports the configured
organization, loads the catalog location named in the chart, and reads this
cluster. The entities at that location are not files in the chart.

## Requirements

### Requirement: Operator From The OpenShift Catalog

The system SHALL install the Red Hat Developer Hub Operator from the OpenShift
catalog, on the 2.1 line.

The operator SHALL be installed cluster-wide. A single-namespace install is not
a supported mode of this operator.

The operator SHALL run in the namespace `rhdh-operator`.

The chart that installs it SHALL be `deploy/gitops/deployments/platform/rhdh-operator`.

#### Scenario: Operator Subscription

- GIVEN a cluster whose catalog offers the `rhdh` package on channel `fast-2.1`
- WHEN the operator Application is synced
- THEN a Subscription named `rhdh` exists in the namespace `rhdh-operator`
- AND its channel is `fast-2.1`
- AND its OperatorGroup does not list a target namespace

#### Scenario: Catalog Has No 2.1 Channel

- GIVEN a cluster catalog that does not offer channel `fast-2.1` for package `rhdh`
- WHEN preflight runs
- THEN it fails and names the Red Hat Developer Hub channel

### Requirement: One Instance From The Backstage Custom Resource

The system SHALL deploy one Developer Hub instance with the Backstage custom
resource, API `rhdh.redhat.com/v1alpha5`.

The instance SHALL run in the namespace `rhdh-idp`.

The chart that deploys it SHALL be `deploy/gitops/deployments/platform/rhdh`.

The instance SHALL mount an application config, a dynamic-plugins config and a
backend secret, and SHALL expose a route. The chart SHALL NOT contain the
backend secret: `make secrets` SHALL create it with a random value, and SHALL
replace the placeholder `CHANGE_ME` but never rotate another value.

The instance SHALL sign users in with the GitHub OAuth application. A guest
session MAY remain available.

#### Scenario: Instance Reconciled

- GIVEN the operator's CSV is Succeeded
- WHEN the instance Application is synced
- THEN a Backstage resource named `developer-hub` exists in the namespace `rhdh-idp`
- AND it references the config map `rhdh-app-config`, the config map `rhdh-dynamic-plugins` and the secret `rhdh-secrets`
- AND its route is enabled

#### Scenario: No Credential In The Chart

- GIVEN the instance chart rendered from the committed values
- WHEN its resources are listed
- THEN no Secret named `rhdh-secrets` is among them
- AND `make secrets` creates it with a random `BACKEND_SECRET` that is not `CHANGE_ME`

### Requirement: Two Argo CD Applications

The bootstrap SHALL register the operator chart and the instance chart as two
Argo CD Applications. The instance Application SHALL be ordered after the
operator Application, so the Backstage custom resource definition exists first.

#### Scenario: App Of Apps

- GIVEN the bootstrap chart rendered with the default values
- WHEN its Applications are listed
- THEN one Application points at `platform/rhdh-operator` and destination namespace `rhdh-operator`
- AND another Application points at `platform/rhdh` and destination namespace `rhdh-idp`
- AND the instance Application is a later sync wave than the operator Application
- AND the instance Application sets `clusterDomain` from `cluster.domain`

#### Scenario: Application Launcher

- GIVEN the instance chart rendered with `clusterDomain` `apps.example.com`
- WHEN its console link is read
- THEN a ConsoleLink named `red-hat-developer-hub` is in the section `OpenShift Self Managed Services`
- AND its address is `https://backstage-developer-hub-rhdh-idp.apps.example.com`
- AND its icon is the PNG in the chart `icon` field

### Requirement: Two GitHub Applications

Before the instance is installed, two GitHub applications SHALL exist.

An OAuth application SHALL supply sign-in. Its client id and client secret
SHALL be `GITHUB_APP_CLIENT_ID_AUTH` and `GITHUB_APP_CLIENT_SECRET_AUTH`.

A GitHub App SHALL supply organization import, repository discovery and
software-template publish. Its id, client id, client secret and private key
SHALL be `GITHUB_APP_APP_ID_INTEGRATION`, `GITHUB_APP_CLIENT_ID_INTEGRATION`,
`GITHUB_APP_CLIENT_SECRET_INTEGRATION` and `GITHUB_APP_PRIVATE_KEY`.

`make secrets` SHALL write those keys, and `GITHUB_TOKEN`, to the secret
`rhdh-github` in `rhdh-idp`. The chart SHALL reference that secret and SHALL
NOT contain the values.

#### Scenario: Sign-In And Integration Configured

- GIVEN the instance chart rendered from the committed values
- WHEN the app config is read
- THEN the GitHub auth provider reads `${GITHUB_APP_CLIENT_ID_AUTH}` and `${GITHUB_APP_CLIENT_SECRET_AUTH}`
- AND the GitHub integration reads `${GITHUB_APP_APP_ID_INTEGRATION}`, `${GITHUB_APP_CLIENT_ID_INTEGRATION}`, `${GITHUB_APP_CLIENT_SECRET_INTEGRATION}` and `${GITHUB_APP_PRIVATE_KEY}`
- AND the organization and its schedule come from the chart values
- AND the Backstage resource injects the secret `rhdh-github`

#### Scenario: Credentials Stay Out Of The Chart

- GIVEN the instance chart rendered from the committed values
- WHEN its manifests are read
- THEN none of them contains a GitHub client secret, a private key or a token

#### Scenario: Credentials Delivered

- GIVEN `secrets.env` has the two applications and a `GITHUB_TOKEN`, none of them `CHANGE_ME`
- WHEN `make secrets` runs
- THEN a secret named `rhdh-github` in `rhdh-idp` has those keys

### Requirement: GitHub Discovery And The Initial Catalog

The instance SHALL import users and groups from the GitHub organization named
in the chart.

The instance SHALL load the catalog location named in the chart. That location
registers the portal's domains, systems, groups, users and software templates.

The instance SHALL be able to publish software template output to GitHub.

#### Scenario: Catalog Location

- GIVEN the instance chart rendered from the committed values
- WHEN the app config is read
- THEN it loads `https://github.com/lightwell-remediation/rhdh-catalog/blob/main/catalog-info.yaml`
- AND the GitHub organization provider lists `lightwell-remediation`

### Requirement: This Cluster's Workloads And Pipelines

The instance SHALL read workloads, OpenShift routes and Tekton pipeline runs
from the cluster it runs on.

The identity used for that read SHALL be a service account in `rhdh-idp` with
read-only access to those resources.

#### Scenario: Same Cluster

- GIVEN the instance chart rendered from the committed values
- WHEN the app config is read
- THEN the Kubernetes cluster name is `openshift` and its URL is `https://kubernetes.default.svc`
- AND its auth provider is `serviceAccount`
- AND it verifies the cluster API certificate with the in-cluster CA file
- AND the Backstage pod sets `automountServiceAccountToken: true`, so that CA file is mounted
- AND its custom resources include `route.openshift.io` routes and `tekton.dev` pipelines, pipelineruns and taskruns
- AND the Kubernetes, Topology and Tekton plugins are enabled

#### Scenario: Plugin Cache

- GIVEN the instance chart rendered from the committed values
- WHEN its volumes are read
- THEN a PersistentVolumeClaim named `dynamic-plugins-root` requests 5Gi
- AND the Backstage deployment mounts that claim as `dynamic-plugins-root`

#### Scenario: Read-Only Identity

- GIVEN the instance chart rendered from the committed values
- WHEN its RBAC is read
- THEN a ServiceAccount named `rhdh` exists in `rhdh-idp`
- AND a ClusterRole grants `get`, `list` and `watch` on pods, routes and `tekton.dev` pipelineruns
- AND a ClusterRoleBinding grants that role to the ServiceAccount `rhdh`, including namespaces other than `rhdh-idp`

### Requirement: Applications And Their Pipelines

The portal SHALL be the place an application is onboarded with a software
template.

The portal SHALL show the remediation pipelines that ran for that application.
An application is visible there when its `catalog-info.yaml` names the
workloads with `backstage.io/kubernetes-id` or
`backstage.io/kubernetes-namespace`.

#### Scenario: Onboarded Application

- GIVEN the Developer Hub route answers
- AND the application repository contains a `catalog-info.yaml` with a Kubernetes annotation
- WHEN discovery has imported that entity
- THEN the application appears in the catalog
- AND the remediation pipelines for that application are visible from it

## Design Decisions

- Install topology, version line and the two charts: see [ADR-0016](../../docs/adr/0016-red-hat-developer-hub.md)
- The operator is one more component of the bootstrap: see [ADR-0006](../../docs/adr/0006-cluster-bootstrap-topology.md)
- The backend secret and the GitHub applications are not credentials in git: see [ADR-0007](../../docs/adr/0007-in-cluster-credential-delivery.md)
- Sign-in is the GitHub OAuth application. Organization import, discovery and publish use a second GitHub App. See [ADR-0016](../../docs/adr/0016-red-hat-developer-hub.md)
