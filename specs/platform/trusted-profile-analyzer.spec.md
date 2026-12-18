# Trusted Profile Analyzer Specification

## Purpose

Red Hat Trusted Profile Analyzer (TPA) is the inventory store the pipeline
validates a regenerated bill of materials against. Red Hat Dependency
Analytics (RHDA) is the front end that lets a developer, from a workstation
or an IDE, ask that same instance about an application's dependencies.

This spec covers how both are installed and how a workstation reaches TPA.
What the pipeline does with the validation result is
[`pipeline.spec.md`](../devsecops/pipeline.spec.md).

## Requirements

### Requirement: TPA In The Pipeline's Cluster

When TPA is enabled, the bootstrap SHALL install one Trusted Profile Analyzer
instance in this cluster, in the namespace `trusted-profile-analyzer`, signed
in against the cluster's Keycloak realm `trustify`.

The chart SHALL be `deploy/gitops/deployments/platform/tpa`. The Argo CD
Application SHALL be `platform-tpa`.

#### Scenario: Instance Synced

- GIVEN `platform.tpa.enabled` is true and `platform.tpa.keycloak.host` is set
- WHEN the platform is reconciled
- THEN a `TrustedProfileAnalyzer` named `rhtpa` exists in `trusted-profile-analyzer`
- AND its issuer is `https://<keycloak host>/realms/trustify`
- AND its `cli` client secret is `oidc-cli`, key `client-secret`

#### Scenario: TPA Turned Off

- GIVEN `platform.tpa.enabled` is false
- WHEN the bootstrap chart is rendered
- THEN it does not declare `platform-tpa`
- AND it does not declare `platform-rhda`

### Requirement: Dependency Analytics Is The Workstation Front End

When TPA is enabled, the bootstrap SHALL also install Red Hat Dependency
Analytics in the TPA namespace, and SHALL order it after TPA.

The chart SHALL be `deploy/gitops/deployments/platform/rhda`. The Argo CD
Application SHALL be `platform-rhda`.

The backend SHALL send vulnerability questions to the in-cluster TPA Service,
authenticating as the `cli` client of the `trustify` realm. It SHALL NOT
call Red Hat's hosted Dependency Analytics backend.

The public route of that backend SHALL be the URL an IDE plugin uses as its
backend. Reports SHALL link back to this TPA console.

#### Scenario: Backend Ordered After TPA

- GIVEN TPA and Dependency Analytics are both enabled
- WHEN the bootstrap chart is rendered
- THEN `platform-rhda` is ordered after `platform-tpa`
- AND its destination namespace is the TPA namespace

#### Scenario: The IDE Uses The Public Route

- GIVEN the backend route is admitted
- WHEN a developer sets the Dependency Analytics plugin backend URL to
  `https://rhda-backend-<namespace>.<cluster domain>`
- THEN the plugin sends SBOMs to this cluster's backend
- AND the backend calls `https://server.<namespace>.svc:443` with client `cli`
- AND a report links to `https://server-trusted-profile-analyzer.<cluster domain>/search`

#### Scenario: Dependency Analytics Turned Off Alone

- GIVEN `platform.tpa.enabled` is true and `platform.rhda.enabled` is false
- WHEN the bootstrap chart is rendered
- THEN `platform-tpa` is present
- AND `platform-rhda` is absent

### Requirement: The Backend Image Is Built Here

The backend image SHALL be built on the cluster from
`https://github.com/guacsec/trustify-dependency-analytics` at the ref pinned
in the chart, using `src/main/docker/Dockerfile.jvm.staged`.

The Deployment SHALL NOT be Ready until that build has produced the
`rhda-backend:latest` image stream tag.

#### Scenario: BuildConfig From The Pinned Tag

- GIVEN the RHDA chart rendered from the committed values
- WHEN the BuildConfig is read
- THEN its git URI is `https://github.com/guacsec/trustify-dependency-analytics`
- AND its ref is `v2.1.0`
- AND its Dockerfile path is `src/main/docker/Dockerfile.jvm.staged`

### Requirement: No Credential In The Chart

The chart SHALL NOT render the database password, the `cli` client secret, or
the ingress CA. `make secrets` SHALL create Secret `rhda-backend-postgresql`
and ConfigMap `ingress-ca` in the TPA namespace. The backend SHALL read the
client secret from the existing Secret `oidc-cli`.

#### Scenario: Rendered Chart Has No Password

- GIVEN the RHDA chart rendered from the committed values
- WHEN the manifests are searched for a database password or a client secret value
- THEN neither is present
- AND the Deployment references Secret `rhda-backend-postgresql` and Secret `oidc-cli`

#### Scenario: Missing Ingress CA

- GIVEN ConfigMap `ingress-ca` does not exist in the TPA namespace
- WHEN the backend pod starts
- THEN its init container fails importing the Keycloak route CA
- AND the backend does not become Ready

## Design Decisions

- In-cluster TPA: see [ADR-0013](../../docs/adr/0013-trusted-profile-analyzer-in-cluster.md)
- Dependency Analytics as the workstation front end: see [ADR-0017](../../docs/adr/0017-dependency-analytics-tpa-front-end.md)
- Sync order: see [ADR-0006](../../docs/adr/0006-cluster-bootstrap-topology.md)
- Credentials: see [ADR-0007](../../docs/adr/0007-in-cluster-credential-delivery.md)
