# LLM-as-a-Judge Specification

## Purpose

What the judge of a dual-agent run
([`dual-agent.spec.md`](dual-agent.spec.md)) reads, what it may decide, how
its decision is checked, and what happens with it.

The judge replaces what decides, not how a remediation is made. It does not
patch, build or test; the candidates did that, and their documents state how
far each one's evidence goes. Its job is the comparison those documents
support but no command can make: which of two verified remediations a reviewer
should prefer, whether the better parts of each belong together, or whether
neither should reach a reviewer at all.

Everything around the judgement that can be computed is computed
([ADR-0005](../../docs/adr/0005-determinism-boundary.md)): whether a candidate
may be selected, whether the verdict is well-formed, what is delivered when a
combination fails. The model is trusted with the judgement and with nothing
that can be checked without it.

## Requirements

### Requirement: The Judge Reads the Evidence, Not Only the Diff

The judge SHALL be given, for each candidate: its terminal state, its
analysis, demonstration, patch and verification documents where they exist,
and its change against the base as a diff; and, once, the vulnerability record
the run was for. It SHALL be able to read the checkout both candidates started
from, against which each diff applies. It
SHALL NOT be given anything the candidates did not produce — no narrative
written for it, no summary computed by another model.

A diff shows two version numbers moving; the documents say why one candidate
chose a backport and the other an upstream release, and whether each proved
the defect gone with a failing-then-passing test or rests on non-regression.
That difference is most of what makes one remediation better than another,
and only the documents carry it.

#### Scenario: Inputs of a Judgement

- GIVEN two candidates handed off by a dual-agent run
- WHEN the judge starts
- THEN it can read both candidates' documents and diffs, the shared checkout,
  and the record
- AND it has no other source of information about the candidates

### Requirement: Explicit Verdict

The judge SHALL end with exactly one verdict:

| Verdict | Meaning | What happens |
|---|---|---|
| `selected` | One candidate, named, is the one to deliver | The named candidate is delivered |
| `combine` | A better remediation takes one candidate as its base and something specific from the other | One more patch-and-verify on the base, then delivery of the result — or of the fallback |
| `rejected` | Neither candidate should reach a reviewer | No pull request; the run fails with the rationale |

`rejected` is a legitimate outcome, not a failure of the judge. Two verified
candidates can both deserve it — a test that asserts the defect is still
present was written once already and passed verification (ROADMAP — Phase 2)
— and a judge that cannot say so is a tie-breaker, not a judge.

#### Scenario: Two Verified Candidates, One Preferred

- GIVEN two verified candidates, where a proves the fix with a
  failing-then-passing test and b rests on non-regression only
- WHEN the judge decides
- THEN the verdict is `selected`, naming a, unless the rationale records a
  defect in a's change that outweighs its evidence

#### Scenario: Both Rejected

- GIVEN two verified candidates whose demonstrations both assert the
  vulnerable behaviour rather than its absence
- WHEN the judge decides
- THEN the verdict may be `rejected`
- AND the rationale names what each candidate got wrong

### Requirement: Assess Each Candidate Before Comparing Them

The judgement SHALL assess each candidate on its own against the same
criteria before stating a verdict, and the verdict SHALL follow from those
assessments. The criteria are, in order of weight:

1. **The remediation is right**: the version applied is a remediating one for
   the record, and it is what resolves
   ([`fix-verification.spec.md`](fix-verification.spec.md)).
2. **The evidence is strong**: a demonstration that fails before and passes
   after outweighs non-regression alone; a demonstration that asserts the
   defect rather than its absence is a defect, not evidence.
3. **The change is the smallest that remediates**, and every source change
   it forced arrives with its coverage
   ([`code-patching.spec.md`](code-patching.spec.md)).
4. **Nothing unexplained**: every hunk of the diff is accounted for by a
   document.

Assessing separately first is the cheap defence against the judge's known
biases — preferring the first candidate shown, the longer one, or its own
model's — because each assessment can be read on its own and checked against
the verdict.

#### Scenario: Assessment Precedes the Verdict

- GIVEN any judgement
- WHEN it is read
- THEN it holds one assessment per candidate against each criterion
- AND the verdict cites the assessments it rests on

### Requirement: The Verdict Is Checked Before Anything Acts on It

A deterministic check SHALL reject the judgement, and the run SHALL fail
without a pull request, where:

- the verdict is not one of the three, or required fields are missing;
- `selected` names a candidate whose verification did not reach `verified`;
- `combine` does not name a base, a fallback and what to take from the other
  candidate, or its fallback did not reach `verified`, or its base never
  reached verification;
- there is no rationale, or no assessment for a candidate.

A model choosing an unverified candidate would undo the one guarantee every
pull request carries ([`pr-creation.spec.md`](pr-creation.spec.md) — Deliver
Only What Was Verified). The check costs nothing and makes that impossible
rather than unlikely.

#### Scenario: Unverified Candidate Selected

- GIVEN candidate b reached `regression`
- WHEN the judgement selects b
- THEN the check rejects the judgement
- AND the run fails without a pull request, naming the check that failed

### Requirement: The Judge Only Reads

The judge SHALL NOT modify any candidate's tree, run commands, build, test,
reach the network, or write anything but its judgement.

A judge that can edit is a third candidate that nobody verified.

#### Scenario: The Judge Attempts an Edit

- GIVEN a judge session
- WHEN it tries to write outside its judgement, or to run a command
- THEN the attempt is denied
- AND the checkout and the candidates' handoff are unchanged

### Requirement: A Combination Is Verified Like Any Patch

On `combine`, the run SHALL start from the base candidate's tree — its patch
and its demonstration — and run patching once more on top of it; the run's
baseline and that demonstration stay valid, because neither depends on the
patch. Patching is given the judgement and the other candidate's diff, and
is followed by verification with the same single bounded retry as any patch. Where the combination reaches `verified` it SHALL be delivered;
where it does not, the fallback candidate SHALL be delivered instead, and the
pull request SHALL say the combination was attempted and why it was not used.

The fallback is chosen by the judge, at judgement time, from the verified
candidates; using it is a rule, not a second judgement. A combination that
fails verification is the judge being wrong about what fits together, and the
evidence that it was wrong is what verification just produced.

#### Scenario: Combination Verified

- GIVEN a `combine` with base a, fallback a, taking b's call-site adaptation
- WHEN the combination is patched and verifies
- THEN the delivered pull request contains the combined change
- AND it states what came from each candidate

#### Scenario: Combination Fails Verification

- GIVEN a `combine` with fallback b
- WHEN the combination reaches `regression` after its retry
- THEN candidate b is delivered
- AND the pull request records the combination that failed and its evidence

### Requirement: The Rationale Reaches the Reviewer

The pull request of a dual-agent run SHALL state the verdict, why the
delivered change was preferred, and what was not delivered and why. Where the
judge's model is the same as a candidate's, the pull request and the
judgement SHALL say so.

A reviewer is the judge's judge. Showing the rejected alternative is what lets
them disagree; disclosing a shared model is what lets them weigh the
judgement.

#### Scenario: Rationale in the Pull Request

- GIVEN a `selected` verdict naming a
- WHEN the pull request is opened
- THEN its body carries the judge's rationale and a summary of b
- AND names the models of both candidates and of the judge

### Requirement: The Judge's Model Is a Parameter

The judge's model SHALL be an invocation parameter, independent of the
candidates' models, with the deployment's default when empty
([`dual-agent.spec.md`](dual-agent.spec.md) — Each Candidate's Pairing Is a
Parameter).

#### Scenario: A Different Judge

- GIVEN a request naming model Z for the judge and X for both candidates
- WHEN the judgement runs
- THEN the judge session uses Z

### Requirement: Output Recording the Judgement

The judgement SHALL be one document naming the verdict, the selected
candidate or the base and fallback with what to take, one assessment per
candidate, the rationale, and the models involved. It SHALL survive the run
like every other phase document, and the judge session SHALL be traced as any
other ([`agent-tracing.spec.md`](../observability/agent-tracing.spec.md)).

#### Scenario: Judgement Is Traceable

- GIVEN a completed dual-agent run
- WHEN someone asks why a was delivered
- THEN the judgement document answers it
- AND the session that wrote it is in the run's trace grouping

## Where it stands

| Requirement | State |
|---|---|
| A Combination Is Verified Like Any Patch | **Deferred** (decided 2026-11-30): the first implementation stops at a `combine` verdict. The judgement is checked and recorded, no further patching runs, no pull request is opened, and the run reports that a combination was requested and not carried out. Implemented once select and reject work end to end. |
| All others | Implemented and validated 2026-11-30 on pmxh6: 13 replay scenarios and one real run (ADR-0014, ADR-0015 — Validation). |

## Non-Goals

- Scoring candidates numerically or across runs. That is evaluation
  (`specs/evaluation/patch-quality.spec.md`, EvalHub), which can reuse the
  same criteria; the judge decides one run.
- Asking candidates to revise. A judge that iterates with candidates becomes
  an orchestrator, and the sequence is computed
  ([ADR-0009](../../docs/adr/0009-tekton-pipeline-orchestration.md)).
- Guardrails on the judge's prompt and output (NeMo Guardrails) — Milestone 2,
  separately.

## Design Decisions

- The judge as a role of the agent runtime, its verdict contract and its
  deterministic check; delivery owned by the dual-agent run: [ADR-0015](../../docs/adr/0015-llm-as-a-judge-runtime-role.md)
- How candidates reach the judge: [ADR-0014](../../docs/adr/0014-dual-candidate-orchestration.md)
- What is computed versus reasoned about: [ADR-0005](../../docs/adr/0005-determinism-boundary.md)
- One harness, the model as a parameter: [ADR-0002](../../docs/adr/0002-claude-code-maas-harness.md)
