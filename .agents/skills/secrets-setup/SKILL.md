---
name: secrets-setup
description: >-
  Create and validate secrets/secrets.env from secrets.template.env for the
  Lightwell Autonomous Remediation project. Use when setting up the cluster,
  before running the agent runtime, when the user asks to configure secrets
  or credentials, or when run-agent.sh exits 2 on a missing variable.
---

# Secrets Setup

Bootstrap the credentials the agent runtime reads at launch.
**Never commit** `secrets/secrets.env` — `.gitignore` covers it with `*.env`.

**Template:** `secrets/secrets.template.env`
**Consumer:** `agent-runtime/run-agent.sh` (contract: `specs/platform/agent-runtime.spec.md`)

## When to use

| Trigger | Action |
|---|---|
| First local run or first cluster deploy | Copy template → fill required keys |
| `run-agent: <VAR> is not set` (exit 2) | Fill the missing key |
| User asks "configure secrets" / "credenciales" | Run this workflow |

## Workflow

```
Secrets setup:
- [ ] 1. Copy template to secrets.env (if missing)
- [ ] 2. Fill required keys
- [ ] 3. Validate (no values printed)
- [ ] 4. Confirm the file is untracked
```

### 1. Copy template

```bash
cp secrets/secrets.template.env secrets/secrets.env
chmod 600 secrets/secrets.env
```

### 2. Keys

Required — `run-agent.sh` exits 2 if any is unset or still `CHANGE_ME`:

| Variable | Purpose |
|---|---|
| `MAAS_BASE_URL` | MaaS gateway base URL, no trailing `/v1` |
| `MAAS_API_KEY` | MaaS API key, sent as `Authorization: Bearer` |
| `MAAS_MODEL` | Primary model alias from the MaaS catalog |

Required for repository delivery — without them the runtime finds no checkout
and exits 2 rather than running green against an empty directory:

| Variable | Purpose |
|---|---|
| `GITHUB_TOKEN` | Fine-grained PAT scoped to `APP_REPO`: Contents RW, Pull requests RW, Metadata R. Other applications named with `--repo` take theirs from `lightwell-github-<owner>-<repo>` when it exists, and this one otherwise. Developer Hub does not use it (`RHDH_GITHUB_TOKEN`) |
| `APP_REPO` | Default application repository to remediate, as `owner/repo` ([ADR-0011](../../../docs/adr/0011-target-repository-run-parameter.md)) |

Required before the Developer Hub instance. Create both applications first
([share credentials with GitHub](https://docs.redhat.com/en/documentation/red_hat_developer_hub/2.1/get_started-proc_share_secrets_with_github)).
`make secrets` writes them to `rhdh-github`. Quote `GITHUB_APP_PRIVATE_KEY`:

| Variable | Application |
|---|---|
| `GITHUB_APP_CLIENT_ID_AUTH`, `GITHUB_APP_CLIENT_SECRET_AUTH` | OAuth app, authentication |
| `GITHUB_APP_APP_ID_INTEGRATION`, `GITHUB_APP_CLIENT_ID_INTEGRATION`, `GITHUB_APP_CLIENT_SECRET_INTEGRATION`, `GITHUB_APP_PRIVATE_KEY` | GitHub App, organization import, discovery and publish |
| `RHDH_GITHUB_TOKEN` | The integration's token (`integrations.github.token`): a long-lived fine-grained PAT on the organization, All repositories (permissions in `secrets.template.env`). Not `GITHUB_TOKEN`, which is one hour and one repository |
| `RENOVATE_WEBHOOK_SECRET` | Leave `CHANGE_ME`. Shared secret of the Renovate trigger webhook: `make secrets` keeps the value already in `lightwell-renovate-webhook` or generates one, writes it back here and applies it; each application repository's webhook uses the same value ([ADR-0021](../../../docs/adr/0021-renovate-pull-request-trigger.md)) |
| `secrets/github-app.env` (`GH_APP_ID`, `GH_APP_PRIVATE_KEY_FILE`) | Optional, separate file. The GitHub App of `provision-app-repo`; `make secrets` stores its id and key in `lightwell-github-app`, which the Renovate pipeline mints its per-repository tokens from ([ADR-0021](../../../docs/adr/0021-renovate-pull-request-trigger.md)) |

Generated on the cluster when TPA is in-cluster, not keys in this file.
`make secrets` creates Secret `rhda-backend-postgresql` and ConfigMap
`ingress-ca` in `trusted-profile-analyzer`, and leaves an existing database
Secret alone. Dependency Analytics also reads the TPA `oidc-cli` secret
([ADR-0017](../../../docs/adr/0017-dependency-analytics-tpa-front-end.md)).

Lightwell credentials. Path B leaves them empty. They reach Nexus only:
`make secrets` writes Secret `nexus-lightwell` and ConfigMap
`nexus-lightwell-repos` in the `nexus` namespace when `LW_USERNAME`,
`LW_PASSWORD`, `LW_MAVEN_REPO_URL` and `LW_MAVEN_VALIDATED_REPO_URL` are set.
The pipeline resolves Maven through Nexus and holds no Lightwell credential;
Secret `lightwell-lightwell` keeps only `LW_OSV_BASE_URL`
([ADR-0019](../../../docs/adr/0019-nexus-lightwell-maven-front-end.md)).
The charts do not render those values.

| Variable | Purpose |
|---|---|
| `LW_USERNAME` | Lightwell account. Copied into `nexus-lightwell` only |
| `LW_PASSWORD` | Password for that account. Same Secret. Never printed |
| `LW_MAVEN_REPO_URL` | Remediated Maven repository. Nexus stores it as ConfigMap key `remediated`. Local runs (`run-agent.sh` with podman) still read it through the application's `settings.xml` |
| `LW_MAVEN_VALIDATED_REPO_URL` | Validated Maven repository. Not derived from the remediated URL. Nexus stores it as ConfigMap key `validated`. Empty skips both Nexus objects |
| `LW_OSV_BASE_URL` | OSV records. Not a Maven repository, so Nexus does not proxy it |

Optional — the runtime has a default for each:

| Variable | Default |
|---|---|
| `MAAS_SMALL_MODEL` | falls back to `MAAS_MODEL` |
| `GIT_AUTHOR_NAME` / `GIT_AUTHOR_EMAIL` | `lightwell-agent` identity |
| `MAX_TURNS` | 25 in the script, 40 in the template |
| `CLAUDE_CODE_MAX_OUTPUT_TOKENS` | 2048 — see `docs/agent-runtime.md`, Known limitations |

### 3. Validate (no secret values in output)

No placeholder left behind:

```bash
grep -c '^[A-Z_]*=CHANGE_ME$' secrets/secrets.env   # must print 0
```

The pinned model still exists in the catalog — a stale alias surfaces at
runtime as an unknown-model error that reads like a gateway failure:

```bash
set -a; source secrets/secrets.env; set +a
curl -s -H "Authorization: Bearer $MAAS_API_KEY" "$MAAS_BASE_URL/v1/models" \
  | grep -o "\"id\":\"$MAAS_MODEL\""                 # must print a match
```

The PAT reaches the repository with the scopes the agent needs:

```bash
GH_TOKEN="$GITHUB_TOKEN" gh repo view "$APP_REPO" --json viewerPermission
```

### 4. Pre-commit gate

```bash
git status --porcelain secrets/secrets.env           # must print nothing
```

Before any commit touching env files, run the `no-secrets` skill.

## In-cluster

The same variables are mounted as a Kubernetes Secret rather than a file —
`run-agent.sh` skips `secrets.env` when it is absent and reads the environment.
Keys and names are identical, so a local run and a pipeline run resolve the
same configuration. Provisioning that Secret is a Phase 0.5 task; see
`docs/ROADMAP.md` and the `cluster-bootstrap` skill.

## Expected result

- `secrets/secrets.env` exists locally, mode 600, no `CHANGE_ME` left
- `git status` does not show it
- `agent-runtime/run-agent.sh --task "..."` gets past configuration checks

## Troubleshooting

| Symptom | Fix |
|---|---|
| `run-agent: MAAS_BASE_URL is not set` | Key missing or still `CHANGE_ME` in `secrets/secrets.env` |
| `no GITHUB_TOKEN configured` | PAT missing — repository delivery is disabled |
| `no git checkout in .workspace/repo` | `APP_REPO` unset, or `--no-clone` with an empty workspace |
| Unknown-model error at runtime | `MAAS_MODEL` no longer in the catalog — re-run the step 3 check |

## Related skills

- `provision-app-repo` creates the per-deployment `APP_REPO` and mints `GITHUB_TOKEN` (no PAT by hand)
- Scan before commit: `no-secrets`
- Deploy platform: `cluster-bootstrap`
