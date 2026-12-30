# Developer Hub: sign-in and onboarding an application

Developer Hub (RHDH 2.1) is installed by the bootstrap
([ADR-0016](adr/0016-red-hat-developer-hub.md)). Two things are done by hand on
every new cluster, because they depend on the cluster's host name.

## 1. Point the GitHub OAuth app at this cluster (once per cluster)

Sign-in uses a GitHub **OAuth app**, and an OAuth app accepts **one** callback
URL. A new cluster has a new host, so until you change it, sign-in fails with a
`redirect_uri` error.

1. Open the app: GitHub → Settings → Developer settings → OAuth Apps (your
   account, or the organization's Settings when the organization owns it). It is
   the one whose Client ID equals `GITHUB_APP_CLIENT_ID_AUTH` in
   `secrets/secrets.env`.
2. Get the host: `oc get route backstage-developer-hub -n rhdh-idp -o jsonpath='https://{.spec.host}{"\n"}'`
3. Set both fields and press **Update application**:

| Field | Value |
|---|---|
| Homepage URL | `https://<route host>` |
| Authorization callback URL | `https://<route host>/api/auth/github/handler/frame` |

The previous cluster stops signing in, which is expected. The GitHub **App** used
for organization import and publish (`GITHUB_APP_*_INTEGRATION`) has no URL to
change.

## 2a. The same, from the command line

`scripts/dh-create-app.sh <name>` fills the template in through the
Scaffolder API (`POST /api/scaffolder/v2/tasks`), with every cluster value read
from the cluster, and waits for the task. The result is what the form gives: the
repository, the four `TPA_*` Actions variables, the `TPA_OIDC_CLIENT_SECRET`
Actions secret and the catalog entry (validated 2026-12-28 on ln5ds).

```bash
scripts/dh-create-app.sh <name> --check     # sign in and find the template, create nothing
scripts/dh-create-app.sh <name>             # create it; prints the repository URL
```

It signs in with the legacy external-access token the chart configures
(`backend.auth.externalAccess`, secret `BACKEND_SECRET` in `rhdh-secrets`): a
10-minute HS256 JWT with `sub: backstage-server`. Backstage reads the secret as
base64url and signs with the decoded bytes, and the script does the same
([Backstage auth architecture](https://github.com/backstage/backstage/blob/master/beps/0003-auth-architecture-evolution/README.md)).
The template publishes the repository **public**.

The catalog has a second template, `spring-boot-lw-poc`, with the same fields:
`scripts/dh-create-app.sh <name> --template spring-boot-lw-poc`. Its remediation,
CVE and Lightwell version are in [spring-boot-app.md](spring-boot-app.md).

## 2. Create the application from the software template

Sign in with GitHub, then **Create** and pick the Lightwell software template
(it lives in `lightwell-remediation/rhdh-catalog`, not in this repository).
Besides the application's name and repository, the template asks for three
cluster values. Get each one from the cluster you are using:

| Field | Value | How to get it |
|---|---|---|
| Red Hat Dependency Analytics backend | `https://rhda-backend-trusted-profile-analyzer.<cluster domain>` | `oc get route rhda-backend -n trusted-profile-analyzer -o jsonpath='https://{.spec.host}{"\n"}'`. The field defaults to the hosted `https://rhda.rhcloud.com`: replace it, or the IDE plugin never asks this cluster's TPA ([dependency-analytics.md](dependency-analytics.md)) |
| Artifact Repository Manager | `Nexus` | The repository manager this bootstrap installs ([nexus.md](nexus.md)) |
| Artifact repository URL | `https://nexus-nexus.<cluster domain>/repository/maven-public/` | `oc get route nexus -n nexus -o jsonpath='https://{.spec.host}/repository/maven-public/{"\n"}'`. Keep the trailing slash and the `maven-public` group: it is the only one that resolves the Lightwell proxies, anonymously |

`<cluster domain>` is `oc get ingresses.config cluster -o jsonpath='{.spec.domain}'`.
A URL copied from another cluster (a CRC `apps-crc.testing` one, for instance)
passes the form and fails later, when Maven resolves.

Use the copy from [replicate.md](replicate.md) step 1 as the
application's repository, so the agent works on a repository it can push to.

### Trusted Profile Analyzer fields (SBOM upload from the application's CI)

The template also asks how the application's GitHub Action signs in to this
cluster's TPA and uploads its SBOM:

| Field | Value | How to get it |
|---|---|---|
| Trusted Profile Analyzer route | `https://server-trusted-profile-analyzer.<cluster domain>` | `oc get route -n trusted-profile-analyzer -o jsonpath='https://{.items[?(@.spec.to.name=="server")].spec.host}{"\n"}'` |
| SSO route | `https://sso.<cluster domain>` | The Keycloak host `make preflight` prints, the same as `platform.tpa.keycloak.host` in `deploy/values/local.yaml`. `oc get keycloak -A` finds the instance |
| SSO realm | `trustify` | The default of the field; the realm the TPA chart imports |
| SSO client id | `cli` | The default of the field; the client in Secret `oidc-cli` ([dependency-analytics.md](dependency-analytics.md)) |
| SSO client secret | Secret `oidc-cli`, key `client-secret` | Copy it without printing it: `oc get secret oidc-cli -n trusted-profile-analyzer -o jsonpath='{.data.client-secret}' \| base64 -d \| wl-copy` (Linux/Wayland; `pbcopy` on macOS), then paste it in the form |

The form stores the client secret as the GitHub Actions secret
`TPA_OIDC_CLIENT_SECRET` of the application's repository, never in the
repository. Never paste it into a chat, an issue or a commit.

