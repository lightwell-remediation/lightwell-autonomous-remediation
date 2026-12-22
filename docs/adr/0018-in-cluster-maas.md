# ADR-0018: Serve the Models Through a MaaS in the Pipeline's Cluster

## Status

Proposed

## Date

2026-12-17

## Layer

Platform

## Context

Every task of a run reads `MAAS_BASE_URL`, `MAAS_API_KEY` and `MAAS_MODEL` from
ONE Secret, `lightwell-maas` ([ADR-0007](0007-in-cluster-credential-delivery.md)).
Only the model changes per candidate (`--model-a`, `--model-b`, `--judge-model`).
That is a single endpoint per run. Mixing providers (Claude for one candidate,
GLM for the other, a third model as judge) needs ONE endpoint that fronts all of
them.

Two things made that visible on 2026-12-04 and 2026-12-17:

- **GLM through TMM directly fails to run an agent end to end.** The stream is
  complete (`message_stop`) but the connection never closes; a cluster Gateway
  cuts it at about 31 s, which costs about 31 s per agent turn. TMM also needs
  `Authorization: Bearer` and `x-api-key` together.
- **The Red Hat hosted MaaS takes `Authorization: Bearer` or `x-api-key`, the
  RHOAI 3.5 in-cluster MaaS takes `Authorization` only** (401 to `x-api-key`).
  The runtime now sends Bearer (`feat(agent-runtime)`, runtime image 2.4.0), the
  one header every endpoint in play accepts.

On `bhr6s` (RHOAI 3.5, OpenShift 4.22) a MaaS was installed by hand, in front of
GLM 5.3 Flash (TMM), Claude Sonnet 4.6 and Claude Opus 4.6 (the Red Hat hosted
MaaS), and a judged run completed with Sonnet and GLM as candidates and Opus as
judge (28 min, 14 of 14 tasks, the judge selected GLM). This ADR records what
that took so it can live in git instead of in scripts.

`deployments/platform/openshift-ai/values.yaml` keeps `aigateway: Removed` in the
DataScienceCluster, with the comment that "we consume an external MaaS instead".
This ADR reverses that.

## What the manual install needed (all verified on `bhr6s`)

| Piece | What | Notes |
|---|---|---|
| Red Hat Connectivity Link | `rhcl-operator`, channel `stable`, `AUTH_SERVICE_TIMEOUT=2s`; `Kuadrant` CR in `kuadrant-system` | brings Authorino and Limitador; Authorino TLS (`authorino-server-cert`) must exist |
| User Workload Monitoring | `cluster-monitoring-config` with `enableUserWorkload: true` | MaaS reads usage metrics |
| Database | PostgreSQL, Secret `maas-db-config` (`DB_CONNECTION_URL`) in `redhat-ai-gateway-infra` | the install used a dev-only `rhel9/postgresql-15` Deployment with a 5 Gi PVC |
| Gateway | `maas-default-gateway` in `openshift-ingress`, annotations `opendatahub.io/managed: "false"` and `security.opendatahub.io/authorino-tls-bootstrap: "true"` | exposed as a ClusterIP Service plus a re-encrypt Route (`ocproute` mode), publicly trusted cert, no cloud load balancer and no DNS work |
| DSC | `spec.components.aigateway.managementState: Managed` and `modelsAsAService: Managed` | the old `kserve.modelsAsService` is deprecated |
| Models | `ExternalProvider`, `ExternalModel`, `MaaSModelRef`, `MaaSAuthPolicy`, `MaaSSubscription` | one `ExternalModel` per model and protocol |
| Key | `maas-api` mints a key for a user in a group of the subscription | needs a user token, so a person runs it |
| Pipeline | `lightwell-maas`: `MAAS_BASE_URL` = the Route, `MAAS_API_KEY` = the minted key | |

## Options Considered

### Option 1: Keep consuming one external MaaS (status quo)

- **Pros:** nothing to install or run.
- **Cons:** one provider per run. GLM cannot be used through it (the stream
  defect and the two-header auth), so the multi-model story of Milestone 2 stays
  out of reach.

### Option 2: Install the MaaS platform in the cluster, in git

- **Pros:** one endpoint for every model and provider; a Gateway in front that
  closes a stream GLM leaves open (it cut it at about 31 s in the test, a
  bound rather than a cure); per-subscription token limits and usage; the same
  `Authorization: Bearer` contract as the hosted MaaS.
- **Cons:** five more components (RHCL, Kuadrant, Postgres, Gateway, DSC
  aigateway) and an operator that must be installed before the DSC reconciles;
  a database that is dev-grade unless one is provided; the key still needs a
  person.

### Option 3: A small proxy of our own (LiteLLM or similar)

- **Pros:** fewer moving parts.
- **Cons:** not a Red Hat product, and the project prefers Red Hat products
  (the RHOAI MaaS is one). Not evaluated in depth.

## Decision

Option 2, as an **opt-in** component: `platform.maas.enabled` (default `false`),
so a replicator who has a hosted MaaS and no need for mixed providers installs
nothing extra.

Planned shape, by sync wave, one Application each, nothing hand-applied:

1. `platform/rhcl` (wave -5): the operator Subscription, the `Kuadrant` CR.
2. `platform/maas-infra` (wave -3): the user-workload monitoring config, the
   database, the Gateway and its options ConfigMap.
3. `platform/openshift-ai`: `aigateway` becomes a value, `Managed` when
   `platform.maas.enabled`.
4. `platform/maas-models` (wave after the DSC is Ready): providers, models,
   `MaaSModelRef`s, the auth policy and the subscription.

Not in git, by [ADR-0007](0007-in-cluster-credential-delivery.md):

- Provider credentials (TMM and Red Hat MaaS keys): `make secrets` creates the
  `*-credentials` Secrets from `secrets/secrets.env`.
- The minted MaaS key: `make maas-key` mints it with the token of the login
  that runs make and `make secrets` writes `lightwell-maas`.

Model names follow the protocol, not the vendor: `glm-53-flash-messages` for the
`/v1/messages` entry of GLM, not `glm-53-flash-anthropic`.

## Consequences

- **Cost:** a run through the in-cluster MaaS adds one hop. Measured on `bhr6s`:
  a one-line call takes 1.2 s (GLM), 2.2 s (Sonnet) and 2.4 s (Opus), against
  8 s for a two-turn Claude Code session on Sonnet.
- **GLM is about 2x slower than Sonnet** in a run (patch about 9.5 min against
  about 5 min). The 31 s per turn is bounded by the Gateway but not removed.
  `CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS=10000` (Claude Code 2.1.210 or later)
  should lower it and is not wired in yet.
- **The database is the weak point.** The dev Postgres is not backed up, not
  highly available and not supported. Use an external or operator-managed one
  for anything that outlives a demo, and say so in the chart README.
- **ArgoCD ownership of the DSC.** `platform-openshift-ai` owns the DSC with
  `selfHeal: true`, so the aigateway field has to be in the chart, never patched
  by hand: a patch is reverted.
- **Open questions, not decided here:**
  - How the minted key is renewed. `make maas-key` (run by `deploy-all`) mints
    it with the login that runs make, for `MAAS_KEY_TTL` (90 days by default,
    accepted by maas-api on bhr6s, RHOAI 3.5, 2026-12-17). Renewal is the same command,
    run by a person; whether a ServiceAccount token could do it from a Job was
    not checked.
  - Whether Claude Code should learn GLM's context window: it does not
    recognize the model id and assumes 1M tokens, so automatic compaction may
    not trigger on a long session. No error was seen in the run, but one run is
    not evidence.
  - Whether the `rhcl-operator` channel and the Authorino TLS bootstrap can be
    declared without a post-install step.

## Demo Impact

The dual-agent run of the demo can use a different vendor per candidate and a
third for the judge, and show the real selection, instead of two Claude models.

## Validation

Manual, `bhr6s` (OpenShift 4.22.25, RHOAI 3.5), 2026-12-17:

- [x] All four models Ready in the catalogue; short `/v1/messages` call works
  for GLM, Sonnet and Opus, and `/v1/chat/completions` for GLM, with
  `Authorization: Bearer` only.
- [x] Claude Code through the MaaS: Sonnet 8 s, GLM 66 s, no retry or error
  lines either way.
- [x] A judged run: Sonnet and GLM candidates, Opus judge, 28 min, 14 tasks
  succeeded, the judge selected GLM, the PR was opened and then closed unmerged.
- [x] Installed from git on the same cluster, 2026-12-17: `platform-maas-infra`
  and `platform-maas-models` synced from the branch, `aigateway` `Managed`
  from the chart, the four models `Ready`, the hand-applied objects removed,
  a key minted for the git-managed subscription, and a second judged run with
  `glm-53-flash-messages` as candidate b (the judge delivered b again). The
  Route and the Authorino TLS already existed from the manual install, so the
  `maas-finish` Job only ran its idempotent path. It first hung because its
  Role lacked `watch`/`list` for `oc wait`; fixed by polling with `get`.
- [x] `make maas-key FORCE=1` on `bhr6s`: minted a 90 day key with the login's
  token, wrote it to `secrets.env` and applied the Secrets (the unattended
  `deploy-all` chain was not run end to end).
- [ ] From scratch on a cluster that never had the manual install (the Job
  creating the Route and Authorino TLS). First attempt, `fzl25`, 2026-12-22:
  Route, Authorino TLS and the subscription came up, but every authenticated
  call returned 500 because `odh-model-controller` had skipped the Authorino
  TLS EnvoyFilter before TLS was on. Fixed by hand with an annotation on the
  Gateway, and `maas-finish` now does it
  ([workarounds](../workarounds.md#odh-model-controller-builds-the-authorino-tls-envoyfilter-only-once)).
- [ ] `make validate` covers the MaaS (the catalogue answers, a model replies).

## Related Decisions

- [ADR-0002](0002-claude-code-maas-harness.md): the harness and its MaaS contract.
- [ADR-0006](0006-cluster-bootstrap-topology.md): bootstrap topology (the DSC is owned by an ArgoCD Application).
- [ADR-0007](0007-in-cluster-credential-delivery.md): credentials reach the cluster through `make secrets`.
- [ADR-0014](0014-dual-candidate-orchestration.md) and [ADR-0015](0015-llm-as-a-judge-runtime-role.md): the models the dual-agent run and the judge use.

## References

- [Red Hat OpenShift AI documentation](https://docs.redhat.com/en/documentation/red_hat_openshift_ai/)
  (the MaaS install steps were followed from the RHOAI 3.5 product and not
  re-read for this ADR; check them before implementing)
