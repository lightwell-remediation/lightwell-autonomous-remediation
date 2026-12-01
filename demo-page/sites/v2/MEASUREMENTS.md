# Measurements behind v2

Every number on the v2 pages comes from one of these two PipelineRuns, on the
RHDP cluster pmxh6 (OpenShift Pipelines 1.24.4), all sessions on
`claude-sonnet-4-6` through MaaS. Durations are TaskRun start → completion;
costs are the `cost_usd` each agent session logged.

## Run 1 — `demo-pmxh6-cve-2026-68079-b88m9` (2026-11-30)

Application `lightwell-remediation/lw-apache-cxf-demo-pmxh6`, record
`RHLW-2026-2d8697b26ccd16c3`, `CVE-2026-68079`. Pull request
`lw-apache-cxf-demo-pmxh6#2`.

| Parent task | Duration | Cost |
|---|---|---|
| claim-application | 9s | — |
| checkout | 33s | — |
| baseline | 37s | — |
| publish-base | 7s | — |
| candidate-a | 11m54s | $0.944 (its sessions, below) |
| candidate-b | 13m03s | $0.980 (its sessions, below) |
| collect | 14s | — |
| judge | 1m15s | $0.148 |
| adopt | 9s | — |
| sbom | 1m23s | — |
| deliver | 1m38s | $0.124 |
| cleanup / outcome / trace | 11s / 11s / 20s | — |
| **end to end** | **19m33s** | **$2.196** |

| Candidate | seed | analyze | demonstrate | patch-and-verify | export | Cost |
|---|---|---|---|---|---|---|
| `-a`, verified | 13s | 1m10s, $0.121 | 3m23s, $0.301 | 6m15s, 1 attempt, $0.522 (2 sessions) | 13s | $0.944 |
| `-b`, regression | 12s | 1m10s, $0.117 | 3m37s, $0.300 | 2 attempts, last 4m03s, $0.563 (4 sessions) | 13s | $0.980 |

Verdict `selected` a. Rationale as quoted on page 9: the pull request's
Judgement section, trimmed with `…`, not reworded.

## Run 2 — `demo-pmxh6-b-cve-2026-68079-wtpl9` (2026-12-01)

A freshly provisioned application,
`lightwell-remediation/lw-apache-cxf-demo-pmxh6-b`, same record. Pull request
`lw-apache-cxf-demo-pmxh6-b#1` (pom.xml, sbom.json,
AuditedCodeDataProvider.java, AuthorizationCodeReplayTest.java).

| Parent task | Duration | Cost |
|---|---|---|
| claim-application | 11s | — |
| checkout | 13s | — |
| baseline | 33s | — |
| publish-base | 7s | — |
| candidate-a | 14m47s | $1.070 |
| candidate-b | 14m45s | $1.091 |
| collect | 10s | — |
| judge | 3m19s | $0.210 |
| adopt | 20s | — |
| sbom | 1m17s | — |
| deliver | 1m33s | $0.135 |
| outcome / trace / cleanup | 12s / 22s / 13s | — |
| **end to end** | **23m25s** | **$2.506** |

| Candidate | seed | analyze | demonstrate | patch-and-verify | export | Cost |
|---|---|---|---|---|---|---|
| `-a`, verified | 11s | 1m10s, $0.107 | 3m31s, $0.299 | 2 attempts, last 5m26s, $0.664 (4 sessions) | 14s | $1.070 |
| `-b`, verified | 12s | 1m08s, $0.114 | 4m32s, $0.331 | 2 attempts, last 4m46s, $0.646 (4 sessions) | 13s | $1.091 |

Verdict `selected` a (plain unit test vs `@SpringBootTest`).

## How these were read

Durations: `oc get taskruns -l tekton.dev/pipelineRun=<run>`, start →
completion. For a retried task Tekton keeps the last attempt's times, so only
the last attempt's duration is given. Costs: the `cost_usd` line each agent
session prints, summed over every pod of the task (a retry is a second pod).
Read 2026-12-01 on pmxh6.

## v1's figure, quoted on pages 2 and 14

`remediate-8ksnt` (2026-10-28): 10m41s, ~$0.94 — the single sequence, from
`sites/v1/src/data/stages.ts`.
