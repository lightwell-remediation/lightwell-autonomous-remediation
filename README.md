# Lightwell Autonomous Remediation

A Lightwell vulnerability alert goes in; a reviewed-ready pull request comes
out — with an exploit test that proves the fix, a regenerated inventory, and
the result checked in Red Hat Trusted Profile Analyzer. Built on OpenShift,
OpenShift Pipelines, OpenShift GitOps and Red Hat AI.

## Why it matters

- **Mean time to remediate in minutes, not days.** A vulnerability finding
  becomes a verified code change in 7–11 minutes, with nobody at the keyboard
  ([measurements](docs/measurements/)). The fix waits for a reviewer, not for
  a sprint.
- **Under a dollar per remediation.** One real run (PipelineRun
  `remediate-8ksnt`, CVE-2026-68079): 10m41s wall clock and about $0.94 of
  model cost on `claude-sonnet-4-6`, at list price. The model only runs where a
  decision is needed:

  | Phase | Duration | Model cost |
  |---|---|---|
  | claim | 7s | – |
  | analyse | 1m05s | $0.11 |
  | baseline | 13s | – |
  | demonstrate | 2m33s | $0.26 |
  | patch + verify | 4m45s | $0.47 |
  | sbom | 36s | – |
  | deliver | 1m16s | $0.10 |
  | outcome | 5s | – |
- **Evidence, not a version bump.** The agent decides whether the vulnerable
  code is actually reached, writes a test that fails while the application is
  exposed, and only delivers when that test passes after the change and
  nothing else broke. The pull request states what was proven and what was
  not.
- **The alert does not come back.** The bill of materials is rebuilt from the
  remediated build and validated in Trusted Profile Analyzer before merge.
- **Replicable by another team.** One `make deploy-all` against a fresh RHDP
  cluster; the platform is reconciled by OpenShift GitOps.

## What a run does

```
PipelineRun (vulnerability record)
  → analyse      is the vulnerable code reached?
  → baseline     the application's own tests are green before we touch it
  → demonstrate  an exploit test that fails on the vulnerable code
  → patch+verify the fix, the exploit test now green, no regression (one retry)
  → sbom         inventory regenerated from the remediated build → TPA
  → deliver      pull request with the evidence chain
```

One Tekton Task per phase, each gated on the previous one
([ADR-0009](docs/adr/0009-tekton-pipeline-orchestration.md)). The agent is
Claude Code running against Red Hat MaaS, with a per-role permission policy
([ADR-0002](docs/adr/0002-claude-code-maas-harness.md)). Whatever a script can
compute, a script computes; the agent is left the judgement
([ADR-0005](docs/adr/0005-determinism-boundary.md)).

## Architecture

**Today (Milestone 1, the submission):** single remediation agent, Tekton
orchestration, MaaS inference, TPA validation, on OpenShift.

```
Trigger          PipelineRun with the vulnerability record (ConfigMap)
Orchestration    OpenShift Pipelines — one Task per phase
Agent            Claude Code + Red Hat MaaS, in the agent runtime image
Inventory        Syft in the pipeline → Red Hat Trusted Profile Analyzer
Workstation      IDE plugin → Dependency Analytics route → the same TPA
Platform         OpenShift GitOps app-of-apps: Pipelines, RHOAI 3.5, MLflow
```

**Target (Milestone 2, RH One 2027):** two agents on different models, an
LLM-as-a-Judge choosing or combining their pull requests, Agent Sandbox /
OpenShell isolation, Lightwell webhook trigger, Developer Hub, MLflow tracing
and EvalHub.

![Milestone 2 architecture](assets/architecture-m2.png)

## Replicate it

Full guide, with expected results at each step: **[docs/replicate.md](docs/replicate.md)**.

**Without anything** — no cluster, no credentials, no model:

```bash
for s in agent-runtime/test/fixtures/scenarios/*/; do scripts/remediate.sh --replay "$s"; done
```

**On a cluster**, on one of two paths: **A** with a Lightwell account (the
Apache CXF demo), **B** without one (`document-intake-service`, Maven Central
only).

| Prerequisite | |
|---|---|
| OpenShift 4.19+, cluster-admin | 16 CPU / 48 GiB minimum, no GPU. Validated on RHDP *Field Sourced Content – OpenShift Base*, OCP 4.22 |
| RHDP MaaS API key **with access to `claude-sonnet-4-6`** | The model every run was validated with. Not enabled for a MaaS key by default: request access to it |
| Your own copy of the application | From a template, one per deployment |
| GitHub fine-grained PAT | Scoped to that copy |
| Lightwell credentials | Path A only |

Every step, with the command, what success looks like and how long it takes:
**[docs/replicate.md](docs/replicate.md)**.

## Red Hat products

| Product | Role | Version validated |
|---|---|---|
| Red Hat OpenShift (RHDP) | Platform | 4.21, 4.22 |
| Red Hat OpenShift GitOps | Installs and reconciles the platform | `latest` channel |
| Red Hat OpenShift Pipelines | Orchestrates the remediation | 1.24 |
| Red Hat OpenShift AI | Platform for Milestone 2 (MLflow, TrustyAI, EvalHub) | 3.5 |
| Red Hat MaaS | Model inference | — |
| Red Hat Trusted Profile Analyzer | Validates the regenerated inventory (installed by the bootstrap, [ADR-0013](docs/adr/0013-trusted-profile-analyzer-in-cluster.md); pending validation) | 3.1 |
| Red Hat Developer Hub | Internal developer portal. Operator plus instance, installed by the bootstrap ([ADR-0016](docs/adr/0016-red-hat-developer-hub.md)) | 2.1 (`fast-2.1`) |

The bootstrap also installs Sonatype Nexus Repository, chart `sonatype-nexus`
1.1.12 from the Red Hat CoP Helm repository, as the Maven front end for the
Lightwell repositories
([ADR-0019](docs/adr/0019-nexus-lightwell-maven-front-end.md),
[guide](docs/nexus.md)).

## Limitations

The single-agent run (`remediate`) has no judge: a test can assert the defect
instead of the contract and still pass every deterministic gate, so the pull
request names the test it rests on for the reviewer. `remediate-judged` adds a
second candidate and an LLM judge ([docs/dual-agent-run.md](docs/dual-agent-run.md)). Runs start from a
PipelineRun rather than a webhook, there is no sandbox beyond the pod and the
permission policy yet, and path A needs Lightwell credentials. Trusted
Profile Analyzer is left out of the replication until the bootstrap installs
it in the cluster (Milestone 2): Milestone 1 used an instance on another
cluster. Details:
[docs/replicate.md — Limitations](docs/replicate.md#limitations-of-milestone-1).

## Repository

```
agent-runtime/   Harness launcher, permission policy per role, prompts, gates, image
demo-page/       The demo web pages: sites/v1 (submission video) and sites/v2 (dual-agent)
deploy/          GitOps app-of-apps, Helm charts, Makefile, PipelineRun templates
scripts/         Run, replay, publish the demo app, push secrets, TPA onboarding
specs/           Behaviour specs (spec-driven development)
docs/            Guides, ADRs, measurements, ROADMAP
assets/          Architecture diagrams
secrets/         Credential template — real values are gitignored
```

## Documentation

- [Replicate the demo](docs/replicate.md)
- [Cluster bootstrap](deploy/README.md)
- [Dependency Analytics](docs/dependency-analytics.md) — IDE plugin backend for the in-cluster Trusted Profile Analyzer
- [Developer Hub](docs/developer-hub.md) — OAuth callback per cluster and onboarding an application from the template
- [Nexus](docs/nexus.md) — Maven repository manager; the Lightwell proxies are a second Application
- [Orchestration — the Tekton Pipeline](docs/orchestration.md)
- [Renovate trigger](docs/renovate-trigger.md) — a Renovate pull request starts `remediate-renovate`, which remediates the advisory the update leaves exploitable and delivers to that same pull request (`renovateTrigger`, on by default)
- [The dual-agent run](docs/dual-agent-run.md) — two candidates, an LLM judge, at most one pull request (`--judged`)
- [The in-cluster MaaS](docs/in-cluster-maas.md) — one endpoint in front of every model, so each candidate and the judge can use a different one (`platform.maas`, opt-in)
- [Agent runtime](docs/agent-runtime.md)
- [Demo narrative](docs/demo-narrative.md) and the [demo pages](demo-page/README.md): v1, the page the submission video was recorded from, and v2, the dual-agent pipeline as a live demo
- [Public target application](docs/target-app.md) — Lightwell-free app to remediate
- [Spring Boot application](docs/spring-boot-app.md) — the second Developer Hub template, remediated like the Apache CXF one
- [Architecture Decision Records](docs/adr/README.md) · [summary](docs/stack-decisions.md)
- [Behaviour specs](specs/index.spec.md)
- [Measurements](docs/measurements/)
- [ROADMAP](docs/ROADMAP.md)

## Team

| Member | GitHub |
|--------|--------|
| Roman | [@rmarting](https://github.com/rmarting) |
| Roberto | [@rcarrata](https://github.com/rcarrata) |
| Carlos | [@cvicens](https://github.com/cvicens) |
| David | [@davidseve](https://github.com/davidseve) |

Contributing: feature branches `feat/<owner>/<topic>`, Conventional Commits,
one approval to merge into `main`. Agent conventions in [AGENTS.md](AGENTS.md).

## License

Apache-2.0
