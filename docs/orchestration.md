# Orchestration — the Tekton Pipeline

How the remediation phases are sequenced in the cluster: deploying the
Pipeline, running it, and testing it without spending anything.

- Behaviour contract: [`orchestration-strategy.spec.md`](../specs/agents/orchestration-strategy.spec.md)
- Decision and trade-offs: [ADR-0009](adr/0009-tekton-pipeline-orchestration.md)
- The runtime each phase invokes: [`agent-runtime.md`](agent-runtime.md)
- The dual-agent run, `remediate-judged`: [below](#the-dual-agent-run),
  [`dual-agent.spec.md`](../specs/agents/dual-agent.spec.md),
  [ADR-0014](adr/0014-dual-candidate-orchestration.md),
  [ADR-0015](adr/0015-llm-as-a-judge-runtime-role.md)

## The sequence

```
claim → analyse → remediable? → baseline → green? → demonstrate → patch+verify → deliver
                      │ no                    │ no                     ↺ once                 │
                      ↓                       ↓                                               ↓
              nothing to do, run       red baseline, run                    pull request, run
              succeeds unchanged       fails unchanged                      succeeds
```

Each phase is a Task; each gate is a `when` expression on the previous
phase's terminal state. Patching and verification are one Task with
`retries: 1`, because they retry together. `demonstrate` also has
`retries: 1`, for one failure only: a reply refused for exceeding the output
cap ([agent-runtime.md — Known limitations](agent-runtime.md#known-limitations))
on a checkout the session left untouched. Every other failure leaves a
sentinel in `out/`, and the second attempt exits without starting a session.
The same refusal during `patch` is re-run once inside the step instead, when
the session left the tree as it found it: the Task's own retry stays reserved
for a regression that verification reports.

There is no `sbom` task: the application repository regenerates its own
bill of materials with a GitHub Action when the pull request is opened, so the
pipeline does not build one. What the runtime does add to the pull request is
a version: after the remediation commit, `deliver` adds a second commit,
`chore(release): set version …`, that sets a fourth component of the pom's
project version to the short hash of the remediation commit (`1.0.1` →
`1.0.1.9c1d7e2`, `1.0.1-SNAPSHOT` → `1.0.1.9c1d7e2-SNAPSHOT`). A hash cannot
collide the way a counter would when two remediations start from the same
release, and it names the commit the build came from. An existing fourth
component is replaced; MAJOR.MINOR.PATCH are never touched
(`agent-runtime/lib/bump-version.js`). A project whose version is inherited or
a property gets no second commit.

`trace` runs in `finally`, beside `outcome`, so a failed run is traced too.
It sends each session's transcript to the configured tracing backend and
never fails the run ([ADR-0010](adr/0010-agent-tracing.md)).

Only `claim` and `outcome` run on the `cli` image. Everything else uses the
agent image, including `baseline`, which runs no session at all:
the baseline and the post-change suite are compared against each other, so both have to come from
one toolchain.

## The dual-agent run

`remediate-judged` is a second way to run a remediation, next to `remediate`,
which it does not change: one checkout and baseline, two candidates in
parallel as PipelineRuns of their own (`<run>-a`, `<run>-b`), a judge, a
third child for a combination when the judge asks for one (`<run>-c`), and at
most one pull request.

```bash
scripts/run-remediation.sh <record> --judged
```

Task by task, how it ends, the handoff, reading and testing it:
[dual-agent-run.md](dual-agent-run.md).

## Deploying

ArgoCD reconciles the chart, as the `agents-remediation-pipeline` Application
of the app-of-apps (`make deploy-all`), since 2026-10-27. Until then it was a
Helm release applied by hand, which is why the runtime's version had to be
written in three places; now `bootstrap-infra` passes it from
`agents.runtimeImage.version`, and the chart refuses to render without it.

It creates five Tasks, the Pipeline, the dependency cache claim, and a
service account with `get`/`list` on `pipelineruns` for the claim task alone.
The cache claim carries `argocd.argoproj.io/sync-options: Prune=false,Delete=false`,
so neither a prune nor deleting the Application throws away a warm cache.
Chart values other than the image go under
`agents.remediationPipeline.values` in `bootstrap-infra`. To try a runtime
change, run once on a `wip-` image rather than editing the chart:
`scripts/run-remediation.sh <record> --image <ref>`.

A cluster that installed the chart with Helm before: once ArgoCD has adopted
the objects, drop the Helm release record without touching them,
`oc delete secret -n lightwell-agents -l owner=helm,name=remediation-pipeline`,
so a later `helm uninstall` cannot remove what ArgoCD now owns.

## Testing it for nothing

Every phase is a document in and a document out, so the whole sequence
replays from recorded documents with no session started.

```bash
scripts/test-pipeline.sh            # every scenario on the cluster: six for remediate, eight judged-*
scripts/test-pipeline.sh delivered  # one of them
scripts/test-claim.sh               # one run per application, across pods
scripts/test-candidate-cancel.sh    # cancelling a TaskRun reaches its script (judged runs stop their candidates)
```

`test-pipeline.sh` asserts the run's status, **which tasks were skipped**, and
how many attempts patching took. The skip list is the half that matters: a run
that succeeds having skipped the work looks identical from the status alone.

The same scenarios go through the local sequencer, which needs no cluster and
no container:

```bash
scripts/remediate.sh --replay agent-runtime/test/fixtures/scenarios/delivered
```

Scenarios and what each covers:
[`agent-runtime/test/fixtures/scenarios/README.md`](../agent-runtime/test/fixtures/scenarios/README.md).

## Measuring the patch stage

Patching is the least stable phase, and a full run spends twenty to thirty
minutes and two sessions before it starts. `remediate-patch` runs only patch
and verify, with the same Task and the same one retry, from recorded inputs:
checkout and baseline are real, the recorded test is placed and **measured**
(a test that passes on this checkout stops the run), and nothing is pushed.
Its status is the verification's.

```bash
scripts/test-patch.sh --repo <owner>/<copy-of-the-cxf-template>            # one run, ~5 minutes
scripts/test-patch.sh --repo <owner>/<copy> --runs 5 --model claude-sonnet-4-6  # five at once
```

It ends with one line per run and per attempt — patch turns, how the session
stopped, denied tool calls, the patch state and the verification — and
`k of N verified`. Measure before and after any change to a prompt, a policy
or the harness flags: run to run variance is large, so one run proves little.

The runs carry `lightwell.dev/patch-of`, not `lightwell.dev/application`, so
they never hold the claim a real run on the same application takes. Inputs:
[`agent-runtime/test/fixtures/patch-inputs/`](../agent-runtime/test/fixtures/patch-inputs/README.md).
Contract: [orchestration-strategy.spec.md — The Patch Stage Can Be Measured on Its Own](../specs/agents/orchestration-strategy.spec.md).

## Measuring the judge

`remediate-judge` runs only the judge, over a recorded pair of candidates:
`candidates/<name>/` as `collect` leaves it in a dual-agent run, captured from
that run's workspace while its judge ran. Nothing is combined or pushed. Its
status is the judge's.

```bash
scripts/test-judge.sh --repo <owner>/<repo> \
  --fixture agent-runtime/test/fixtures/judge-inputs/<name> \
  --model glm-5-3-messages,inkling-2-small-messages --node-selector node-role.kubernetes.io/master=
```

It ends with one line per run: model, verdict, turns, and which candidate was
selected (or the base and fallback of a combination), next to the verdict of
the run the candidates came from. Inputs:
[`agent-runtime/test/fixtures/judge-inputs/`](../agent-runtime/test/fixtures/judge-inputs/README.md).
Contract: [orchestration-strategy.spec.md — The Judge Can Be Measured on Its Own](../specs/agents/orchestration-strategy.spec.md).

## Setting the namespace up

Two prerequisites, both of which fail in misleading ways if skipped:

| Missing | What it looks like |
|---|---|
| The Lightwell proxies in Nexus `maven-public` (both repository URLs and the credentials in `secrets.env`, then `make secrets`). The pipeline resolves every artifact through Nexus and holds no Lightwell credential ([ADR-0019](adr/0019-nexus-lightwell-maven-front-end.md)) | `verify` fails with a Maven resolution error that reads like a bad patch |
| An image built from the current `agent-runtime/` | `run-agent.sh` rejects a role, or a gate module is "not found" |

```bash
scripts/push-secrets.sh                     # all three Secrets, from secrets.env
scripts/build-runtime-image.sh              # only if <version> is missing
scripts/build-runtime-image.sh --from-dir   # try the working tree, unpushed
```

The runtime is versioned (`agents.runtimeImage.version`), the cluster's build
publishes it as `lightwell-agent-runtime:<version>`, and ArgoCD hands the
Pipeline the same tag, so nothing needs a `--set`. A change to `agent-runtime/`
bumps the version — the `runtime-image-version` skill does it and
`scripts/check-image-version.sh` holds it to that. `--from-dir` builds the
working tree as a `wip-` tag through a throwaway BuildConfig, so the version
tag is never overwritten, and prints the `run-remediation.sh --image` line to
try it on one run.

## A real run

```bash
scripts/run-remediation.sh lightwell/datasets/osv/GHSA-7mxw-qv85-693m.json --vulnerability CVE-2026-68079  # path A
scripts/run-remediation.sh deploy/pipelineruns/osv/GHSA-hfrx-6qgj-fp6c.json  # path B
```

It starts the run, waits, and prints each task's status. The record is a
file in `lightwell/datasets/osv`, another file, a URL, or a Lightwell id:

- A **file in `lightwell/datasets/osv`**, named by its path or by its id
  (`GHSA-7mxw-qv85-693m`), is mounted as a ConfigMap. The run does not fetch
  the public record, which does not carry the Lightwell rebuild versions.
  A file there with one CVE alias supplies `--vulnerability` when the flag
  is omitted.
- Any other **file** is mounted the same way. The run does not depend on the
  record's source being reachable, and the same record replays later.
- A **URL** is fetched by the first phase into the run's workspace, with the
  Lightwell credentials when they are set and without them for a public
  source such as osv.dev. The later phases read that copy, so one run is one
  request.
- A **Lightwell id** that is not in the dataset becomes a URL under
  `LW_OSV_BASE_URL` from the `lightwell-lightwell` Secret. The CVE in the id
  becomes the run's `vulnerability` parameter: the record Lightwell serves
  bundles every CVE fixed by the same rebuild, and the analysis is held to
  the one the run is for.
- An **OSV id** with no file in the dataset is fetched from the public
  registry (`OSV_API_URL`, osv.dev by default), with no credentials. The
  Lightwell credentials only ever go to the Lightwell host.

The two paths, and which application each runs against:
[replicate.md](replicate.md).

**`--branch` picks the base**, and so the branch the pull request is opened
against. The default branch is the right one for both templates: the CXF demo
is published with its vulnerable path reachable (all four advisories live in
the authorization server, and a tree that never reaches it ends honestly in
`not-reachable`).

`deploy/pipelineruns/remediate.yaml` is the same thing as a manifest, for
when something needs to be edited by hand.

## Things that cost time to find

**`helm upgrade` kept the last `--set`** while the chart was a Helm release:
an upgrade that passed none still served the previous override and reported
`STATUS: deployed` while disagreeing with git. It bit us testing a `wip-`
image. One reason the chart moved under ArgoCD, which compares with git on
every sync.

**A reused tag is not immutable.** With `IfNotPresent` a node keeps serving
the layer it cached first, so rebuilding under the same tag changes nothing —
the symptom was a module the image demonstrably contained. The tag is now the
runtime's version, bumped whenever the image changes and never rebuilt with
other contents (`scripts/check-image-version.sh`).

**`oc start-build --from-dir` ignores `.dockerignore`.** It tars the whole
directory, so it trips over `.workspace/` — owned by the container's mapped
UID after any local run — and fails with a permission error that looks like a
cluster problem. The script builds a context holding only what the
Containerfile copies.

**`oc apply` on a Secret replaces its data wholesale.** Applying a Secret
without a value for some key deletes that key from a working one.
`push-secrets.sh` merges instead.

**Steps bypass the image's ENTRYPOINT.** Tekton injects its own, so a step
calling `run-agent.sh` directly skips the starter kit's `entrypoint.sh` —
git credentials, MCP, tracing — and the agent reaches delivery unable to
push. Every agent step goes through `entrypoint.sh` explicitly.

**One PVC-backed workspace per task.** With the affinity assistant in
`coschedule: workspaces` (the default, and this cluster's setting) a TaskRun
binds at most one, and the run's own workspace is it. The dependency cache is
a plain Task volume for that reason; it is RWX, so nothing the assistant
protects applies to it.

**A `volumeClaimTemplate` is not discarded by default** in that same mode. The
PipelineRun needs `tekton.dev/auto-cleanup-pvc: "true"` or the claims
accumulate.

**`lightwell.dev/application` must be a label on the PipelineRun**, not only a
param. The claim lists on it; a run without it is invisible to every claim,
including the next one's. Developer Hub lists an application's pipelines by
it too, so the candidate and combination runs of `remediate-judged` carry it,
and the claim skips them with `!lightwell.dev/candidate-of`.

**`pipeline` is an ambiguous short name** with RHOAI installed — it resolves
to Kubeflow. Use `pipelines.tekton.dev`.

## What is not here yet

- **The trigger for these pipelines.** How a vulnerability record arrives is
  out of the spec's scope. A Renovate pull request has its own pipeline and
  trigger, `remediate-renovate`, documented in
  [renovate-trigger.md](renovate-trigger.md).
- **ArgoCD.** Deliberate, until the chart stops changing.
- **CI on the generated pull request**, and moving the build off GitHub
  Actions. Both dropped from Milestone 1 on 2026-10-20 — the run already
  builds and tests the remediated tree before it delivers, and the workflow
  that would have gone red is not published to the demo repository
  (ROADMAP — Out of scope for Milestone 1).
- **TPA on this cluster.** The pipeline no longer uploads an inventory to TPA
  (the `sbom` task was removed, and with it `validate-sbom.sh` and
  `scripts/tpa-onboard.sh`). The application's own GitHub Action uploads its
  inventory to TPA.
