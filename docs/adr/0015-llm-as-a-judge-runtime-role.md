# ADR-0015: The Judge Is a Read-Only Role of the Agent Runtime, Checked by a Gate

## Status
Accepted

## Date
2026-11-30

## Layer
Agents

## Context

[`judge.spec.md`](../../specs/agents/judge.spec.md) asks for a judge that
reads both candidates of a dual-agent run — their documents and diffs, against the checkout they share —
and returns one verdict: `selected`, `combine` or `rejected`. The verdict must
be checked deterministically before anything acts on it, the judge must not be
able to modify anything, its model must be a parameter, and its rationale must
reach the pull request.
[ADR-0014](0014-dual-candidate-orchestration.md) puts it in the parent
Pipeline `remediate-judged`, after both candidates have been handed off.

What exists already:

- **The agent runtime** (`agent-runtime/run-agent.sh`,
  [ADR-0003](0003-agent-runtime-packaging-and-credentials.md)) runs one
  Claude Code session per role, with inference through MaaS
  ([ADR-0002](0002-claude-code-maas-harness.md)).
- Each role has three things:
  - a prompt (`prompts/<role>.md`);
  - a permission policy (`claude/settings.<role>.json`) — analyze, verify and
    deliver can read and write their own output document, and nothing else;
  - an output gate (`lib/check-*.js`) that fails the phase on a malformed or
    dishonest document.
- Traces are captured per session ([ADR-0010](0010-agent-tracing.md)), and
  `--model` is an invocation parameter.
- Replay serves recorded documents through the same gates.
- **Text the runtime appends to the pull request.** The TPA verdict is added to
  the pull request body by the runtime (`lib/tpa-section.js`), not written by
  the model, because it reports facts there is nothing to phrase
  ([ADR-0005](0005-determinism-boundary.md)).

**Team decisions of 2026-11-30:**
- the judge is a new runtime role;
- the parent opens the pull request;
- `combine` is specified but **not implemented** in the first version, which
  stops at a `combine` verdict.

## Options Considered

### Option 1: A new runtime role, `judge`
A prompt, a read-only permission policy and a gate (`check-judgement.js`),
invoked through `remediation-phase` like any other role.
- **Pros:**
  - It reuses everything a role already gets: MaaS routing, `--model`, tracing
    into the run's grouping, honest exit status, replay through the same gate,
    and the image's version discipline.
  - The session can open files, so it reads the checkout, both diffs and the documents it
    needs rather than receiving everything in one prompt.
  - Read-only is enforced by the harness's permission policy, not requested in
    the prompt.
- **Cons:**
  - Claude Code is a heavier tool than one chat completion for a decision that
    mostly reads.
  - The judge shares the candidates' harness, so with the default model it also
    shares their model. The self-preference bias is real, and the spec answers
    it with disclosure, not avoidance.
  - Every change to the role needs a runtime image bump.
- **GA / support status:** as for the runtime (ADR-0002/0003).

### Option 2: A script calling the MaaS chat endpoint directly
- **Pros:** light, one request, and simple to point at a different model or
  provider.
- **Cons:**
  - Everything the judge might need has to be packed into one prompt up front,
    including two trees.
  - It sits outside the runtime's permission model, gates, tracing and replay,
    each of which would need reimplementing or would be missing.
  - It is a second way to call a model, with its own credential handling.
- **GA / support status:** MaaS endpoint as for the runtime.

### Option 3: EvalHub / TrustyAI evaluation as the judge
- **Pros:** the Red Hat product for evaluating model output (Milestone 2,
  Phase 5).
- **Cons:**
  - It is built to score outputs across a dataset, not to make one decision
    inside one run that gates a pull request.
  - It is not deployed yet, and putting it on the critical path couples
    delivery to a platform component.
  - The spec leaves cross-run scoring to `patch-quality.spec.md`, which is
    where EvalHub belongs. It can reuse the same criteria.
- **GA / support status:** to be checked when Phase 5 installs it.

### Option 4: No model — a deterministic ranking
Rank candidates by evidence class (demonstrated beats non-regression), then by
diff size.
- **Pros:** free, replayable and unbiased.
- **Cons:**
  - It cannot see what the spec's hardest case needs seeing: a demonstration
    that asserts the defect instead of its absence passes every computable
    check.
  - It can never `reject` two verified candidates, so it is a tie-breaker, not
    a judge.
- The computable part survives in Option 1's gate.

## Decision

**Option 1.** The judge is the runtime role `judge`, run by the parent through
`remediation-phase`.

**What it reads.**
- Before the session, the parent places each candidate's handoff inside its
  own workspace, under `candidates/<c>/`: `candidate.json`, `candidate.diff`
  and `out/`. The session's working directory is the parent's checkout — the
  commit both candidates started from — so a diff is read against the code it
  applies to. No candidate tree is copied.
- The policy lets the session read the workspace but not write it.
- Placing the candidates in the workspace, rather than adding the handoff
  volume as an extra directory, keeps the permission surface identical to the
  other read-only roles.

**What it may do.** `settings.judge.json`:
- Read is allowed.
- Write is allowed only on `out/judgement.json`.
- Bash, web and every other tool are denied.

**What it returns.** `out/judgement.json` contains:
- `terminal_state` — `selected` | `combine` | `rejected`;
- `selected`, or `base` + `fallback` + `take`;
- one `assessments.<c>` per candidate against the spec's four criteria;
- `rationale`;
- `models` — candidates' and the judge's.

**What checks it.** `lib/check-judgement.js` runs as the role's output gate and
reads the candidates' `verification.json` files. It fails the phase when any of
these holds:
- the schema is violated, or a candidate has no assessment;
- `selected` names a candidate that is not `verified`;
- a `combine` lacks `base`, `fallback` or `take`;
- the `fallback` is not `verified`, or the `base` never reached verification;
- the rationale is empty.

A failed gate is a failed phase. There is no retry, and no pull request.

**What follows.**
- **`selected`:** a new `adopt` Task applies the chosen candidate's diff to the
  parent's checkout with `git apply` (a diff that does not apply cleanly fails
  the run rather than delivering something else) and copies its phase
  documents into the parent's `out/`. The existing `remediation-sbom` and the existing deliver
  role run on it, so the inventory is built once, from the delivered tree.
- **`rejected`:** the run ends without a pull request and fails, with the
  rationale as its report.
- **`combine`:** for now, it ends like `rejected` but with its own outcome
  message ("combination requested, not implemented"). The judgement is kept.
  When combination is implemented, it runs the existing
  `remediation-patch-and-verify` on the adopted base with the judgement and the
  other diff as additional inputs, with delivery of the fallback on failure.
  *Superseded the same day — implemented as a third child run; see
  [Amendment](#amendment-2026-11-30-the-combination-is-a-third-child-run).*

**The rationale in the pull request.**
- A `lib/judgement-section.js` renders the verdict, the rationale, a summary
  of the candidate not delivered and the models involved.
- The deliver role's runtime step appends it the way it appends the TPA
  section, so it is there whatever the narrative says.
- The deliver session also sees `judgement.json` as one more document.

**Model.** The parent's `judge-model` parameter becomes `--model`, and empty
means the deployment default. The gate checks that `models` is present, and
the section discloses the case where the judge's model equals a candidate's.

**Bias.**
- Candidates are always presented in a fixed order, so the run stays
  replayable.
- The defence is the per-candidate assessment that must precede the verdict.
- Randomising or swapping the order and judging twice would cost a second
  session. It is left for evaluation to justify.

## Consequences

### Positive
- The only decision in the parent that needs a model is made inside the
  harness that already has permissions, tracing and replay, and it is checked
  by a gate before anything acts on it.
- An unverified candidate cannot reach a pull request through the judge. That
  is enforced by code, not by the prompt.
- The rationale is guaranteed to reach the reviewer, because the runtime
  appends it.
- Replay covers the judge for free: a recorded `judgement.json` goes through
  the same gate.

### Negative
- A new role means:
  - a prompt, a policy, a gate and its tests;
  - entries in `run-agent.sh`'s role lists and in `docs/agent-runtime.md`
    (`scripts/check-docs-sync.sh`);
  - a runtime image bump.
- With the default model, the judge and both candidates are the same model.
  That is disclosed, not avoided, until a second model is configured.
- Reading a change as a diff against the checkout is less direct than
  opening the changed file. The session can open the original and read the
  hunks, which suffices for the dependency-level changes this project makes.
- A `combine` verdict delivers nothing until combination is implemented. A
  judge that prefers combining on the demo application would make the demo end
  without a pull request. The prompt does not discourage `combine` to hide
  this; the gap is stated in the specs and the ROADMAP instead.
  *Resolved the same day by the amendment below.*

## Demo Impact

The judge box in the parent's graph is the moment the story turns: two
remediations in, one verdict out, with the rationale visible in the pull
request. A combination shows as a third child run, `…-c`, beside the two
candidates.

## Amendment 2026-11-30: the combination is a third child run

Combination is implemented, and not as a task of the parent as the Decision
anticipated. A combination that fails its verification must not stop the
parent, because the judge's fallback is still to be delivered. A failed
PipelineTask stops its Pipeline unless it sets `onError: continue`, and
Tekton does not allow `onError: continue` together with `retries` — the
bounded retry every patch gets. So the combination runs the way the
candidates do ([ADR-0014](0014-dual-candidate-orchestration.md)):

- `publish-judgement` hands the judgement to the handoff, and `combine`
  starts `<run>-c`, a PipelineRun of `remediate-combination`, through the
  same `remediation-candidate` task (`pipeline` parameter).
- `remediation-seed-combination` starts it from the run's checkout with the
  base candidate's diff applied — its demonstration test included — and its
  analysis and demonstration documents, and writes the brief patching reads:
  `out/combination.json` (base, other, what to take, why), the other
  candidate's diff, and both candidates' patch documents.
- `patch` runs with its own prompt plus `prompts/patch-combination.md`,
  appended by `run-agent.sh` only when the brief is present: same role, same
  policy, same gate. Then `verify`, with `retries: 1` as anywhere.
- `remediation-settle-combination` decides in the parent, by rule: the
  combination if it reached `verified`, the judge's fallback otherwise, and
  writes `out/settlement.json`. `adopt` applies whichever it names, and the
  pull request's judgement section says which and why.
- The combination's sessions are traced into the run's grouping with the
  suffix `-c`; its handoff is collected by the same cleanup.

Cost: a combine verdict adds one patch-and-verify (and its retry) to the
run, about a candidate's patching time. The parent's timeout covers it.

Validated 2026-11-30 on pmxh6 (OpenShift Pipelines 1.24.4): 14/14 replay
scenarios, among them `judged-combine` (the combination verified in
`<run>-c` and was delivered) and `judged-combine-fallback` (`<run>-c`
regressed on both attempts and failed; the parent delivered the fallback and
succeeded). Locally: seed, settle and adopt on real git trees for both
outcomes, and `run-agent-judge.test.sh` for the appended prompt. Not yet
seen in a real run — that needs the judge to choose `combine` on its own.

## Validation

2026-11-30:

- **Gate and section:** `agent-runtime/test/check-judgement.test.sh` (23
  cases) and `run-agent-judge.test.sh` (run-agent.sh end to end with a stub
  harness).
- **Replay on pmxh6:** the gate refused a recorded judgement selecting a
  regressed candidate (`judged-bad-judgement`), and let `rejected` and
  `combine` stand without delivering.
- **Real run** `demo-pmxh6-cve-2026-68079-b88m9` (judge on
  `claude-sonnet-4-6`, ~$0.15): verdict `selected` a. Its rationale was
  substantive rather than procedural: a had removed an application-level
  fallback that kept redeemed grants usable, b had only bumped the library,
  and b's own exploit test still failing after its change showed the bump
  alone did not remediate. The rationale, the table of candidates and the
  shared-model disclosure reached the pull request
  ([lw-apache-cxf-demo-pmxh6#2](https://github.com/lightwell-remediation/lw-apache-cxf-demo-pmxh6/pull/2)).
- **Two verified candidates, real run** `demo-pmxh6-b-cve-2026-68079-wtpl9`
  (2026-12-01, a fresh application repository): both applied the same
  version and the same source fix; the judge (~$0.21) selected a for its
  exploit test — a plain unit test, where b's loaded the whole Spring context
  to exercise one method. A difference of quality, not of correctness, which
  is what the judge exists to weigh
  ([lw-apache-cxf-demo-pmxh6-b#1](https://github.com/lightwell-remediation/lw-apache-cxf-demo-pmxh6-b/pull/1)).
- **Not yet exercised for real:** `rejected` and `combine` — only replayed.

## Related Decisions
- [ADR-0014](0014-dual-candidate-orchestration.md): where the judge runs and
  how candidates reach it.
- [ADR-0005](0005-determinism-boundary.md): the gate, the fallback rule and the
  appended section are computed; only the comparison is reasoned.
- [ADR-0002](0002-claude-code-maas-harness.md): one harness, the model as a
  parameter.
- [ADR-0010](0010-agent-tracing.md): the judge session is traced like any
  other.

## References
- Behaviour: [`judge.spec.md`](../../specs/agents/judge.spec.md),
  [`dual-agent.spec.md`](../../specs/agents/dual-agent.spec.md),
  [`pr-creation.spec.md`](../../specs/agents/pr-creation.spec.md)
- [Claude Code — settings and permission rules](https://code.claude.com/docs/en/settings)
- [Zheng et al., *Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena* (position, verbosity and self-enhancement bias)](https://arxiv.org/abs/2306.05685)
