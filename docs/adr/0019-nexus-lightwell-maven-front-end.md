# ADR-0019: Nexus Is The Front End For The Lightwell Maven Repositories

## Status

Proposed

## Date

2026-12-18

## Layer

Platform

## Context

A remediation build resolves two Lightwell Maven repositories, validated and
remediated, with one username and password. Today that pair is also what the
runtime reads for the OSV record. Putting the same password on every consumer
that needs an artifact (the pipeline, a workstation, a later sandbox) spreads
the credential each time a new client appears.

Nexus Repository Manager already aggregates Maven repositories in one group.
`maven-public` ships with `maven-releases`, `maven-snapshots` and
`maven-central`. A client that asks only that group never sees the remote
URL or the remote password. The Lightwell repositories belong at the front of
that group, so a Lightwell rebuild wins over the copy Maven Central would
serve for the same coordinates.

The bootstrap already installs platform components as Argo CD Applications,
one chart each, ordered by sync wave
([ADR-0006](0006-cluster-bootstrap-topology.md)). Credentials are applied by
`make secrets` and are not rendered by a chart
([ADR-0007](0007-in-cluster-credential-delivery.md)).

## Options Considered

### Option 1: Keep the credential on every consumer

Each build keeps `LW_USERNAME`, `LW_PASSWORD` and `LW_MAVEN_REPO_URL`, and a
new client copies the same three.

- **Pros:** Nothing new to install. The path A build already works this way.
- **Cons:** The password is integrated once per consumer. The validated
  repository has no single place to be declared.
- **GA / support status:** N/A. This is the current runtime contract.

### Option 2: Two Applications — Nexus, then the Lightwell registration

`platform-nexus` (wave 7) installs Sonatype Nexus Community Edition from the
Red Hat CoP chart `sonatype-nexus` 1.1.12, with the chart's default
repositories and its administrative user. `platform-nexus-lightwell` (wave 8)
runs only after that Application is Healthy, which includes the chart's
`nexus-setup` job. The second Application registers the validated and
remediated proxies and puts them first in `maven-public`. `make secrets`
writes Secret `nexus-lightwell` (username and password) and ConfigMap
`nexus-lightwell-repos` (the two URLs). The chart names those objects and
does not create them.

- **Pros:** One repository manager, one group for clients, and the Lightwell
  password lives in one Secret. The CoP chart stays unmodified, including
  `nexus-setup`. The registration cannot race that job, because wave 8 waits
  for wave 7.
- **Cons:** A second Application and a Job that must be re-run if the
  repository URLs change. The chart's administrative password is the upstream
  default, not a generated secret.
- **GA / support status:** The chart is community (Red Hat CoP), not a Red Hat
  product. Nexus Repository Community Edition is Sonatype's distribution. The
  image the chart pins is `registry.connect.redhat.com/sonatype/nexus-repository-manager:3.72.0-ubi-1`.

### Option 3: Fold the Lightwell repositories into `nexus-setup`

Rewrite the CoP setup script so the first job creates the Lightwell proxies
along with the chart's own repositories.

- **Pros:** One Job, one Application.
- **Cons:** The setup script is inside the upstream chart. Carrying a fork, or
  a parent chart that overrides the chart's named templates, breaks the
  Service label `nexus-setup` uses to find Nexus. The script also creates
  Helm, npm, PyPI and Red Hat repositories this platform does not use.
- **GA / support status:** Same chart as option 2, plus a local fork.

## Decision

Install Nexus as two Argo CD Applications. The first is the CoP chart, with
`includeRHRepositories: false` and the Service named `nexus`, so `maven-public`
keeps the chart's default members and the route is `nexus-<namespace>`. The
second registers only the Lightwell validated and remediated Maven proxies,
with the credentials from Secret `nexus-lightwell`, and orders `maven-public`
as validated, remediated, then the members the first job left in place.

Lightwell Maven credentials are not rendered by either chart. The OSV record
URL is not a Maven repository and stays on Secret `lightwell-lightwell` for
the pipeline that fetches it.

## Consequences

### Positive

- A client of `maven-public` does not need the Lightwell password or the
  remote URLs.
- The registration job is the only workload that reads Secret
  `nexus-lightwell`.
- Turning `platform.nexus.enabled` off removes both Applications.

### Negative

- The administrative user is the chart default (`admin` / `admin123`) while
  `NEXUS_SECURITY_RANDOMPASSWORD` is `false`.
- `maven-public` is rewritten by `nexus-setup` and again by the registration
  job. A registration that runs before `nexus-setup` completes is overwritten.
- Every Maven call of the remediation pipeline resolves through
  `maven-public` (2026-12-22): a global settings file with a mirror of `*`,
  ConfigMap `lightwell-maven-settings`, passed with `MAVEN_ARGS=-gs`. No
  pipeline pod holds the Lightwell credentials. In exchange, a vulnerability
  record served by URL from Lightwell can no longer be fetched in the
  pipeline: runs take the dataset file until TPA serves the records.

## Version Pinning

| Component | Pinned version | Where enforced |
|---|---|---|
| `redhat-cop/sonatype-nexus` | chart `1.1.12` | `deploy/gitops/bootstrap-infra/templates/platform/nexus.yaml` |
| Nexus Repository Manager | image `3.72.0-ubi-1` (the chart's image) | the chart's values, not overridden |

## Demo Impact

The demo build can resolve the Lightwell rebuild from the in-cluster group
instead of calling the Lightwell network from every pod. The vulnerability
record fetch is unchanged.

## Validation

The two Applications render from the bootstrap, and `make secrets` writes the
Secret and the ConfigMap when `LW_USERNAME`, `LW_PASSWORD`,
`LW_MAVEN_REPO_URL` and `LW_MAVEN_VALIDATED_REPO_URL` are set. With
`cluster.domain` set, `platform-nexus-lightwell` also renders a ConsoleLink
to the Nexus route. A build that resolves through `maven-public`: validated on `jthxh`,
2026-12-22. Two remediation runs of CVE-2026-68079 on runtime 2.5.1 and 2.5.2,
with `lightwell-lightwell` holding only `LW_OSV_BASE_URL` and no
`LW_USERNAME`/`LW_PASSWORD` in any pipeline pod: Nexus's
`lightwell-remediated` proxy served `4.2.2.rhlw-00008` (pom and jar), Maven
Central artifacts came through `maven-central`, `patch-and-verify` passed and
the second run opened the pull request. Install and checks: [docs/nexus.md](../nexus.md).

## Related Decisions

- Credential delivery, and why the chart does not render the Secret: [ADR-0007](0007-in-cluster-credential-delivery.md)
- One Application per component, sync waves: [ADR-0006](0006-cluster-bootstrap-topology.md)

## References

- [Red Hat CoP chart `sonatype-nexus`](https://github.com/redhat-cop/helm-charts/tree/sonatype-nexus-1.1.12/charts/sonatype-nexus)
- [Sonatype: Maven repositories](https://help.sonatype.com/en/maven-repositories.html) — a group serves members in order, and the first copy wins
