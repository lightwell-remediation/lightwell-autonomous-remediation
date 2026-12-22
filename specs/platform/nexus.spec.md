# Nexus Specification

## Purpose

Defines the in-cluster Maven repository manager and how the Lightwell
validated and remediated repositories are published through it. Clients of
the group repository do not receive the Lightwell password. The decision is
[ADR-0019](../../docs/adr/0019-nexus-lightwell-maven-front-end.md).

## Requirements

### Requirement: Two Applications

The bootstrap SHALL install Nexus as two Argo CD Applications, both gated by
`platform.nexus.enabled`, both in the namespace `platform.nexus.namespace`.

The first, `platform-nexus`, SHALL be the Red Hat CoP chart `sonatype-nexus`
at the version pinned by [ADR-0019](../../docs/adr/0019-nexus-lightwell-maven-front-end.md).
It SHALL set `includeRHRepositories` false and SHALL name the Service `nexus`.
It SHALL leave the chart's `nexus-setup` job in place. That job owns the
chart's default repositories and the chart's administrative user.

The second, `platform-nexus-lightwell`, SHALL be reconciled only after
`platform-nexus` is Healthy, including a completed `nexus-setup` job. It SHALL
register only the Lightwell validated and remediated Maven proxies. It SHALL
NOT create the Helm, npm, PyPI or Red Hat repositories the upstream setup
script knows how to create.

#### Scenario: Nexus Before Lightwell

- GIVEN `platform.nexus.enabled` is true
- WHEN the bootstrap reconciles
- THEN Application `platform-nexus` is applied at an earlier sync wave than Application `platform-nexus-lightwell`
- AND `platform-nexus-lightwell` does not start until `platform-nexus` is Healthy

#### Scenario: Nexus Disabled

- GIVEN `platform.nexus.enabled` is false
- WHEN the bootstrap reconciles
- THEN neither Application is present

### Requirement: Lightwell Repositories Lead The Group

The registration SHALL create a Maven proxy named `lightwell-validated` for
the validated repository URL and a Maven proxy named `lightwell-remediated`
for the remediated repository URL. Both proxies SHALL authenticate to the
remote with the Lightwell username and password.

The registration SHALL then set the `maven-public` group so those two proxies
are the first members, in that order, followed by the members `nexus-setup`
left in the group (`maven-releases`, `maven-snapshots`, `maven-central`).

#### Scenario: Registration After Setup

- GIVEN `nexus-setup` has completed and the Nexus API answers
- AND Secret `nexus-lightwell` and ConfigMap `nexus-lightwell-repos` hold the username, the password and both URLs
- WHEN the registration job runs
- THEN both proxies exist and answer the Nexus API
- AND `maven-public` lists `lightwell-validated`, `lightwell-remediated`, then the pre-existing members

#### Scenario: Credentials Absent

- GIVEN `nexus-setup` has completed and the Nexus API answers
- AND the Lightwell username, password or either repository URL is missing
- WHEN the registration job runs
- THEN it completes without changing `maven-public`
- AND it does not fail the Application

### Requirement: Credentials Stay Out Of The Charts

The Lightwell username and password SHALL be created only by the credential
step, as Secret `nexus-lightwell` in the Nexus namespace. The two repository
URLs SHALL be created only by that same step, as ConfigMap
`nexus-lightwell-repos`. Neither chart SHALL render those values.

The registration job SHALL be the only workload that reads that Secret.

The OSV record location is not a Maven repository. It SHALL remain on Secret
`lightwell-lightwell` and SHALL NOT be required for the Nexus proxies. That
Secret SHALL hold no Lightwell username or password.

#### Scenario: Deploy Does Not Blank The Secret

- GIVEN `make secrets` has written Secret `nexus-lightwell` and ConfigMap `nexus-lightwell-repos`
- WHEN the `platform-nexus-lightwell` Application syncs
- THEN the Secret and the ConfigMap still hold the values the credential step wrote

#### Scenario: Placeholder Or Missing Validated URL

- GIVEN `LW_MAVEN_VALIDATED_REPO_URL` is empty
- WHEN the credential step runs
- THEN it does not write Secret `nexus-lightwell` or ConfigMap `nexus-lightwell-repos`
- AND Secret `lightwell-lightwell` is still written when `LW_OSV_BASE_URL` is set

### Requirement: The Pipeline Resolves Through Nexus

When `platform.nexus` is enabled, every pipeline step that runs Maven SHALL
resolve every artifact, Maven Central and the Lightwell rebuilds alike,
through the `maven-public` group: a global settings file with one mirror of
`*`, mounted from ConfigMap `lightwell-maven-settings` and passed with
`MAVEN_ARGS=-gs`. The mirror SHALL have no credentials; Nexus is read
anonymously. No pipeline pod and no agent session SHALL receive
`LW_USERNAME` or `LW_PASSWORD`. The application's own `settings.xml` SHALL
NOT need to change.

#### Scenario: Rebuild Resolved Without The Lightwell Credential

- GIVEN the Lightwell proxies lead `maven-public`
- AND the application depends on a Lightwell rebuild such as `4.2.2.rhlw-00008`
- WHEN a remediation run builds and verifies the application
- THEN Maven downloads the rebuild from the Nexus group
- AND no step of the run has `LW_USERNAME` or `LW_PASSWORD` in its environment

#### Scenario: Nexus Disabled

- GIVEN `platform.nexus.enabled` is false
- WHEN the remediation pipeline renders
- THEN it renders no `lightwell-maven-settings` and sets no `MAVEN_ARGS`
- AND Maven reaches Maven Central directly, so a Lightwell rebuild cannot be resolved

#### Scenario: Credentials Left From An Older Install

- GIVEN Secret `lightwell-lightwell` still carries `LW_USERNAME` and `LW_PASSWORD`
- WHEN `make secrets` runs
- THEN the Secret keeps only `LW_OSV_BASE_URL`
- AND `make validate` fails while either credential is still there

### Requirement: Console Launcher

When the chart is rendered with a cluster domain, it SHALL add a ConsoleLink
named `nexus` in the application menu section `OpenShift Self Managed
Services`. The address SHALL be the route the CoP chart creates,
`https://nexus-<namespace>.<domain>`. The icon SHALL be the Nexus repository
icon carried in the chart.

The bootstrap Application `platform-nexus-lightwell` SHALL set that domain
from `cluster.domain`. When the domain is empty, the chart SHALL NOT create
the ConsoleLink.

#### Scenario: Application Launcher

- GIVEN the chart rendered with `clusterDomain` `apps.example.com` in namespace `nexus`
- WHEN its console link is read
- THEN a ConsoleLink named `nexus` is in the section `OpenShift Self Managed Services`
- AND its address is `https://nexus-nexus.apps.example.com`
- AND its icon is the PNG in `consoleLink.icon`

#### Scenario: No Domain

- GIVEN the chart rendered without `clusterDomain`
- WHEN its resources are listed
- THEN no ConsoleLink is present

#### Scenario: Bootstrap Passes The Domain

- GIVEN the bootstrap chart rendered with `cluster.domain` `apps.example.com` and Nexus enabled
- WHEN Application `platform-nexus-lightwell` is read
- THEN it sets `clusterDomain` to `apps.example.com`

## Design Decisions

- Why two Applications, and why the CoP chart is not forked: see [ADR-0019](../../docs/adr/0019-nexus-lightwell-maven-front-end.md)
- Why the Secret is imperative: see [ADR-0007](../../docs/adr/0007-in-cluster-credential-delivery.md)
- Sync waves and one Application per component: see [ADR-0006](../../docs/adr/0006-cluster-bootstrap-topology.md)
