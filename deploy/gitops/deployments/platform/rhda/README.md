# rhda

Red Hat Dependency Analytics backend, in the Trusted Profile Analyzer
namespace
([ADR-0017](../../../../../docs/adr/0017-dependency-analytics-tpa-front-end.md)).
The IDE plugin sends SBOMs to its route. The backend asks TPA with the `cli`
client. Install and the IDE setting:
[dependency-analytics.md](../../../../../docs/dependency-analytics.md).

## What it installs

| Wave | Resource | Notes |
|---|---|---|
| 1 | ConfigMap `rhda-backend-config`, ConfigMap `rhda-service-ca`, PostgreSQL, Redis, ImageStream and BuildConfig `rhda-backend` | BuildConfig ref `v2.1.0` of `guacsec/trustify-dependency-analytics`; ConfigChange starts the build |
| 2 | Deployment, Service and Route `rhda-backend` | Unready until the image stream tag exists |

The chart does not create the namespace. It deploys into TPA's
(`trusted-profile-analyzer`). It does not render Secret
`rhda-backend-postgresql`, Secret `oidc-cli`, or ConfigMap `ingress-ca`.
`make secrets` creates the first and the ConfigMap. `oidc-cli` is the TPA
`cli` client.

## Prerequisites

- TPA's `server` Deployment available. This Application is wave 4, after
  `platform-tpa`.
- `cluster.domain` and `platform.tpa.keycloak.host` (the parent passes both).
- `make secrets` before the pods start.

## Deploy on its own

```bash
make -C deploy secrets
helm upgrade --install rhda deploy/gitops/deployments/platform/rhda \
  --namespace trusted-profile-analyzer \
  --set namespace=trusted-profile-analyzer \
  --set clusterDomain=apps.cluster-xxxxx.dyn.redhatworkshops.io \
  --set keycloak.host=sso.apps.cluster-xxxxx.dyn.redhatworkshops.io
```

`helm lint` needs `ci/lint-values.yaml`.

The route host is `rhda-backend-trusted-profile-analyzer.<cluster domain>`.
That URL is the IDE setting `redhat.dependency.analytics.exhort.backendUrl`.
