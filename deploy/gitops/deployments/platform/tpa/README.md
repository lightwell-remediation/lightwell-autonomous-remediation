# tpa

Red Hat Trusted Profile Analyzer next to the pipeline
([ADR-0013](../../../../../docs/adr/0013-trusted-profile-analyzer-in-cluster.md)).
Status: installed and validated on a cluster on 2026-11-27 (`make validate` green for TPA); the Lightwell login-with-OpenShift and a real run are still open.

## What it installs

| Wave | Resource | Notes |
|---|---|---|
| 0-2 | Namespace, OperatorGroup, `rhtpa-operator` Subscription | channel `stable-v3` |
| 3 | PostgreSQL StatefulSet, `ObjectBucketClaim` (or a PVC) | the operator does not deploy a database |
| 4 | `KeycloakRealmImport` `trustify` | lands in the **Keycloak's** namespace |
| 5 | `TrustedProfileAnalyzer` `rhtpa` | Lightwell importers are declared and disabled until TPA 3.2 |

## Prerequisites

- A Keycloak (RHBK) custom resource on the cluster. Check
  `oc get keycloak -A` and set `platform.tpa.keycloak.{namespace,crName,host}`
  in `deploy/values/local.yaml`. Without one set `platform.tpa.enabled: false`.
- ODF with NooBaa for the bucket. `platform.tpa.storage.type: filesystem`
  still renders but is not supported: on a `WaitForFirstConsumer` class its
  PVC (wave 3) stays `Pending` and the instance (wave 5) is never created.
- `make secrets` before the Application syncs: it generates `rhtpa-db`,
  `oidc-cli`, `rhtpa-users`, builds `rhtpa-rhlw-creds` from `LW_USERNAME` and
  `LW_PASSWORD`, and fills `lightwell-tpa` for the pipeline. No credential is in
  this chart.

## Deploy and test

```bash
make -C deploy preflight          # Keycloak, NooBaa, existing rhtpa Subscription
make -C deploy secrets deploy
make -C deploy validate           # CSV, deployments, token, API call, importer log
# Wait until deployment/server is Available, then:
make -C deploy tpa-dataset-load   # required: zip lightwell/datasets/osv and cve, upload
make -C deploy tpa-load           # Lightwell records, through the API (TC-7303)
make -C deploy tpa-onboard        # baseline of the application, once
```

Iterate with `helm upgrade --install` on this chart before trusting ArgoCD.
`helm lint` needs `ci/lint-values.yaml`.

Developers read this instance from an IDE through Red Hat Dependency
Analytics, installed in this namespace after TPA
([ADR-0017](../../../../../docs/adr/0017-dependency-analytics-tpa-front-end.md),
[guide](../../../../../docs/dependency-analytics.md)). The plugin's backend
URL is the `rhda-backend` route, not this instance's route.

## Known issues

The Lightwell importers stay off until TPA 3.2. `make tpa-dataset-load` posts
the curated `osv/` and `cve/` archive instead
([workarounds](../../../../../docs/workarounds.md)). TC-7588 (credential paths,
applied here as a PostSync Job) and TC-7303 (Lightwell Maven ecosystem, still
present in 3.1.2: `make tpa-load` sends the broader record set through the
API) are in the same note.

## Sign in

- **With OpenShift** (`openshiftLogin`, on by default): the button "OpenShift" in
  the login page. Keycloak talks to the cluster API, so `make secrets` creates
  the `OAuthClient` `tpa-keycloak` and adds the API's CA to the **shared**
  Keycloak's truststore (that restarts it). Every user the cluster lets in gets
  the roles in `openshiftLogin.roles`; narrow them before sharing the cluster.
  OpenShift returns no email, so every such user gets a placeholder one.
- **Local**: user `tpa-admin` of the realm `trustify`, password in the Secret
  `rhtpa-users` (namespace of the Keycloak). Not called `admin` because that is
  the OpenShift user's name too.
- The realm import creates a realm, it never updates one. After changing
  `templates/realm.yaml` on a running cluster, delete the realm in Keycloak and
  the `KeycloakRealmImport` `rhtpa` so it is imported again. Neither is needed on
  a fresh install.
- **Restart the TPA server after reimporting the realm.** A new realm has new
  signing keys and the server keeps the ones it read at start, so every token,
  the `cli` one included, gets `401 Authentication failed` until
  `oc rollout restart deployment/server -n trusted-profile-analyzer`.
