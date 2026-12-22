# Nexus

In-cluster Maven repository manager. Clients resolve the Lightwell validated
and remediated repositories through the `maven-public` group, and only the
registration job holds the Lightwell password for those remotes.

Decision: [ADR-0019](adr/0019-nexus-lightwell-maven-front-end.md).
Behavior: [`specs/platform/nexus.spec.md`](../specs/platform/nexus.spec.md).

## Overview

Two Argo CD Applications, both in the `nexus` namespace, both following
`platform.nexus.enabled` (on in both cluster presets).

| Application | Wave | What it is |
|---|---|---|
| `platform-nexus` | 7 | Red Hat CoP chart `sonatype-nexus` 1.1.12. Default repositories, Service `nexus`, route `nexus`, and the chart's `nexus-setup` job. Administrative user `admin` / `admin123` while `NEXUS_SECURITY_RANDOMPASSWORD` is `false`. |
| `platform-nexus-lightwell` | 8 | One Job, `nexus-lightwell`. It waits until `nexus-setup` has completed, creates the `lightwell-validated` and `lightwell-remediated` Maven proxies, and puts them first in `maven-public`. It also adds a console launcher link to the Nexus route. |

`includeRHRepositories` is false, so `nexus-setup` leaves `maven-public` as
`maven-releases`, `maven-snapshots`, `maven-central`. The chart still creates
its Red Hat Maven proxies; that flag only keeps them out of the group. The
second Application then sets the group to:

`lightwell-validated`, `lightwell-remediated`, `maven-releases`, `maven-snapshots`, `maven-central`.

Wave 8 does not start until wave 7 is Healthy. A Healthy Nexus Application
includes a completed `nexus-setup` job, so the registration cannot be
overwritten by that job.

## Prerequisites

- The bootstrap (`make deploy-all`), or the two Helm commands below on a
  cluster that already has `oc` and `helm`.
- In `secrets/secrets.env`, for the proxies to be created: `LW_USERNAME`,
  `LW_PASSWORD`, `LW_MAVEN_REPO_URL` (remediated) and
  `LW_MAVEN_VALIDATED_REPO_URL` (validated). The validated URL is not derived
  from the remediated one. Leave them empty on path B: Nexus still installs,
  and the registration job leaves `maven-public` unchanged.
- The OSV URL (`LW_OSV_BASE_URL`) is not part of Nexus. It stays in Secret
  `lightwell-lightwell`, now without any credential, so a record fetched by
  URL from Lightwell fails in the pipeline: pass the dataset file.

## The pipeline resolves through Nexus

When `platform.nexus` is on, `bootstrap-infra` hands the remediation chart
`maven.mirrorUrl`, the in-cluster `maven-public` group. The chart renders
ConfigMap `lightwell-maven-settings`, a global settings file with one mirror
of `*`, and every step that runs Maven mounts it and gets
`MAVEN_ARGS=-gs /etc/lightwell/maven/settings.xml`. Maven merges it with the
application's own `settings.xml`, which does not change. The mirror has no
credentials ([Maven: mirrors](https://maven.apache.org/guides/mini/guide-mirror-settings.html)),
so Nexus is read anonymously, and no pipeline pod or agent session receives
`LW_USERNAME` or `LW_PASSWORD`. `make validate` fails if Secret
`lightwell-lightwell` still holds them.

## Install

The supported path is the bootstrap. `make secrets`, which `deploy-all` runs
before Argo CD syncs, writes Secret `nexus-lightwell` (username and password)
and ConfigMap `nexus-lightwell-repos` (keys `validated` and `remediated`).
Neither chart contains those values.

```bash
make -C deploy deploy-all
```

To install Nexus on its own, then register the repositories:

```bash
helm repo add redhat-cop https://redhat-cop.github.io/helm-charts
helm repo update
helm upgrade --install nexus redhat-cop/sonatype-nexus \
  -f deploy/gitops/deployments/platform/nexus/values.yaml \
  --version 1.1.12 -n nexus --create-namespace

make -C deploy secrets
helm upgrade --install nexus-lightwell \
  deploy/gitops/deployments/platform/nexus-lightwell \
  --namespace nexus \
  --set clusterDomain="$(oc get ingresses.config cluster -o jsonpath='{.spec.domain}')"
```

`clusterDomain` is what adds the console link. Without it the registration
job still runs and the launcher entry is omitted. The bootstrap sets it from
`cluster.domain`.

The second command waits for Job `nexus-setup`. Run it after that job has
succeeded, or let it wait.

Argo CD reads the branch in `deploy/values/local.yaml` (`bootstrap.targetRevision`),
not the working tree. The chart that stops rendering the Secret has to be on
that branch before the next sync, or an older revision writes the Secret empty.

## Verify

```bash
oc get route -n nexus nexus
oc get job -n nexus nexus-setup nexus-lightwell
oc get secret nexus-lightwell -n nexus -o jsonpath='{.data}' | jq 'keys'
oc get configmap nexus-lightwell-repos -n nexus -o jsonpath='{.data}' | jq 'keys'
```

The route host is `nexus-nexus.<cluster domain>`, edge TLS, target port
`nexus-service`. The Secret's keys are `LW_USERNAME` and `LW_PASSWORD`. The
ConfigMap's keys are `validated` and `remediated`. Do not print the values.

The console application menu, section `OpenShift Self Managed Services`, has
an entry named Nexus. It opens that same route and uses the Nexus repository
icon.

```bash
oc get consolelink nexus
```

The chart admin is `admin` / `admin123`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `nexus-setup` logs `Waiting for 200 response` until it gives up | The setup script finds the Service with `oc get svc -l app=sonatype-nexus`. A parent chart that defines a template named `nexus.labels` replaces the chart's labels, the lookup returns nothing, and curl calls `http:///service/rest/v1/status`. | Install `redhat-cop/sonatype-nexus` as its own release. Do not wrap it in a chart that redefines `nexus.labels`. |
| Secret `nexus-lightwell` exists and its values are empty after a sync | An older chart rendered the Secret with empty `stringData`. Argo CD applies that render and replaces what `make secrets` wrote. `lookup` in a template does not see the cluster from the repo server. | The chart only names the Secret. `make secrets` creates it. Sync a revision that no longer renders `templates/secret.yaml`. |
| Registration job succeeds and `maven-public` is unchanged | `LW_USERNAME`, `LW_PASSWORD` or either URL was empty. The job completes on purpose so path B does not fail the platform. | Set `LW_MAVEN_VALIDATED_REPO_URL` as well as the remediated URL, run `make secrets`, delete Job `nexus-lightwell` so it runs again. |
| Proxies exist, then disappear from the group | The registration ran before `nexus-setup` rewrote `maven-public`. | Wave 8 waits for wave 7. On a hand install, wait for `nexus-setup` to complete first. |

## References

- [Red Hat CoP chart `sonatype-nexus` 1.1.12](https://github.com/redhat-cop/helm-charts/tree/sonatype-nexus-1.1.12/charts/sonatype-nexus)
- [Sonatype: Maven repositories](https://help.sonatype.com/en/maven-repositories.html) — group member order is the precedence
