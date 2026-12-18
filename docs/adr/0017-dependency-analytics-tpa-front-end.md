# ADR-0017: Red Hat Dependency Analytics Is the Workstation Front End for TPA

## Status

Proposed

## Date

2026-12-17

## Layer

Platform

## Context

[ADR-0013](0013-trusted-profile-analyzer-in-cluster.md) installs Red Hat
Trusted Profile Analyzer (TPA) in the pipeline's cluster so the `sbom` task
can validate a regenerated inventory. That API is the pipeline's. A developer
at a workstation still has no way to ask the same instance what a local
project depends on.

The IDE extension
[Red Hat Dependency Analytics](https://marketplace.visualstudio.com/items?itemName=redhat.fabric8-analytics)
(`redhat.fabric8-analytics`) does that job. By default it calls Red Hat's
hosted backend at `https://rhda.rhcloud.com`, which does not know this
cluster's TPA, its `trustify` realm, or the Lightwell records loaded into
it. Reports from the hosted backend and reports from the pipeline would
describe different vulnerability data.

The reference deployment
[rmarting/rhtpa-openshift-demo](https://github.com/rmarting/rhtpa-openshift-demo)
runs the same backend in the TPA namespace
(`ocp/50-rhda`, image built from
[guacsec/trustify-dependency-analytics](https://github.com/guacsec/trustify-dependency-analytics)
tag `v2.1.0`). The backend receives an SBOM from the IDE, asks TPA about
those packages with the `cli` client, and returns the report. The public
route is what the IDE setting points at.

## Options Considered

### Option 1: Keep the hosted backend

No install. The plugin works out of the box against `https://rhda.rhcloud.com`.
That service cannot see this cluster's TPA, so a developer and the pipeline
do not analyze the same inventory. Rejected for that reason.

### Option 2: Point the IDE at the TPA route

TPA's API is not the Dependency Analytics API. The plugin speaks to the
backend (`/api/v5/analysis`), which then calls TPA. Sending the plugin at
`server-trusted-profile-analyzer` does not produce a report.

### Option 3: Run the backend in the TPA namespace, after TPA

One more Application, the same namespace, the `cli` client TPA already has,
and a route whose URL is the plugin's backend URL. The image is built on the
cluster from a pinned tag, the same way the agent runtime image is built
([ADR-0008](0008-agent-runtime-image-delivery.md)).

## Decision

Option 3. `platform.rhda` (wave 4, after `platform-tpa`) installs the backend
from `deploy/gitops/deployments/platform/rhda/` into the TPA namespace
(`trusted-profile-analyzer`). It is omitted when `platform.tpa.enabled` or
`platform.rhda.enabled` is false.

- **The public route is the IDE backend.** OpenShift names it
  `rhda-backend-<namespace>.<cluster domain>`. The plugin setting
  `redhat.dependency.analytics.exhort.backendUrl` is that URL. The default
  hosted backend is not used.
- **TPA is the vulnerability provider.** `PROVIDER_RHTPA_HOST` is the
  in-cluster Service `https://server.<namespace>.svc:443`. The client is
  `cli`, the secret is the existing `oidc-cli` (`client-secret`), and the
  token URL is the same Keycloak host and `trustify` realm TPA uses.
- **Reports link back to this TPA.** `BRANDING_EXPLORE_URL` is
  `https://server-trusted-profile-analyzer.<cluster domain>/search`.
- **Credentials stay out of git** ([ADR-0007](0007-in-cluster-credential-delivery.md)).
  `make secrets` generates `rhda-backend-postgresql` and copies the ingress
  CA into ConfigMap `ingress-ca` so the JVM trusts the Keycloak route. The
  chart only references them.
- **The image is built in the cluster** from
  `https://github.com/guacsec/trustify-dependency-analytics` ref `v2.1.0`,
  Dockerfile `src/main/docker/Dockerfile.jvm.staged`. A ConfigChange trigger
  starts the build when the BuildConfig is created.

## Consequences

### Positive

- A developer and the pipeline read the same TPA.
- The plugin needs one setting, the route URL. No second account.
- Turning TPA off turns the backend off with it.

### Negative

- The first sync is not Healthy until the Maven image build finishes.
- Redis is `docker.io/library/redis:8-alpine`, an extra registry pull.
- About 250m CPU and 1 GiB more for the backend, plus PostgreSQL and Redis
  volumes, on top of TPA.
- The backend trusts the ingress CA. `make secrets` has to have copied it
  before the pod starts.

## Version Pinning

| Component | Pinned version | Where enforced |
|---|---|---|
| trustify-dependency-analytics | git ref `v2.1.0` | `deploy/gitops/deployments/platform/rhda/values.yaml` `image.git.ref` |
| Build Dockerfile | `src/main/docker/Dockerfile.jvm.staged` | same file, `image.git.dockerfilePath` |
| Trust-store import image | `registry.redhat.io/ubi9/openjdk-21-runtime:1.23` | `image.truststore` |
| PostgreSQL | `registry.redhat.io/rhel9/postgresql-16:latest` | `postgresql.image` |

## Demo Impact

The pipeline story is unchanged. What this adds is a second reader of the
same inventory: the IDE on a workstation, pointed at the route, showing the
CVEs TPA already holds and linking back to the TPA console.

## Validation

Helm lint and `helm template` of the chart and of both cluster presets
render `platform-rhda` at wave 4, the `cli` client, and the TPA Service URL
(2026-12-17). Not yet installed on a cluster. Status stays Proposed until
the route answers the plugin and a report opens the TPA search page.

## Related Decisions

- [ADR-0013: Install Trusted Profile Analyzer in the Pipeline's Cluster](0013-trusted-profile-analyzer-in-cluster.md)
- [ADR-0006: Cluster Bootstrap Topology](0006-cluster-bootstrap-topology.md)
- [ADR-0007: In-cluster Credential Delivery](0007-in-cluster-credential-delivery.md)
- [ADR-0008: Agent Runtime Image Delivery](0008-agent-runtime-image-delivery.md)

## References

- [Red Hat Dependency Analytics (VS Code)](https://marketplace.visualstudio.com/items?itemName=redhat.fabric8-analytics)
- [rmarting/rhtpa-openshift-demo — Red Hat Dependency Analytics](https://github.com/rmarting/rhtpa-openshift-demo/blob/main/README-ocp.md#red-hat-dependency-analytics)
- [trustify-dependency-analytics v2.1.0](https://github.com/guacsec/trustify-dependency-analytics/tree/v2.1.0)
- [Deployment guide](../dependency-analytics.md)
