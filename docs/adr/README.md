# Architecture Decision Records

This directory contains all Architecture Decision Records (ADRs) for the Lightwell Autonomous Remediation project.

## Index

| ADR | Title | Status | Layer | Date |
|-----|-------|--------|-------|------|
| [0001](0001-adopt-adr-process.md) | Adopt ADR Process | Accepted | Cross-cutting | 2026-09-24 |
| [0002](0002-claude-code-maas-harness.md) | Claude Code + Red Hat MaaS Harness | Accepted | Agent | 2026-10-01 |
| [0003](0003-agent-runtime-packaging-and-credentials.md) | Agent Runtime Packaging and Credential Model | Accepted | Platform | 2026-10-09 |
| [0004](0004-demo-repository-ground-truth-isolation.md) | Isolate the Demo Ground Truth from the Agent's Repository | Accepted | Platform | 2026-10-15 |
| [0005](0005-determinism-boundary.md) | Compute What Is Computable, Leave the Agent the Judgement | Accepted | Agents | 2026-10-15 |
| [0006](0006-cluster-bootstrap-topology.md) | Cluster Bootstrap Topology | Accepted | Platform | 2026-10-15 |
| [0007](0007-in-cluster-credential-delivery.md) | In-cluster Credential Delivery | Accepted | Platform | 2026-10-15 |
| [0008](0008-agent-runtime-image-delivery.md) | Agent Runtime Image Delivery | Accepted | Platform | 2026-10-15 |
| [0009](0009-tekton-pipeline-orchestration.md) | Orchestrate the Remediation Sequence as a Tekton Pipeline | Accepted | Agents | 2026-10-17 |
| [0010](0010-agent-tracing.md) | Capture Agent Traces in the Session, Export Them After the Run | Accepted | Observability | 2026-10-30 |
| [0011](0011-target-repository-run-parameter.md) | The Target Repository Is a Run Parameter | Accepted | Agents | 2026-11-03 |
| [0012](0012-per-deployment-app-repo-and-github-app-token.md) | One Repository Per Deployment, Token From a GitHub App | Proposed | Platform | 2026-11-18 |
| [0013](0013-trusted-profile-analyzer-in-cluster.md) | Install Trusted Profile Analyzer in the Pipeline's Cluster | Proposed | Platform | 2026-11-26 |
| [0014](0014-dual-candidate-orchestration.md) | Run Two Candidates as Child PipelineRuns of a Judged Parent | Accepted | Agents | 2026-11-30 |
| [0015](0015-llm-as-a-judge-runtime-role.md) | The Judge Is a Read-Only Role of the Agent Runtime, Checked by a Gate | Accepted | Agents | 2026-11-30 |
| [0016](0016-red-hat-developer-hub.md) | Red Hat Developer Hub Is The Portal, Installed As Operator Plus Instance | Accepted | Platform | 2026-12-03 |
| [0017](0017-dependency-analytics-tpa-front-end.md) | Red Hat Dependency Analytics Is the Workstation Front End for TPA | Proposed | Platform | 2026-12-17 |
| [0018](0018-in-cluster-maas.md) | Serve the Models Through a MaaS in the Pipeline's Cluster | Proposed | Platform | 2026-12-17 |
| [0019](0019-nexus-lightwell-maven-front-end.md) | Nexus Is The Front End For The Lightwell Maven Repositories | Proposed | Platform | 2026-12-18 |
| [0020](0020-session-isolation-without-bare.md) | Isolate The Agent Session With Flags, Not `--bare` | Proposed | Agents | 2026-12-28 |
| [0021](0021-renovate-pull-request-trigger.md) | A Renovate Pull Request Triggers Its Own Remediation Through a Tekton EventListener | Proposed | Agents | 2026-12-31 |

## Process

- Use the `adr` Cursor skill to create new ADRs
- All ADRs require Status, Date, Layer, Context, Options Considered, Decision, Consequences, and References
- English for all content
