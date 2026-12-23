# Dual-Agent Remediation Specification

## Purpose

How one remediation request becomes **two independent candidates** that a
judge chooses between, combines, or rejects — and how that stays one run as
far as the application, the reviewer and the trace are concerned.

The single sequence
([`orchestration-strategy.spec.md`](orchestration-strategy.spec.md)) is not
changed and stays a valid way to run a remediation on its own: it still
analyses, establishes a baseline, demonstrates, patches, verifies and
delivers. The dual-agent arrangement is a second, separate way to run one,
defined alongside it rather than on top of it: a run that checks the
application out and takes the baseline **once**, then starts two candidates
from that same starting point, each of which analyses, demonstrates, patches
and verifies on its own; it collects what each left behind and hands both to
the judge ([`judge.spec.md`](judge.spec.md)). Delivery belongs to the run,
because only the run knows which candidate was chosen.

Scope: one vulnerability record, one repository, two candidates, at most one
pull request. Two is the number the demo needs; nothing here should make three
harder, but nothing here is written to prove three works.

Both candidates use the same harness and, by default, the same model in the
first version. That is deliberate rather than a limitation: two runs of the
same pairing already diverge (the patch and the demonstration are reasoned,
not computed), and getting the arrangement right with one pairing keeps a
second pairing a configuration change rather than a redesign.

## The arrangement

```
                                       ┌── candidate a: analyse → demonstrate → patch ⇄ verify ──┐
request ─ claim ─ checkout ─ baseline ─┤                                                         ├─ judge ─┬─ select ──────────────────┬─ inventory ─ deliver
                     (once)   green?   └── candidate b: analyse → demonstrate → patch ⇄ verify ──┘         ├─ combine → patch ⇄ verify ┘
                                │ red                                                                       └─ reject → (no pull request)
                                ↓ stop, no candidates
```

## Requirements

### Requirement: One Request, One Run, One Claim

A dual-agent remediation SHALL be one run: it SHALL take the one-run-per-
application claim once, before either candidate starts, and hold it until the
last of its candidates and its delivery have finished. Its candidates SHALL
NOT take the claim themselves, and SHALL NOT be refused by it.

This is what [`orchestration-strategy.spec.md`](orchestration-strategy.spec.md)
— One Run per Application already says ("one run with several candidates");
this requirement is how it is honoured. The two harms the claim prevents —
a shared workspace reset underneath a run, and two pull requests that know
nothing about each other — are exactly what this layer exists to avoid by
other means: candidates have their own workspaces, and only one of them is
delivered.

#### Scenario: Candidates Do Not Refuse Each Other

- GIVEN a dual-agent run against an application
- WHEN its two candidates start
- THEN both proceed
- AND neither is refused by the claim

#### Scenario: A Standalone Run Is Refused While Candidates Run

- GIVEN a dual-agent run in progress against an application
- WHEN a single-sequence run is started against that application
- THEN it is refused before doing anything
- AND the dual-agent run and its candidates are unaffected

#### Scenario: Candidates Are Listed With Their Application

- GIVEN a dual-agent run against an application
- WHEN its candidates and its combination run
- THEN each child run carries the application label of its parent
- AND anything that lists an application's runs by that label (the portal's
  pipeline view) shows the children beside the parent
- AND the claim, which lists by the same label, still counts only parents:
  a child is never "another run" for its parent or its siblings

### Requirement: Candidates Are Independent

Each candidate SHALL start from the run's checkout and baseline, and from
there SHALL reason on its own: its own analysis, its own demonstration, its
own patch and its own verification, in a workspace no other candidate writes
to. Candidates SHALL share nothing but that starting point, the dependency
cache and the request itself (record, vulnerability, repository, branch).

The line is drawn at what is computed versus what is reasoned
([ADR-0005](../../docs/adr/0005-determinism-boundary.md)). The checkout and
the baseline are computed: two of them would be the same result paid for
twice, so the run takes them once. Every phase that needs a model is per
candidate. The analysis is not shared even though both candidates read the
same record: once candidates use different models, two analyses that disagree
are information the judge should see — not something to resolve by letting
one model decide for both.

#### Scenario: Two Candidates Share Only the Starting Point and the Cache

- GIVEN a dual-agent run
- WHEN both candidates are in progress
- THEN each has its own workspace and its own phase documents
- AND both started from the same commit and the same baseline
- AND both read and write the dependency cache without corrupting it

### Requirement: The Baseline Is Taken Once, by the Run

The dual-agent run SHALL check the application out and capture the baseline
once, before starting any candidate, and SHALL NOT start candidates where the
baseline is not green. Each candidate's verification — and a combination's —
SHALL be measured against that one baseline, and every candidate SHALL work
on the exact commit it measured.

This places the baseline **before** the analyses, which the single sequence
deliberately does not do
([`orchestration-strategy.spec.md`](orchestration-strategy.spec.md) — The
Baseline Is Captured Once, at the Right Moment). There it would be paid for
nothing when the analysis concludes `no-action-needed`; here the analysis is
per candidate and the baseline is not, so the only place to take it once is
before both. The cost is one suite run on a request with nothing to remediate
— rare, since an alert claims the opposite. The gain is one suite run on
every other request, and a red baseline stopping the run before two analyses
are paid for.

#### Scenario: Red Baseline, No Candidates

- GIVEN an application whose suite fails on the unmodified checkout
- WHEN the dual-agent run captures the baseline
- THEN no candidate is started and no judgement is made
- AND the run fails with the failing tests named

#### Scenario: Candidates Measured Against the Same Baseline

- GIVEN a green baseline captured by the run
- WHEN both candidates verify
- THEN both compare against that baseline
- AND neither ran the suite on the unmodified checkout itself

#### Scenario: The Analyses Disagree

- GIVEN candidate a concludes `remediable` and candidate b concludes
  `no-action-needed`
- WHEN both finish
- THEN both conclusions reach the judge
- AND neither candidate's conclusion overrides the other's before the judge sees it

### Requirement: Each Candidate's Pairing Is a Parameter

The harness and model of each candidate, and the model of the judge, SHALL be
invocation parameters of the request. Empty SHALL mean the deployment's
default. Changing a pairing SHALL NOT require a new deployment, a new image or
a change to the pipeline definition.

Only the model is selectable today — there is one harness
([`harness-selection.spec.md`](harness-selection.spec.md)). The harness
becomes a parameter when a second one is admitted, and that spec SHALL be
applied to it first.

#### Scenario: Two Models From One Request

- GIVEN a request naming model X for candidate a and model Y for candidate b
- WHEN the run executes
- THEN every session of candidate a uses X and every session of candidate b uses Y
- AND the trace of each session records which model it used

#### Scenario: Defaults

- GIVEN a request naming no models
- WHEN the run executes
- THEN both candidates and the judge use the deployment's default model

### Requirement: A Candidate Stops Before Delivery

A candidate SHALL end after verification. It SHALL NOT regenerate the
inventory, upload it, push a branch or open a pull request. A candidate whose
verification reached `verified` SHALL report success; any other terminal state
SHALL be reported as that candidate's failure.

The inventory moves with delivery: regenerated once, from the tree actually
delivered, so the inventory store holds one entry per run instead of one per
candidate ([`pipeline.spec.md`](../devsecops/pipeline.spec.md) — The
Inventory Is Regenerated From the Remediated Build).

The single sequence SHALL remain available, unchanged, as an alternative way
to run a remediation: defining the dual-agent arrangement SHALL NOT alter
what the single sequence does, which phases it runs, or how it is started.

#### Scenario: Verified Candidate Opens Nothing

- GIVEN a candidate whose verification reached `verified`
- WHEN the candidate ends
- THEN no branch was pushed and no pull request exists for it
- AND the candidate reports success

#### Scenario: The Single Sequence Is Unchanged

- GIVEN a deployment with both ways of running available
- WHEN a single-sequence run is started
- THEN it analyses, takes its own baseline, demonstrates, patches, verifies,
  regenerates the inventory and delivers, as before

### Requirement: Every Candidate Is Handed Off, Whatever Its Outcome

When a candidate ends — verified, failed or cancelled after its checkout — it
SHALL leave behind, outside its own workspace and for the lifetime of the
dual-agent run: its phase documents, and its whole change against the run's
checkout as a diff — which, applied to that checkout, reproduces the
candidate's working tree, so the tree itself need not be copied. What a dual-agent run's candidates left behind
SHALL be removed when that run ends, or — where the run ended without its
cleanup running, as a cancellation can — by the cleanup of a later dual-agent
run, which SHALL remove whatever belongs to runs that have finished or no
longer exist.

A candidate's workspace is discarded with it
([`orchestration-strategy.spec.md`](orchestration-strategy.spec.md) — What
the implementation has to face), so without a handoff there is nothing for the
judge to read. Failed candidates are handed off too: a candidate that reached
`regression` still tells the judge something about the other — that a version
breaks a test, or that a demonstration was weaker.

#### Scenario: Handoff of a Verified Candidate

- GIVEN a candidate that reached `verified`
- WHEN it ends
- THEN its documents and its diff are readable by the rest of the run
- AND nothing in them depends on the candidate's workspace still existing

#### Scenario: Handoff of a Failed Candidate

- GIVEN a candidate whose verification reached `regression` after its retry
- WHEN it ends
- THEN its documents and diff are handed off as for a verified one
- AND the candidate is reported as failed

#### Scenario: Nothing Outlives the Run

- GIVEN a dual-agent run that has ended normally
- WHEN its storage is inspected
- THEN nothing its candidates handed off remains

#### Scenario: Leftovers of a Cancelled Run Are Collected

- GIVEN a dual-agent run that was cancelled and left its handoff behind
- WHEN a later dual-agent run ends
- THEN the cancelled run's handoff is removed
- AND the handoff of any run still in progress is untouched

### Requirement: The Judge Decides Only When There Is Something to Decide

The judge SHALL be invoked when at least one candidate reached `verified`.
When none did, the run SHALL end without a judgement and without a pull
request, and SHALL report failure — unless both analyses concluded
`no-action-needed`, which SHALL be reported as success, as for a single run.

A judge with two failures in front of it has nothing to select; asking it
anyway spends a session to restate the candidates' own terminal states.

#### Scenario: Both Candidates Failed

- GIVEN neither candidate reached `verified`, and at least one analysis
  concluded `remediable`
- WHEN the candidates have ended
- THEN no judgement is made and no pull request is opened
- AND the run fails, naming each candidate's terminal state

#### Scenario: Nothing Needed Doing, Twice

- GIVEN both analyses concluded `no-action-needed`
- WHEN the candidates have ended
- THEN the run succeeds without a judgement
- AND records that no change was required, and that the baseline was paid for

#### Scenario: One Candidate Verified

- GIVEN candidate a reached `verified` and candidate b reached `regression`
- WHEN the candidates have ended
- THEN the judge is invoked with both candidates

### Requirement: Delivery Belongs to the Dual-Agent Run

At most one pull request SHALL be opened per dual-agent run, by the run itself
after the judgement, from the candidate the judge selected or from the
combination it asked for — and only where that tree reached `verified`. A
`reject` SHALL end the run without a pull request and SHALL be reported as
failure.

The pull request is written by the existing delivery capability
([`pr-creation.spec.md`](pr-creation.spec.md)), which already consumes a
candidate it did not produce. What changes is that the judge's rationale is
part of the evidence it writes from.

#### Scenario: Select

- GIVEN a judgement selecting candidate b
- WHEN delivery runs
- THEN exactly one pull request is opened, containing candidate b's change
- AND it states why b was selected over a

#### Scenario: Reject

- GIVEN a judgement rejecting both candidates
- WHEN the run ends
- THEN no pull request exists
- AND the run fails with the judge's rationale as its report

### Requirement: Candidates Are Bounded by Their Run

Each candidate SHALL carry its own time limit, enforced on the candidate
itself, and SHALL be deleted when the run that started it is deleted.
Cancelling the dual-agent run SHOULD stop candidates still in progress; where
it does not, a candidate left running SHALL NOT be able to affect the
application or any other run.

Stopping a candidate is a matter of cost, not of safety. A candidate never
pushes, never opens a pull request and never touches the application
repository; what an orphan can do is spend inference for the rest of its time
limit, write to the dependency cache (which tolerates concurrent writers) and
write a handoff nobody will read. That is why the claim may be released while
an orphan finishes: the claim protects the repository, and the orphan cannot
reach it.

#### Scenario: A Candidate Times Out

- GIVEN a candidate still patching when its time limit elapses
- WHEN the limit is reached
- THEN the candidate fails on its own
- AND the dual-agent run sees it as a finished, failed candidate

#### Scenario: The Run Is Deleted

- GIVEN a finished dual-agent run with two candidate runs
- WHEN the dual-agent run is deleted
- THEN both candidate runs are deleted with it

#### Scenario: The Run Is Cancelled Mid-Candidate

- GIVEN a dual-agent run whose candidates are patching
- WHEN the run is cancelled
- THEN the candidates are asked to stop
- AND a candidate that does not stop opens nothing and pushes nothing

### Requirement: One Run Is Read as One Run

Listing runs SHALL show the dual-agent run and its candidates as related: each
candidate's name SHALL identify the run it belongs to and which candidate it
is, and SHALL respect the same length limits as any other run's name. All
traces of the run, candidates' and judge's, SHALL land in the run's one
grouping, with each candidate's sessions told apart
([`agent-tracing.spec.md`](../observability/agent-tracing.spec.md) — Traces
Are Grouped by Run and by Role).

#### Scenario: Candidates Listed Under Their Run

- GIVEN a dual-agent run in progress
- WHEN runs are listed
- THEN two candidate runs appear whose names derive from the dual-agent run's
  name and end in their candidate letter

#### Scenario: One Experiment

- GIVEN MLflow as the tracing backend and a finished dual-agent run `R`
- WHEN its traces are read
- THEN experiment `lightwell/R` holds sessions `R-patch-a`, `R-patch-b`,
  `R-judge` and the other roles of each candidate
- AND no separate experiment exists per candidate

### Requirement: Replayable Without Inference

The dual-agent run SHALL be exercisable in replay — a recorded baseline, and
recorded documents for each candidate and for the judge — with the claim, the
baseline gate, the handoff, the judge's gate,
the combination's verification retry and delivery's skip conditions behaving
as in a real run.

#### Scenario: Recorded Judgement

- GIVEN recorded documents for two candidates and a judgement selecting a
- WHEN the run is replayed
- THEN the run reaches delivery from candidate a without starting any session

## Where it stands

| Requirement | State |
|---|---|
| Delivery Belongs to the Dual-Agent Run | Implemented 2026-11-30 for `selected`, `combine` (the combination or its fallback) and `rejected` ([`judge.spec.md`](judge.spec.md) — Where it stands). |
| All others | Implemented and validated 2026-11-30 on pmxh6: 13 replay scenarios and one real run (ADR-0014, ADR-0015 — Validation). |

## Non-Goals

- More than two candidates, and candidates on different harnesses — the
  second waits on a second harness ([`harness-selection.spec.md`](harness-selection.spec.md)).
- Sharing work between candidates mid-flight (one candidate learning from the
  other's failure). Candidates meet only at the judge.
- How the judge decides — [`judge.spec.md`](judge.spec.md).
- Whether two candidates produce better remediations than one. That is a
  measurement for `specs/evaluation/patch-quality.spec.md`, not a property this
  arrangement can promise.

## Design Decisions

- How the run starts and collects its candidates (a parent Pipeline creating
  two child PipelineRuns of a candidate Pipeline, both defined next to the
  single-sequence Pipeline rather than by changing it; not Tekton
  Pipelines-in-Pipelines), where the handoff lives, and how the claim, the
  shared baseline, names and cancellation are handled: [ADR-0014](../../docs/adr/0014-dual-candidate-orchestration.md)
- The judge as a runtime role and delivery owned by the parent: [ADR-0015](../../docs/adr/0015-llm-as-a-judge-runtime-role.md)
- The single sequence and its claim: [ADR-0009](../../docs/adr/0009-tekton-pipeline-orchestration.md)
- Repository and token as run parameters: [ADR-0011](../../docs/adr/0011-target-repository-run-parameter.md)
- Tracing groupings: [ADR-0010](../../docs/adr/0010-agent-tracing.md)
- What is computed versus reasoned about: [ADR-0005](../../docs/adr/0005-determinism-boundary.md)
