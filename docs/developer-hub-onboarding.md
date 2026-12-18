# Onboard an application with Developer Hub

Red Hat Developer Hub ([ADR-0016](adr/0016-red-hat-developer-hub.md)) is where an
application is created from a software template and where its remediation
pipelines show up. This guide takes one application from the template to a pull
request from the agent.

Validated on `cluster-7t7sb`, 2026-12-18: OpenShift 4.22.25, Red Hat Developer Hub
operator `rhdh-operator.v2.1.0` (channel `fast-2.1`), Trusted Profile Analyzer
`rhtpa-operator.v3.1.3`. What was not run is marked **not validated**.

## Overview

| Step | Who | Result |
|---|---|---|
| 1. OAuth application | you, once per cluster | sign-in to Developer Hub |
| 2. Personal access token | you, once | the template can create repositories |
| 3. Create the application | you, in the portal | a repository with the application and its `catalog-info.yaml` |
| 4. Register its inventory | `tpa-onboard.sh` | a baseline in Trusted Profile Analyzer |
| 5. Remediate | `run-remediation.sh --repo` | a pull request on that repository |

Step 5 needs no manual token. `run-remediation.sh --repo` mints one scoped to
that repository and writes it to the Secret `lightwell-github-<owner>-<repo>`
(`scripts/provision-app-repo.sh`, [ADR-0012](adr/0012-per-deployment-app-repo-and-github-app-token.md)).

## Prerequisites

- The cluster is bootstrapped ([deploy/README.md](../deploy/README.md)) and
  `platform-rhdh` is `Synced` and `Healthy`.
- Trusted Profile Analyzer has the Lightwell records: `make -C deploy tpa-dataset-load`
  and `make -C deploy tpa-load` ([workarounds](workarounds.md)).
- `secrets/github-app.env` exists, for the per-application token
  ([provision-app-repo skill](../.agents/skills/provision-app-repo/SKILL.md)).
- `secrets/secrets.env` has the Developer Hub variables, none left as `CHANGE_ME`.
  `make secrets` writes them to the Secret `rhdh-github` in `rhdh-idp`:

  | Variable | Used for |
  |---|---|
  | `GITHUB_APP_CLIENT_ID_AUTH`, `GITHUB_APP_CLIENT_SECRET_AUTH` | sign-in, from the OAuth application (step 1) |
  | `GITHUB_TOKEN` | publishing, from the token of step 2 |
  | `GITHUB_APP_APP_ID_INTEGRATION`, `GITHUB_APP_CLIENT_ID_INTEGRATION`, `GITHUB_APP_CLIENT_SECRET_INTEGRATION`, `GITHUB_APP_PRIVATE_KEY` | required by `setup-secrets.sh`, **not read by the portal today**: the app config has the GitHub App block commented out, and publishing uses `GITHUB_TOKEN` |

  `GITHUB_TOKEN` is also the token of the default `lightwell-github` Secret, the
  one an agent run uses for an application that has no Secret of its own. With
  the token of step 2 there, that default is broad. A run with `--repo` does not
  use it.

## 1. The OAuth application, once per cluster

In the GitHub organization that owns it: Settings → Developer settings → OAuth
Apps. A GitHub OAuth application has **one** callback URL, so a second cluster
needs its own application (or the URLs changed again).

| Field | Value |
|---|---|
| Homepage URL | `https://backstage-developer-hub-rhdh-idp.<apps domain>` |
| Authorization callback URL | the same host plus `/api/auth/github/handler/frame` |

`<apps domain>` is `oc get ingresses.config cluster -o jsonpath='{.spec.domain}'`.
The host is the route the operator creates, `backstage-<instance>-<namespace>`
(`developer-hub` in `rhdh-idp` with the chart's values). Generate a new client
secret: an existing one cannot be read again. The callback path is the one in the
[Backstage GitHub provider docs](https://backstage.io/docs/auth/github/provider/).

## 2. The personal access token

The template calls `publish:github`, which creates the repository. Per the
[Backstage integration docs](https://backstage.io/docs/integrations/github/locations/)
a classic token needs `repo`, and `workflow` when the template ships workflows,
which this one does (`.github/workflows/sbom.yml`, `upload-sbom.yml`).

- Your user must be able to create repositories in the target organization, and
  the token authorized for it if the organization enforces SSO.
- The token needs the longest expiry you accept. Check it:

  ```bash
  curl -sS -D - -o /dev/null -H "Authorization: Bearer $GITHUB_TOKEN" https://api.github.com/user \
    | grep -i -E '^(x-oauth-scopes|github-authentication-token-expiration)'
  ```

  Expected: `x-oauth-scopes: repo, workflow` and the expiry date. A token from
  `provision-app-repo` (`ghs_…`) does **not** work here: it lasts one hour and has
  no `Administration` permission.

The repositories are created in your name, because the token is yours.

## 3. Create the application

In the portal: Create → **Apache CXF Hello World**.

| Field | Value |
|---|---|
| Name | repository name |
| GitHub organization | default `lightwell-remediation`. The field is free text: the token decides which organizations work |
| Red Hat Dependency Analytics backend | `https://rhda-backend-trusted-profile-analyzer.<apps domain>`, the `rhda-backend` route ([dependency-analytics.md](dependency-analytics.md)) |

The template publishes the repository as **public** (`repoVisibility: public`, in
`rhdh-catalog`), commits the skeleton and registers the component in the catalog.
A public repository is fine with Lightwell records: the pull request shows the
rebuild's version and the advisory id, and both are published in osv.dev (the
Trusted Profile Analyzer importer `redhat-lightwell-osv-dev` reads the same
source). It is still a copy to remediate, not the template: delete the
`remediate/*` branch after every run, or the next run starts from the answer.

Expected: the repository exists with a commit by the scaffolder, and the
`Generate SBOM` workflow starts on the push.

## 4. The inventory

The pipeline compares against a baseline registered in Trusted Profile Analyzer.
It is registered once per application:

```bash
scripts/tpa-onboard.sh --app <owner>/<repo>
```

Expected: `registered urn:uuid:…` and the list of vulnerabilities that affect it.

It reads `sbom.json` from the repository. The `Generate SBOM` workflow writes
it, and builds with `mvn -s settings.xml`, which reads the Lightwell Maven
repository with the Actions secrets `LW_USERNAME` and `LW_PASSWORD`. A new
repository has neither unless the organization shares them: the build fails with
`401 Unauthorized` on the parent POM and there is no `sbom.json`. On
`cluster-7t7sb` one repository built without secrets of its own and another did
not, and the cause was not found. Two ways out, neither of which puts Lightwell
credentials in a public repository:

- Share the secrets from the organization, limited to the repositories that need them.
- Upload an inventory you have: `scripts/tpa-onboard.sh --app <owner>/<repo> --file <sbom.json>`.
  The `--file` option exists in the script. **Not validated** with another
  application's file.

## 5. Remediate

Find the record for the version the application builds with (the line of
`cxf-rt-rs-security-oauth2` in its `pom.xml`):

```bash
scripts/find-lightwell-record.sh CVE-2026-68079
scripts/run-remediation.sh RHLW-2026-2d8697b26ccd16c3 --vulnerability CVE-2026-68079 \
  --repo <owner>/<repo> --no-follow
```

The script prints four `ok` lines (the token reads that repository, can write
contents and pull requests, sees no other private repository and cannot write to
the template), then the name of the PipelineRun. Follow it in the console under
Pipelines, project `lightwell-agents`. On the validation cluster it took about
13 minutes and ended `Succeeded` with a pull request.

A dual run is the same command with `--judged`
([dual-agent-run.md](dual-agent-run.md)). **Not validated** on an application
created from the template.

After every run: do not merge the pull request, close it and delete its
`remediate/*` branch ([replicate.md](replicate.md)).

## The outcome `not-demonstrable`

The `demonstrate` phase writes a test that fails while the defect is present. When
the application never runs the vulnerable code, no honest test exists. The phase
ends `terminal-state=not-demonstrable` with exit 0, the pipeline goes on, and the
pull request says the remediation rests on non-regression evidence. It changes
`pom.xml` and `sbom.json` only, with no test.

That is what happened on the first application created from the template: the
four CVEs in the record are in authorization-code classes, and the application
did not configure that flow. It is not a failure of the run.

## Verify

```bash
oc get application platform-rhdh -n openshift-gitops         # Synced / Healthy
oc get backstage -n rhdh-idp                                 # developer-hub
oc get route -n rhdh-idp                                     # the host of step 1
oc get pipelinerun -n lightwell-agents                       # the run of step 5
gh pr list -R <owner>/<repo>                                 # the pull request
```

## Troubleshooting

Errors met on the validation cluster:

| Symptom | Cause | Fix |
|---|---|---|
| `platform-rhdh` stays `Progressing`, no `Backstage` resource, claim `dynamic-plugins-root` `Pending` | The claim was in an earlier sync wave than the `Backstage` resource and the StorageClass is `WaitForFirstConsumer` | Fixed in `main` by [#13](https://github.com/lightwell-remediation/lightwell-autonomous-remediation/pull/13). On a cluster that already has the stuck sync, terminate the operation after the Application tracks the fix |
| `make maas-key` fails: "the MaaS subscription or its policy is not Active" | The Kuadrant operator started before the Gateway API provider | [workarounds.md](workarounds.md#the-kuadrant-operator-starts-before-the-gateway-api-provider-exists) |
| `Generate SBOM` fails with `401` on `spring-boot-starter-parent` | No `LW_USERNAME` and `LW_PASSWORD` in the repository | Step 4 |

## References

- [Enable GitHub authentication (Red Hat Developer Hub 2.1)](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/get_started-proc_enable_authentication_with_github)
- [Backstage: GitHub authentication provider](https://backstage.io/docs/auth/github/provider/)
- [Backstage: GitHub locations, token scopes](https://backstage.io/docs/integrations/github/locations/)
- [Backstage: GitHub Apps permissions for publishing](https://backstage.io/docs/integrations/github/github-apps/)
- [ADR-0016: Red Hat Developer Hub](adr/0016-red-hat-developer-hub.md), [ADR-0012](adr/0012-per-deployment-app-repo-and-github-app-token.md)
- [`developer-hub.spec.md`](../specs/devsecops/developer-hub.spec.md)
