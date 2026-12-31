# Removing the pipeline started by hand

Since 2026-12-31 a Renovate pull request is the demo's main path
([renovate-trigger.md](renovate-trigger.md), [ADR-0021](adr/0021-renovate-pull-request-trigger.md)).
The pipelines started by hand with a vulnerability record, `remediate` and
`remediate-judged`, which open their own `remediate/*` pull request, are kept
as [replicate.md — Annex A](replicate.md#annex-a--the-pipeline-started-by-hand).
This is the inventory of what goes when they are removed, and of what must
stay because the Renovate pipelines reuse it. Nothing here is removed yet.

Inventory taken on 2026-12-31 from the rendered chart (which Task each
Pipeline references) and from the scripts and runtime files that name them.

## Before removing anything

| Prerequisite | Why |
|---|---|
| A replay scenario for `remediate-renovate` and `remediate-renovate-judged` | `scripts/test-pipeline.sh` replays only `remediate` and `remediate-judged`. It is today the only test of the shared Tasks (phase, baseline, patch-and-verify, the candidate stack) that spends nothing. Remove it and every change to those Tasks needs a paid run |
| Decide on path B, the application without Lightwell (`document-intake-service`) | It exists only as a manual run. Renovate in the templates proposes Lightwell rebuilds through Nexus, so without a Lightwell account there would be no path left |
| Spring Boot through Renovate | Validated only as a manual run ([spring-boot-app.md](spring-boot-app.md)) |
| Decide on the measurement harnesses `remediate-judge` and `remediate-patch` | They are not the manual path: they hold a judge's or a patch's inputs fixed so models can be compared (`test-judge.sh`, `test-patch.sh`). They do not depend on how a run starts, but they use `remediation-checkout` |
| The bootstrap's application repository | See [Bootstrap and secrets](#bootstrap-and-secrets): `lightwell-github` is still mounted by the Renovate runs |

## Chart — `deploy/gitops/deployments/agents/remediation-pipeline`

**Remove:**

| File | Object | Used only by |
|---|---|---|
| `templates/pipeline.yaml` | Pipeline `remediate` | — |
| `templates/pipeline-judged.yaml` | Pipeline `remediate-judged` | — |
| `templates/task-outcome.yaml` | Task `remediation-outcome` | `remediate` |
| `templates/task-judged-outcome.yaml` | Task `remediation-judged-outcome` | `remediate-judged` |
| `templates/task-claim-application.yaml` | Task `remediation-claim-application`, the refusing claim | `remediate`, `remediate-judged`. Renovate uses `remediation-renovate-queue`, which waits instead of refusing |
| `templates/task-checkout.yaml` | Task `remediation-checkout` | `remediate-judged`, and the harnesses `remediate-judge` and `remediate-patch`. Renovate's intake checks out on its own |

With the harnesses, if they go too: `pipeline-judge.yaml` and
`task-seed-judge-inputs.yaml` (`remediate-judge`), `pipeline-patch.yaml` and
`task-seed-patch-inputs.yaml` (`remediate-patch`).

**Keep — the Renovate pipelines use them:**

| Object | Used by |
|---|---|
| `remediation-phase` (roles analyze, demonstrate, judge) | both Renovate pipelines, `remediate-candidate` |
| `remediation-baseline`, `remediation-patch-and-verify`, `remediation-trace` | both Renovate pipelines, the candidates |
| `remediation-candidate`, `remediation-publish-base`, `remediation-collect-candidates`, `remediation-publish-judgement`, `remediation-settle-combination`, `remediation-adopt-candidate`, `remediation-cleanup-candidates` | `remediate-renovate-judged` |
| Pipelines `remediate-candidate` and `remediate-combination`, with `remediation-seed-candidate`, `remediation-seed-combination` and `remediation-export-candidate` | the children `remediate-renovate-judged` starts (`remediate-candidate` is the default of the candidate Task's `pipeline` parameter, so it does not show in the parent's spec) |
| `pvc-candidates.yaml`, `pvc-maven-cache.yaml`, `configmap-maven-settings.yaml` | the candidates' handoff, the Maven cache, the Nexus mirror |
| `rbac.yaml`: `lightwell-orchestrator`, `lightwell-run-claim`, `lightwell-tracer` | the trigger's `taskRunSpecs`: `lightwell-run-claim` runs the Renovate queue, whose pipeline task is still named `claim-application` |

Then `scripts/test-pipeline.sh` and the trigger-off comparison in the chart's
documentation change with them.

## Agent runtime — `agent-runtime/`

The `deliver` role is used only by `remediate` and `remediate-judged`:
Renovate's delivery is a deterministic Task (`task-renovate-deliver.yaml`,
`files/renovate/pr-section.js`), not an agent session.

**Remove** (then bump the image, `runtime-image-version` skill):

- `prompts/deliver.md`, `claude/settings.deliver.json`
- `lib/check-delivery.js`, `lib/judgement-section.js`, `lib/tpa-section.js`,
  `lib/tpa-verdict.js` (and its copy in the `Containerfile`), with
  `test/tpa.test.sh`
- the delivery branch of `run-agent.sh`: the `deliver` output gate, the pull
  request body session and `gh pr create`. Not `bump-version.js`: Renovate's
  delivery calls it too
- fixtures for delivery: `test/fixtures/delivery.delivered.json`,
  `pr-body.example.md`, `pr-narrative.example.json`, and the scenarios under
  `test/fixtures/scenarios/` once the replay above replaces them

**Keep:** the analyze, demonstrate, patch, verify, judge and
patch-combination roles, their prompts, permission policies and gates.

## Scripts

| Remove | What it is |
|---|---|
| `scripts/run-remediation.sh` | Starts `remediate` / `remediate-judged` from a record |
| `scripts/remediate.sh` | The phases in sequence on a laptop; `--replay` is step 0 of [replicate.md](replicate.md) and the README's quick start, which need a replacement |
| `scripts/test-run-remediation-record.sh` | Tests `run-remediation.sh --resolve-only` |
| `scripts/find-lightwell-record.sh` | Finds a record id to pass to `run-remediation.sh` |
| `scripts/model-campaign.sh` | Runs `run-remediation.sh` several times per model |
| `scripts/deliver-candidate.sh` | Runs the `deliver` role alone |
| `scripts/test-claim.sh` | Tests the refusing claim |
| `scripts/test-pipeline.sh` and `agent-runtime/test/fixtures/scenarios/` | Only after a Renovate replay exists (above) |
| `deploy/pipelineruns/` (`remediate.yaml`, `replay.yaml`, `osv/`) | PipelineRun examples and path B's record |

`scripts/test-judge.sh` and `scripts/test-patch.sh` go with their harnesses.
`scripts/test-candidate-cancel.sh` stays: it tests the candidate Task.

## Bootstrap and secrets

- **`lightwell-github` is still in use.** With the GitHub App set,
  `renovateTrigger.githubSecret` defaults to `secrets.github`
  (`lightwell-github`): the agent steps mount a `GITHUB_TOKEN` from it even
  though the Renovate run never uses it. To drop `APP_REPO`, `GITHUB_TOKEN`,
  the `lightwell-github` Secret and step 4 of `prepare-demo-cluster`
  (`provision-app-repo`), the phases must first stop mounting it on Renovate
  runs, and `deploy/scripts/validate.sh` must stop checking it (it does
  today). Same question as the ROADMAP item on the per-deployment
  application repository.
- `validate`'s smoke run uses the default model (`MAAS_MODEL`), not the
  pipeline: unaffected.

## Documentation

- [replicate.md](replicate.md): Annex A goes; step 0 needs the Renovate
  replay.
- [orchestration.md](orchestration.md) and [dual-agent-run.md](dual-agent-run.md):
  rewrite around the Renovate pipelines. The candidate, judge, combination
  and handoff parts still apply.
- [target-app.md](target-app.md) (path B) and
  [spring-boot-app.md](spring-boot-app.md): depending on the decisions above.
- `specs/devsecops/pipeline.spec.md`: the requirements on a run started from
  a record and on opening its own pull request.
- `README.md`, `AGENTS.md` (architecture and tech stack), `docs/agent-runtime.md`
  (the deliver role, `scripts/check-docs-sync.sh` checks it).
- Do not edit: ADRs (supersede them instead, ADR-0009, ADR-0014 and ADR-0015
  describe the manual pipelines), `docs/submission-checklist.md` and
  `docs/measurements/`, which record what was true then.
