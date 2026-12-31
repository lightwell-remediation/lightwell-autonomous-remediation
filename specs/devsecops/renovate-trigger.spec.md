# Renovate Trigger Specification

## Purpose

How a dependency update pull request opened by Renovate becomes a remediation,
and how that remediation ends on the same pull request.

[`pipeline.spec.md`](pipeline.spec.md) requires a run to start from an alert
without a person acting. Renovate is the alert this spec answers to. The
application repositories created from the Developer Hub templates run Renovate
through Nexus. It proposes the Lightwell rebuild of a vulnerable dependency as
a pull request that changes the manifest and nothing else. That pull request is
deterministic: the update policy lives in the repository's `renovate.json`, not
in a model. What it does not carry is the reason for the bump, any proof that
the bump fixes something, or whatever else the new version breaks. Those are
the run's share.

Three things differ from a run started by hand
([`orchestration-strategy.spec.md`](../agents/orchestration-strategy.spec.md)):

- **The record comes from the bump.** The run works out which advisories the
  bump fixes, and remediates one of them.
- **The bump is Renovate's proposal, not the proof.** An update can leave the
  defect reachable: application code can reach around the fixed library. The
  run therefore remediates as a run started by hand does: analysis,
  demonstration, patch and verification, with the same phases.
- **The pull request already exists.** The run adds its commits to it and states
  what it proved there. It never opens a second one.

Only the start and the delivery are this pipeline's own. The remediation in
between is the one `remediate` runs, unchanged. The pipelines started by hand
(`remediate`, `remediate-judged`) are not changed by this spec.

## Requirements

### Requirement: A Renovate Pull Request Starts a Run

The system SHALL start a run, with no person involved, when Renovate opens a
pull request in an application repository that has the trigger configured.

The trigger SHALL accept only events that meet all of these conditions:

- a `pull_request` event with the action `opened` or `reopened`;
- the head branch starts with the configured Renovate prefix (`renovate/` by
  default);
- the pull request author is one of the configured bot logins;
- the head repository is the base repository, so no fork can trigger a run;
- the event carries a valid signature for the shared webhook secret.

The trigger SHALL also accept the `labeled` action when the label added is
`lightwell/remediate`. That is how a person asks for a run again, on the same
pull request and through the same path.

Any other event SHALL be rejected without starting a run, and the rejection
SHOULD state which condition failed.

A webhook is the only form of the alert that costs nothing while nothing
happens and reacts the moment something does. Accepting `opened` and not
`synchronize` matters: once the run pushes to the branch, a trigger that
listened to pushes would remediate its own remediation.

#### Scenario: Renovate Opens a Pull Request

- GIVEN an application repository with the webhook configured
- WHEN Renovate opens a pull request on `renovate/cxf-rt-rs-security-oauth2-4.x`
- THEN a run of the Renovate pipeline starts for that repository and that pull
  request
- AND the run is pinned to the head commit the event named

#### Scenario: An Event That Is Not a Renovate Pull Request

- GIVEN a pull request opened by a person, from a fork, on a branch without the
  Renovate prefix, or with an invalid signature
- WHEN its event reaches the trigger
- THEN no run starts
- AND, with the listener's debug logging on, its log names the interceptor
  that rejected it

#### Scenario: A Person Asks Again

- GIVEN a Renovate pull request whose earlier run failed
- WHEN someone adds the label `lightwell/remediate`
- THEN a new run starts for the pull request's current head commit

### Requirement: The Run Revalidates the Pull Request

Before any agent session starts, the run SHALL read the pull request again from
GitHub. It SHALL stop with no change to the pull request when any of these is
true:

- the pull request is no longer open;
- the head commit is no longer the one the event named;
- the pull request already carries the label `lightwell/remediated`;
- the pull request changes files other than the dependency manifest and the
  inventory (`pom.xml`, `sbom.json`).

The event is a claim made at one moment. By the time the run starts, the pull
request may have been closed, rebased or already remediated. A run that trusts
the event works on a tree that no longer exists, or answers a question nobody is
asking any more.

#### Scenario: Renovate Rebased Before the Run Started

- GIVEN a run triggered for head commit A
- WHEN the pull request's head is commit B by the time the run starts
- THEN the run stops before any session
- AND states that the head moved

### Requirement: The Run Finds the Advisories the Bump Fixes

The run SHALL determine, without a model, which advisories the bump fixes. For
each package the pull request updates from version `from` to version `to`, the
fixed advisories are the records that list that package with `from` inside an
affected range and `to` outside every affected range.

Version ordering SHALL be Maven's, including the Lightwell rebuild qualifier.
For example, `3.6.9.rhlw-00003` is later than `3.6.9` and earlier than
`3.6.9.rhlw-00004`.

The records SHALL come from a set of OSV documents preloaded in the cluster.
The run SHALL NOT need network access to any vulnerability source to find them.
The set SHALL be the one Trusted Profile Analyzer holds, so a pull request and
the inventory agree.

A record can cover several CVEs. Lightwell's cover one rebuild each, with every
CVE it fixes named in the references, not in the aliases. The run SHALL treat
each of those CVEs as an advisory of its own, analysed and demonstrated against
the same record. A deployment MAY restrict the run to named CVEs, so that one
iteration costs one analysis and one demonstration.

When the bump fixes no advisory in the set, the run SHALL stop before any agent
session. It SHALL say so on the pull request.

Which advisories a bump fixes is arithmetic on version ranges. Asking a model is
slower, costs money and can be wrong in ways nobody notices. The answer also
fixes the scope of everything that follows: what to demonstrate, and what to
state in the pull request.

#### Scenario: A Bump That Fixes Several Advisories

- GIVEN the record set holds the Lightwell advisories for
  `org.apache.cxf:cxf-rt-rs-security-oauth2`
- WHEN the pull request bumps it from `3.6.9` to `3.6.9.rhlw-00004`
- THEN every advisory whose range contains `3.6.9` and not `3.6.9.rhlw-00004`
  is selected
- AND the most severe one is remediated, and the pull request lists the rest

#### Scenario: A Bump That Fixes Nothing Known

- GIVEN a pull request that bumps a package with no record in the set
- WHEN the run resolves the advisories
- THEN no agent session starts
- AND the pull request gets a comment saying no known advisory was fixed

### Requirement: The Advisory Is Remediated as a Run Started by Hand

The run SHALL remediate one advisory the bump fixes: the most severe one, or the
first of the CVEs the deployment names. It SHALL use the phases of `remediate`,
unchanged and in the same order:

- analysis, held to that CVE;
- baseline, measured on the pull request's base;
- demonstration, an exploit test that fails on the base;
- patch and verification.

They run on the pull request's base, so the exploit test is shown to fail
before the update. The patch is free to do what a hand-started patch does: move
the version, which reproduces Renovate's update, and change application code
that still lets the defect through. Verification holds it to the rules of
[`fix-verification.spec.md`](../agents/fix-verification.spec.md): the exploit
test passes, and the suite has no regression against the baseline.

A run that ends in any terminal state other than verified SHALL deliver
nothing. It SHALL say on the pull request where it stopped. Every other advisory
the bump fixes SHALL be listed on the pull request as not remediated by this
run.

Renovate's update states that a newer version is better. It does not show that
the application is no longer exploitable: code that wraps the fixed library can
keep the defect alive. The patch phase exists for that case, and a Renovate run
needs it as much as a run started by hand.

#### Scenario: The Update Fixes the Library, Not the Application

- GIVEN a pull request that updates `cxf-rt-rs-security-oauth2` to the
  Lightwell rebuild for CVE-2026-68079
- AND an application class that returns a removed authorization code grant
  from its own map
- WHEN the run remediates CVE-2026-68079
- THEN the exploit test still fails with the version moved alone
- AND the patch changes the application class until it passes
- AND the pull request receives the test and that change

#### Scenario: The Update Alone Is the Fix

- GIVEN an application that reaches the vulnerable code only through the library
- WHEN the run remediates the advisory
- THEN the patch moves the version as Renovate did, and changes nothing else
- AND the pull request receives the exploit test

#### Scenario: A Bump That Fixes Several Advisories

- GIVEN a bump that fixes four CVEs and no CVE named by the deployment
- WHEN the run completes
- THEN one CVE is remediated
- AND the pull request lists the other three as not remediated by this run

### Requirement: A Deployment Can Judge Two Candidates

A deployment SHALL be able to choose, for every Renovate pull request, the
judged remediation instead of the single one. The judged mode is the one of
[`dual-agent.spec.md`](../agents/dual-agent.spec.md) and
[`judge.spec.md`](../agents/judge.spec.md), unchanged:

- one baseline on the pull request's base;
- two candidates, each with its own model, each a full remediation of the CVE
  resolve picked;
- the judge selects one, combines them, or rejects both.

What is delivered SHALL be what the judge's verdict names, and only when that
candidate verified. It is delivered to the same pull request, by the same
delivery as the single mode. The pull request's section SHALL also state the
verdict, which candidate was delivered, and its model.

A rejected verdict, or no verified candidate, SHALL deliver nothing and say so
on the pull request, naming the judge's rationale when there is one.

The start (intake, queue, resolve) and the delivery do not depend on how the
change was produced. The judged mode is a different middle, not a different
trigger.

#### Scenario: The Judge Selects a Candidate

- GIVEN the trigger in judged mode with two models
- WHEN Renovate opens a pull request that fixes CVE-2026-68079
- THEN two candidates remediate it from the same base and baseline
- AND the judge's selected candidate is delivered to the same pull request
- AND its section names the verdict, the candidate and its model

#### Scenario: The Judge Rejects Both

- GIVEN two candidates whose changes the judge rejects
- WHEN the run finishes
- THEN nothing is pushed to the Renovate branch
- AND the pull request has a comment with the judge's rationale

### Requirement: The Same Pull Request Is Updated

The run SHALL deliver to the pull request that triggered it:

- Its verified change goes on the Renovate branch as one commit: the exploit
  test, any application change, and the version move, which matches Renovate's.
- The tree pushed SHALL be the tree that was verified. If carrying the change
  onto the branch changes anything else, the run SHALL refuse to push. The
  inventory (`sbom.json`) is the only exception.
- The push SHALL be refused if the branch moved since the run pinned it, other
  than by a commit that only touches the inventory.
- The application version SHALL be set as in
  [`pr-creation.spec.md`](../agents/pr-creation.spec.md).
- The pull request body SHALL gain a section that names every advisory fixed and
  the evidence for each. Renovate's own text stays.
- The pull request SHALL be labelled `lightwell/remediated`.

The run SHALL NOT open a second pull request, and SHALL NOT regenerate the
inventory. The application's own workflow regenerates `sbom.json` on every push
that changes `pom.xml`.

A reviewer reads one pull request for one update: the bump, the proof and the
adaptation, together. Two pull requests for the same update split the review and
conflict with each other.

#### Scenario: The Pull Request After a Successful Run

- GIVEN a successful run
- WHEN the reviewer opens the Renovate pull request
- THEN it holds Renovate's commit, the run's commit and the version commit
- AND its body names the remediated advisory, its exploit test and the patch,
  and lists the advisories not remediated by this run
- AND it carries the label `lightwell/remediated`

#### Scenario: Someone Pushed While the Run Worked

- GIVEN a person pushed a change to the Renovate branch during the run
- WHEN the run delivers
- THEN the push is refused and nothing is overwritten
- AND the run fails, saying the branch moved

### Requirement: Repeated Events Do Not Produce Repeated Remediations

A pull request SHALL be remediated at most once per head commit. The rules that
hold this are:

- Each run is labelled with the application and the pull request, and
  annotated with the head commit.
- A pull request labelled `lightwell/remediated` is not remediated again.
- The run's own push does not trigger a run.
- One run per application at a time, as
  [`orchestration-strategy.spec.md`](../agents/orchestration-strategy.spec.md)
  requires. A Renovate run waits for its turn, oldest first, instead of
  refusing, because Renovate opens several pull requests for one application
  at once.

#### Scenario: Renovate Opens Two Pull Requests at Once

- GIVEN Renovate opens pull requests #1 and #2 for one application in the same
  minute
- WHEN both runs start
- THEN the older run proceeds and the newer one waits until it finishes
- AND both pull requests are remediated, one after the other

#### Scenario: GitHub Redelivers the Event

- GIVEN a run already started for a pull request and head commit
- WHEN the same event is delivered again
- THEN the second run is refused by the claim while the first is in flight,
  or by the intake once the first has labelled the pull request
- AND no second set of commits reaches the branch

### Requirement: The Pull Request Is Answered

Whatever the outcome, the run SHALL leave a comment on the pull request that
states the terminal state: remediated, nothing to remediate, or failed and in
which phase. The comment SHALL name the run.

A webhook-started run has no one watching. If the pull request says nothing, the
failure is found weeks later, by whoever wonders why it was never remediated.

#### Scenario: The Run Fails

- GIVEN a run that fails in the demonstration
- WHEN it finishes
- THEN the pull request has a comment naming the run and the phase that failed
- AND the label `lightwell/remediated` is absent

### Requirement: The Run Brings Its Own Credential

No one SHALL have to prepare a GitHub credential for an application before its
Renovate pull requests can be remediated. Each step that reads or writes the
pull request SHALL obtain, when it starts, a token that reaches only the
repository of that pull request, from the GitHub App the deployment holds.

The App's private key SHALL be available only to the steps that talk to
GitHub, never to an agent session. When the deployment holds no App key, the run
SHALL use the application's own Secret, as a manually started run does.

A webhook-started run begins whenever Renovate opens the pull request, and an
installation token lasts one hour. A token prepared in advance has expired by
then, and one taken when the run starts can expire before delivery.

#### Scenario: A New Application From the Template

- GIVEN the deployment holds the GitHub App key, and the App is installed on
  the organisation
- AND an application repository created from the template, with no
  credential prepared for it
- WHEN Renovate opens its first pull request
- THEN the run reads the pull request, delivers to it and comments on it
- AND every token it used reaches that repository only

#### Scenario: Delivery More Than an Hour After the Run Started

- GIVEN a run whose demonstrations take longer than an hour
- WHEN it delivers
- THEN the push succeeds, because the delivery step obtained its own token

#### Scenario: The App Is Not Installed on the Repository

- GIVEN a pull request on a repository the App cannot reach
- WHEN the run starts
- THEN the intake fails and says the App is not installed there
- AND no agent session starts

## Where It Stands

State on 2026-12-31. Validated end to end on cluster-6rnbz with Inkling (run
`renovate-pr1-ns4p5`, 7 minutes), on a CXF application created from the
template:

- Renovate's pull request (`cxf-rt-rs-security-oauth2` → `4.2.2.rhlw-00008`)
  started the run through the webhook.
- Each step minted its GitHub App token in the cluster.
- CVE-2026-68079 was demonstrated on the base.
- The patch moved the version as Renovate did, and fixed
  `AuditedCodeDataProvider`, which kept the defect alive.
- The change was verified with no regression, then delivered to the same pull
  request with the version commit, the body section, the label and the comment.

The judged mode was validated the same day (run `renovate-pr4-sfmnr`, 14
minutes, Inkling and Muse Spark as candidates, GLM 5.3 as judge). Candidate A
could not schedule its patch for lack of CPU on its node and was cancelled; it
counted as evidence, not as a failure. The judge selected candidate B with its
rationale, and delivery added the judge's verdict and B's model to the pull
request section.

| Requirement | State |
|---|---|
| A Renovate Pull Request Starts a Run | Implemented (`renovate-pr` EventListener, behind `renovateTrigger.enabled`) |
| The Run Revalidates the Pull Request | Implemented (`renovate-intake`) |
| The Run Finds the Advisories the Bump Fixes | Implemented (`renovate-resolve`), with records from a preloaded ConfigMap. The resolved trees are compared, so parent and BOM updates count. The Trusted Profile Analyzer is the intended source once it can answer this |
| The Advisory Is Remediated as a Run Started by Hand | Implemented: `remediate`'s analyze, baseline, demonstrate and patch-and-verify, unchanged, on the base. One advisory per run |
| The Same Pull Request Is Updated | Implemented (`renovate-deliver`) |
| Repeated Events Do Not Produce Repeated Remediations | Implemented (`renovate-queue` plus done label) |
| The Pull Request Is Answered | Implemented (`renovate-outcome`, in finally) |
| A Deployment Can Judge Two Candidates | Implemented (`renovateTrigger.mode: judged`, pipeline `remediate-renovate-judged`); validated with one verified candidate (`renovate-pr4-sfmnr`). A run where both candidates verify and are combined is not yet seen |
| The Run Brings Its Own Credential | Implemented (`renovateTrigger.githubApp`: intake, deliver and outcome each obtain a token for the pull request's repository) |

## Non-Goals

This spec does not cover:

- **Renovate's configuration.** Which packages it updates, and to which
  versions, belongs to the application repository and its template.
- **Several advisories in one run.** One advisory per run; the others are listed.
  A design for remediating them all, each proven by a test, with a patch that
  leaves the version to Renovate, is planned in the
  [ROADMAP](../../docs/ROADMAP.md) (Renovate pull request as the trigger).
- **Merging.** As in [`pipeline.spec.md`](pipeline.spec.md), merging is where a
  person takes over.

## Design Decisions

- The trigger mechanism (EventListener with a webhook), and why not a GitHub
  Action or Pipelines as Code: see
  [ADR-0021](../../docs/adr/0021-renovate-pull-request-trigger.md)
- Orchestrating with Tekton: see
  [ADR-0009](../../docs/adr/0009-tekton-pipeline-orchestration.md)
- Per-application repository and token: see
  [ADR-0011](../../docs/adr/0011-target-repository-run-parameter.md) and
  [ADR-0012](../../docs/adr/0012-per-deployment-app-repo-and-github-app-token.md)
