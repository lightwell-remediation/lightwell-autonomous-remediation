# The dual-agent run — `remediate-judged`

Two agents remediate the same vulnerability independently; an LLM judge
decides which remediation, if any, reaches a reviewer — or asks for the two to
be combined. At most one pull request, opened by the run after the judgement.

It is the second way to run a remediation. The first, `remediate`, is
unchanged and still valid on its own ([orchestration.md](orchestration.md)).

- Behaviour: [`dual-agent.spec.md`](../specs/agents/dual-agent.spec.md),
  [`judge.spec.md`](../specs/agents/judge.spec.md)
- Decisions: [ADR-0014](adr/0014-dual-candidate-orchestration.md) (the run and
  its children), [ADR-0015](adr/0015-llm-as-a-judge-runtime-role.md) (the
  judge, and the combination as a third child)
- The `judge` role and the combination prompt in the runtime:
  [agent-runtime.md — Roles](agent-runtime.md#roles)

## The two ways at a glance

| | `remediate` | `remediate-judged` |
|---|---|---|
| Agents | One sequence | Two candidates in parallel, a judge, and a combination when the judge asks for one |
| Checkout and baseline | Taken by the sequence, after the analysis | Taken once by the parent, before either candidate |
| Who opens the pull request | The sequence, when verification passes | The parent, after the judge's verdict passed its gate |
| PipelineRuns | One | The parent plus `<run>-a`, `<run>-b` and, on `combine`, `<run>-c` |
| Models | `--model` | `--model-a`, `--model-b`, `--judge-model`, `--combine-model` |
| Launch | `scripts/run-remediation.sh <record>` | `scripts/run-remediation.sh <record> --judged` |
| Measured duration | 7–11 min | 19m33s and 23m25s (two real runs, path A) |

Both candidates use the same harness and, by default, the same model.
Different models are a parameter away; a different harness waits for a
second one to be admitted ([`harness-selection.spec.md`](../specs/agents/harness-selection.spec.md)).

## The flow

```
remediate-judged (the parent — holds the application claim)

claim → checkout → baseline → green? → publish-base
                                │ no
                                ↓ run fails, no candidate started

        ┌─ candidate-a ──→  <run>-a  (remediate-candidate)  seed → analyse → demonstrate → patch ⇄ verify → export
        └─ candidate-b ──→  <run>-b  (remediate-candidate)  seed → analyse → demonstrate → patch ⇄ verify → export

→ collect ─┬─ nothing verified ─────────────→ run fails, no judgement
           ├─ every analysis no-action-needed → run succeeds, no judgement
           └─ at least one verified
               ↓
            judge ─┬─ rejected → run fails, no pull request
                   ├─ selected ──────────────────────────────────────────────────┐
                   └─ combine → publish-judgement → combine ──→ <run>-c          │
                                                    (remediate-combination)      │
                                                    seed → patch ⇄ verify → export
                                                    → settle: c if verified,     │
                                                      else the judge's fallback ─┤
                                                                                 ↓
                                                               adopt → sbom → deliver

finally: outcome · trace · cleanup
```

`⇄` is the bounded retry: verification returns a regression to patching once,
exactly as in `remediate`.

## Task by task

### The parent, `remediate-judged`

| Task | What it does | Image | Identity | Skipped when |
|---|---|---|---|---|
| `claim-application` | Refuses to start while another run remediates the same application. Only the parent carries the `lightwell.dev/application` label, so its own candidates never trip it | cli | `lightwell-run-claim` | — |
| `checkout` | Clones the requested branch once and records the commit. A replay creates an empty repository instead | agent | agent | — |
| `baseline` | Runs the application's suite on the unmodified checkout — the same Task `remediate` uses, run once for both candidates | agent | agent | — |
| `publish-base` | Copies the checkout (without `target/`) and the baseline to the handoff, `<run>/base/` | agent | agent | baseline red |
| `candidate-a`, `candidate-b` | Each creates one child PipelineRun with `oc`, waits for its `completionTime`, and reads what it reached from its handoff. Succeeds whenever the child finished: a failed candidate is evidence for the judge, not a failure of the run | cli | `lightwell-orchestrator` | baseline red |
| `collect` | Copies both handoffs into the workspace (`candidates/a`, `candidates/b`) and decides: `judge`, `nothing-needed` or `no-candidate` | agent | agent | baseline red |
| `judge` | The runtime's read-only `judge` role. Writes `out/judgement.json`; its gate refuses a verdict that selects, or falls back to, a candidate that did not verify | agent | agent | nothing to judge |
| `publish-judgement` | Hands a `combine` judgement to the combination run | agent | agent | verdict not `combine` |
| `combine` | The same candidate task, starting `<run>-c` of `remediate-combination` | cli | `lightwell-orchestrator` | verdict not `combine` |
| `settle` | By rule, not judgement: the combination if it reached `verified`, the judge's fallback otherwise. Writes `out/settlement.json` | agent | agent | verdict not `combine` |
| `adopt` | Applies the delivered candidate's diff to the parent's checkout with `git apply` and copies its documents into `out/`. A diff that does not apply fails here | agent | agent | verdict `rejected` |
| `sbom` | Regenerates the inventory from the delivered tree and validates it in TPA — once per run, not per candidate | agent | agent | verdict `rejected` |
| `deliver` | Opens the one pull request. The runtime appends the judgement section to the body | agent | agent | verdict `rejected` |
| `outcome` *(finally)* | The run's single exit status, from task statuses and the workspace's documents | agent | agent | — |
| `trace` *(finally)* | Exports the judge and delivery sessions into the run's MLflow experiment | agent | `lightwell-tracer` | — |
| `cleanup` *(finally)* | Cancels any child still running, removes `<run>/` from the handoff, and sweeps directories of runs that finished or no longer exist | cli | `lightwell-orchestrator` | — |

### A candidate, `remediate-candidate` (`<run>-a`, `<run>-b`)

| Task | What it does |
|---|---|
| `seed` | Copies the parent's checkout and baseline into the candidate's own workspace — no clone, no suite run |
| `analyze` | The `analyze` role, on that checkout. Per candidate: two analyses that disagree are information for the judge |
| `demonstrate` | Writes the exploit test meant to fail on the vulnerable code (`retries: 1` for an output-cap refusal only) |
| `patch-and-verify` | Patches and verifies against the parent's baseline, with the one bounded retry |
| `export` *(finally)* | Hands the candidate off, whatever happened: documents and diff (see below) |
| `trace` *(finally)* | Exports its sessions into the **parent's** experiment, suffixed `-a` / `-b` |

No inventory and no delivery — those belong to the parent.

### The combination, `remediate-combination` (`<run>-c`)

| Task | What it does |
|---|---|
| `seed` | The parent's checkout with the base candidate's diff applied — its exploit test included — and its analysis and demonstration documents. Also writes the brief: `combination.json` (base, other, what to take, why), the other candidate's diff, both candidates' patch documents |
| `patch-and-verify` | The ordinary `patch` role with `prompts/patch-combination.md` appended, then `verify`, with the usual retry |
| `export`, `trace` *(finally)* | As for a candidate, suffix `-c` |

It is a child run, not a task of the parent, because a combination that fails
must not stop the parent — the fallback still has to be delivered — and
Tekton does not allow `retries` and `onError: continue` on the same
PipelineTask ([ADR-0015 — Amendment](adr/0015-llm-as-a-judge-runtime-role.md#amendment-2026-11-30-the-combination-is-a-third-child-run)).

## The handoff

PVC `lightwell-candidates` (RWX, 5Gi, CephFS on RHDP), mounted as a plain
volume like the Maven cache. One directory per parent run:

```
<run>/
├── base/
│   ├── repo/                    the checkout, with history, without target/
│   └── out/baseline-tests*.txt  the one baseline every candidate is verified against
├── a/  b/  c/
│   ├── candidate.json           run, model, analysis / demonstration / verification states
│   ├── candidate.diff           the whole change against the shared commit (git diff --binary, new files included)
│   ├── analysis-state           the same states as plain text, for the cli image
│   ├── terminal-state
│   └── out/                     the phase documents, without traces or session logs
└── judgement.json               only on combine, for the combination run
```

No candidate tree is copied: the diff applied to the parent's checkout — the
same commit — reproduces it. That is what the judge reads and what `adopt`
applies.

## How a run ends

| Situation | Parent status | Pull request | `outcome` says |
|---|---|---|---|
| A verified candidate selected | Succeeded | Yes, that candidate | `remediated, judged and delivered — candidate a` |
| `combine`, the combination verified | Succeeded | Yes, the combination | `… the combination of base a with what was taken from the other candidate` |
| `combine`, the combination failed | Succeeded | Yes, the judge's fallback | `… the combination did not verify, so the fallback, candidate a` |
| Every analysis `no-action-needed` | Succeeded | No | `nothing needed doing` |
| `rejected` | **Failed** | No | `the judge rejected both candidates: <rationale>` |
| No candidate verified | **Failed** | No | `no candidate reached verified; there was nothing to judge` |
| A verdict the gate refused | **Failed** | No | `the judgement did not stand` |
| Baseline red | **Failed** | No | `the baseline did not pass … no candidate was started` |

A failed candidate shows as **Succeeded** in the parent's graph and **Failed**
in its own run (`<run>-b`): the parent's task reports that the candidate
finished, the child reports what it reached.

## Running it

**Prerequisites.** The remediation chart deployed from a revision that has
the dual-agent run (it creates the two Pipelines, the Tasks, the
`lightwell-candidates` PVC and the `lightwell-orchestrator` service account),
a ReadWriteMany storage class, and everything `remediate` needs
([orchestration.md — Setting the namespace up](orchestration.md#setting-the-namespace-up)).

```bash
scripts/run-remediation.sh lightwell/datasets/osv/GHSA-7mxw-qv85-693m.json --vulnerability CVE-2026-68079 --judged
scripts/run-remediation.sh <record> --judged --model-a <id> --model-b <id> --judge-model <id> --combine-model <id>
scripts/run-remediation.sh <record> --judged --image <wip-ref>   # children inherit the image
```

The record forms, `--repo`, `--branch` and the token per application are the
same as for `remediate`. The parent's name is capped at 33 characters so its
children, `<run>-a`/`-b`/`-c`, fit in 35. The parent's timeout is 4 h — two
candidates in parallel, a combination if asked for, the judge and delivery;
each child has its own 1h30m.

Cancelling the parent cancels its children: the candidate task traps the
SIGTERM its pod receives and cancels its child. Deleting the parent deletes
its children (an `ownerReference` from each child to the candidate's TaskRun,
which the parent owns).

## Reading a run

- **Console** — the parent's graph shows the two candidate boxes side by side;
  each child is its own PipelineRun with its phase graph, listed in the
  PipelineRuns page like any other run. (Owned by a TaskRun, not by the parent
  PipelineRun: the console hides PipelineRuns that have a PipelineRun owner.)
  Label `lightwell.dev/candidate-of=<run>` lists them from the CLI.
- **The decisions, in order** — logs of `collect` (how many verified, what
  next), `judge` (the gate's summary: verdict, candidates' states),
  `settle` (combination or fallback), `outcome` (the exit status and why).
- **The judgement** — `out/judgement.json` is gone with the workspace; its
  rationale, the candidates' table, the combination's fate and the
  shared-model disclosure are in the pull request's **Judgement** section.
- **MLflow** — one experiment, `lightwell/<run>`. Sessions
  `<run>-analyze-a`, `<run>-patch-b`, `<run>-verify-c`, … for the children,
  `<run>-judge` and `<run>-deliver` for the parent. A retry is a second trace
  in the same session.

## Testing it for nothing

```bash
scripts/test-pipeline.sh                       # 6 remediate + 8 judged-* scenarios, no inference
scripts/test-pipeline.sh judged-combine-fallback
scripts/test-candidate-cancel.sh               # does cancelling reach the candidate task's script?
agent-runtime/test/check-judgement.test.sh     # the judge's gate and the PR section
agent-runtime/test/run-agent-judge.test.sh     # run-agent.sh around judge and combination sessions, stub harness
```

Each `judged-*` scenario asserts the parent's status, which tasks were
skipped, and each child's own status. What each covers:
[scenarios/README.md](../agent-runtime/test/fixtures/scenarios/README.md#dual-agent-scenarios).

Replays never invoke `run-agent.sh` — they serve recorded documents — so they
cannot catch what happens around a session. The runtime tests above do; keep
them in step with `run-agent.sh`.

## Validated

2026-11-30, cluster pmxh6, OpenShift Pipelines 1.24.4, runtime `wip-` image of
this branch:

- 14/14 replay scenarios, including a combination delivered and a failed
  combination falling back.
- Cancellation: the SIGTERM trap ran in the second the TaskRun was cancelled.
- Real run `demo-pmxh6-cve-2026-68079-b88m9` (path A, all on
  `claude-sonnet-4-6`): 19m33s. Checkout 33s and baseline 37s, once;
  candidate a 11m54s (verified first attempt), candidate b 13m03s
  (regression after its retry); judge 1m15s, ~$0.15, selected a; sbom 1m23s;
  deliver 1m38s. One pull request,
  [lw-apache-cxf-demo-pmxh6#2](https://github.com/lightwell-remediation/lw-apache-cxf-demo-pmxh6/pull/2).

2026-12-01, same cluster, a freshly provisioned application repository
(`provision-app-repo.sh pmxh6-b --no-push`, run with `--repo`):

- Real run `demo-pmxh6-b-cve-2026-68079-wtpl9`: 23m25s. **Both candidates
  verified** (14m16s and 14m32s, each after its retry); the judge (~$0.21)
  selected a over b for a plain unit test against b's full Spring context,
  with the same fix in both.
  [lw-apache-cxf-demo-pmxh6-b#1](https://github.com/lightwell-remediation/lw-apache-cxf-demo-pmxh6-b/pull/1).
  Tekton reports such a run `Completed` rather than `Succeeded`, because the
  combination tasks were skipped; both mean success.

Not yet seen in a real run: `combine` and `rejected` — each needs the judge to
arrive there on its own.

## Troubleshooting

**Every phase fails right after a session that completed** — `run-agent.sh:
line N: CANDIDATES_DIR: readonly variable`. A prefix assignment to a readonly
variable, which bash refuses even for one command, broke every role's gate.
Fixed by passing the gate's environment through `env`; seen on the first real
run after 13 green replays. `run-agent-judge.test.sh` covers it.

**The pull request @mentions strangers** — the judge quoted Java annotations
(`@SpringBootTest`, `@Autowired`) and GitHub turned them into mentions of
whoever owns those user names (run `wtpl9`, 2026-12-01). The judgement section
now quotes any `@word` as code, where GitHub mentions no one
(`check-judgement.test.sh`). The deliver session's own narrative is not
covered by this.

**The judged Pipelines fail on a parameter `candidate`** — the shared Tasks
(`remediation-phase`, `remediation-patch-and-verify`) are from a revision
without the dual-agent run, typically because ArgoCD reconciled them back
while the rest was applied by hand. Deploy the whole chart from one revision.

**A hand-applied chart disappears** — ArgoCD's `selfHeal` reverts it.
Iterating on a cluster before the branch is tracked: pause the
`agents-remediation-pipeline` Application's automated sync (keep a copy of
its `syncPolicy`), apply with `helm template … | oc apply`, and restore the
policy afterwards ([helm-before-argocd convention](orchestration.md#deploying)).

**Handoff directories left behind** — a run cancelled with `status:
Cancelled`, or whose timeout elapsed, does not run its `finally`, so its
`cleanup` never ran. The next judged run's `cleanup` sweeps it.

**A candidate is still running after its parent was cancelled** — the SIGTERM
trap is best effort. It cannot do harm (a candidate never pushes or opens a
pull request); it runs to its own 1h30m, or cancel it by hand.

## Limitations

- Same harness, and by default the same model, for both candidates and the
  judge: the judge's self-preference is disclosed in the pull request, not
  avoided.
- Two candidates finishing at the same moment could race to create the MLflow
  experiment; one export would then fail, losing those traces but never the
  run (ADR-0010).
- A run is about twice the single sequence's time, and longer with a
  combination; the GitHub App token lasts one hour, so the delivery at the end
  is the step most exposed to it expiring
  ([ADR-0012](adr/0012-per-deployment-app-repo-and-github-app-token.md)).
- Whether two candidates produce better remediations than one is a
  measurement for `patch-quality.spec.md`, not something this run proves.

## References

- [Tekton — Pipelines in Pipelines, known limitations](https://github.com/tektoncd/pipeline/blob/main/docs/pipelines-in-pipelines.md#known-limitations)
  — why the children are created with `oc`
- [Tekton — `onError` on a PipelineTask](https://github.com/tektoncd/pipeline/blob/main/docs/pipelines.md)
  — "Setting `Retry` and `OnError:continue` at the same time is NOT allowed"
- [Tekton — Cancelling a PipelineRun, `finally` and timeouts](https://github.com/tektoncd/pipeline/blob/main/docs/pipelineruns.md)
- [Red Hat OpenShift Pipelines 1.20 — Installing and configuring](https://docs.redhat.com/en/documentation/red_hat_openshift_pipelines/1.20/pdf/installing_and_configuring/Red_Hat_OpenShift_Pipelines-1.20-Installing_and_configuring-en-US.pdf)
  — the `alpha` value of `enable-api-fields` is not supported
- [Kubernetes — Owners and dependents](https://kubernetes.io/docs/concepts/overview/working-with-objects/owners-dependents/)
