# Red Hat Dependency Analytics

The workstation front end for the in-cluster Trusted Profile Analyzer (TPA).
The pipeline already validates a regenerated inventory against TPA
([ADR-0013](adr/0013-trusted-profile-analyzer-in-cluster.md)). This component
lets a developer do the same from an IDE: the plugin sends a software bill of
materials to a route on this cluster, and the backend asks that TPA.

Decision: [ADR-0017](adr/0017-dependency-analytics-tpa-front-end.md).
Behavior: [`trusted-profile-analyzer.spec.md`](../specs/platform/trusted-profile-analyzer.spec.md).

## What it is

[Red Hat Dependency Analytics](https://marketplace.visualstudio.com/items?itemName=redhat.fabric8-analytics)
is the IDE extension (`redhat.fabric8-analytics`). By default it calls Red
Hat's hosted backend at `https://rhda.rhcloud.com`. That service does not see
this cluster's TPA. The chart runs the same backend here, from
[trustify-dependency-analytics](https://github.com/guacsec/trustify-dependency-analytics)
tag `v2.1.0`, and points it at the local TPA.

| Piece | Role |
|---|---|
| Route `rhda-backend` | Public URL the IDE uses as its backend |
| Deployment `rhda-backend` | Receives an SBOM, asks TPA, returns the report |
| `rhda-backend-postgresql` | Database for the backend |
| `rhda-backend-redis` | Cache for vulnerability and license results |
| Secret `oidc-cli` | The TPA `cli` client, client-credentials grant |
| Service `server` | In-cluster TPA API, `https://server.<namespace>.svc:443` |

The namespace is TPA's, `trusted-profile-analyzer`. Argo CD Application
`platform-rhda` is wave 4, after `platform-tpa` (wave 3). Set
`platform.rhda.enabled: false` to keep TPA and skip the backend. Setting
`platform.tpa.enabled: false` skips both.

## Prerequisites

- TPA installed and the `server` Deployment available
  ([tpa chart](../deploy/gitops/deployments/platform/tpa/README.md))
- `platform.tpa.keycloak.host` and `cluster.domain` in
  `deploy/values/local.yaml` (the same values TPA uses)
- `make secrets` has run, so these exist in `trusted-profile-analyzer`:
  - Secret `oidc-cli`, key `client-secret`
  - Secret `rhda-backend-postgresql` (generated; a re-run does not rotate it)
  - ConfigMap `ingress-ca`, key `tls.crt` (the default ingress CA, so the
    JVM trusts the Keycloak route)
- The cluster can build images (`BuildConfig`) and pull
  `registry.redhat.io` and `docker.io/library/redis:8-alpine`

No password is in the chart ([ADR-0007](adr/0007-in-cluster-credential-delivery.md)).

## Deploy

`make deploy-all` includes it. The Application reconciles from git, so the
commit has to be on the revision `local.yaml` points at.

To install the chart on its own, after TPA is up and `make -C deploy secrets`
has created the Secret and the ConfigMap:

```bash
helm upgrade --install rhda \
  deploy/gitops/deployments/platform/rhda \
  --namespace trusted-profile-analyzer \
  --set namespace=trusted-profile-analyzer \
  --set clusterDomain=apps.cluster-xxxxx.dyn.redhatworkshops.io \
  --set keycloak.host=sso.apps.cluster-xxxxx.dyn.redhatworkshops.io
```

The image build starts from BuildConfig `rhda-backend` (ConfigChange). The
Deployment stays unready until that build pushes `rhda-backend:latest`.

`helm lint` of the chart needs `ci/lint-values.yaml`.

## Verify

```bash
oc get route rhda-backend -n trusted-profile-analyzer \
  -o jsonpath='https://{.spec.host}{"\n"}'
oc get builds -n trusted-profile-analyzer
oc wait --for=condition=Available deployment/rhda-backend \
  -n trusted-profile-analyzer --timeout=900s
```

The route host is `rhda-backend-trusted-profile-analyzer.<cluster domain>`.
Readiness is `GET /q/health/ready` on port 9000.

## Point the IDE at this backend

In VS Code, extension `redhat.fabric8-analytics`, set **Red Hat Dependency
Analytics: Backend URL** to the route, or add it to `.vscode/settings.json`.
Replace the host with the route printed above:

```json
{
  "redhat.dependency.analytics.exhort.backendUrl": "https://rhda-backend-trusted-profile-analyzer.apps.cluster-xxxxx.dyn.redhatworkshops.io"
}
```

That replaces `https://rhda.rhcloud.com`. The plugin sends the application's
SBOM to this URL. The backend signs in to Keycloak as `cli` and asks TPA.
A report links to this TPA console at `/search`.

## Remove only this component

```bash
helm uninstall rhda --namespace trusted-profile-analyzer
```

Or set `platform.rhda.enabled: false` and let Argo CD drop the Application.
TPA, Keycloak, and `oidc-cli` stay. The chart's Application does not prune
on a values edit (`prune: false`), so a Helm uninstall is the way to remove
the database and the cache. Delete the PVCs `rhda-backend-postgresql` and
`rhda-backend-redis` if they should not be reused.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `platform-rhda` is missing | `platform.tpa.enabled` or `platform.rhda.enabled` is false, or the revision Argo CD tracks does not contain the chart | Enable the flag and push the revision in `local.yaml` |
| Init container `import-trust` fails on the ingress CA | ConfigMap `ingress-ca` is missing | `make -C deploy secrets` (it copies `router-ca` from `openshift-ingress-operator`) |
| Pod `CreateContainerConfigError` on `oidc-cli` or `rhda-backend-postgresql` | `make secrets` has not created them | `make -C deploy secrets` |
| Deployment not Ready, ImageStream has no tag | The Maven build has not finished | `oc logs bc/rhda-backend -n trusted-profile-analyzer` |
| Plugin still reports the hosted service | The backend URL setting was not changed | Set `redhat.dependency.analytics.exhort.backendUrl` to the route |
| Report has no TPA vulnerabilities | TPA has no records yet, or the `cli` token is rejected | `make tpa-dataset-load`, then restart `deployment/server` if the realm was reimported (see the [TPA chart](../deploy/gitops/deployments/platform/tpa/README.md)) |

## References

- [ADR-0017](adr/0017-dependency-analytics-tpa-front-end.md)
- [ADR-0013](adr/0013-trusted-profile-analyzer-in-cluster.md)
- [Chart](../deploy/gitops/deployments/platform/rhda/README.md)
- [Reference install](https://github.com/rmarting/rhtpa-openshift-demo/blob/main/README-ocp.md#red-hat-dependency-analytics)
- [trustify-dependency-analytics v2.1.0](https://github.com/guacsec/trustify-dependency-analytics/tree/v2.1.0)
- [VS Code extension](https://marketplace.visualstudio.com/items?itemName=redhat.fabric8-analytics)
