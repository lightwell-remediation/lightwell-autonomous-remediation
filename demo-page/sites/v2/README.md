# v2 — two agents and a judge

The dual-agent pipeline, `remediate-judged`, as a live demo: one baseline, two
candidates in parallel, an LLM judge, a combination when it asks for one, one
pull request — told from two real runs. v1 (`../v1`) is the single sequence,
as the submission video was recorded.

Pipeline reference:
[`docs/dual-agent-run.md`](../../../docs/dual-agent-run.md).

```bash
make install
make dev        # http://localhost:5174
make build
```

## How it is put together

18 pages: page 0 is the architecture image, pages 1-17 the stages.

| Pages | Act | Category / colour |
|---|---|---|
| 0 | Target architecture | — |
| 1 | The problem | `problem` · amber |
| 2-3 | Two ways to run; the dual-agent run end to end | `future` · cyan |
| 4-16 | The run task by task, two real runs, verdicts, the pull request, traces, cost, tests, running it | `now` · emerald |
| 17 | What comes next | `next` · slate |

**All content is data.** [`src/data/stages.ts`](src/data/stages.ts) is the
file to edit for wording and ordering. Beyond v1's fields, a stage can carry
`runs` (per-task tables), `verdict` (a real judgement: candidates, states,
the judge's quoted rationale) and `comparison` (a plain table).

**The diagram is code.** [`src/components/JudgedFlow.tsx`](src/components/JudgedFlow.tsx)
draws the dual-agent run as SVG in three modes: `strip` (the parent's tasks,
lit to the current one), `full` (both candidate lanes, the judge and its
three exits, the combination and settle) and `lanes` (inside the candidates).
Filled dot: an agent decides; ring: a plain command.

**No autoplay budget.** It is presented live. Autoplay is off until switched
on in the header, and then holds every page for the chosen interval.

## Screenshots

| File | Page | What it shows |
|---|---|---|
| `tpa-advisory.png` | 1 | Trusted Profile Analyzer, the CVE in the inventory (from v1) |
| `judged-parent-graph.png` | 4 | The parent PipelineRun's graph in the console |
| `judged-children-list.png` | 5 | The PipelineRuns list: parent and `-a` / `-b` |
| `judged-judge-log.png` | 8 | The `judge` task log: the gate's summary |
| `judged-pr-judgement.png` | 12 | Run 2's pull request, its Judgement section — the PR body rendered by GitHub's markdown API (`gh api markdown`), since the capturing browser had no GitHub login for the private repository |
| `judged-mlflow-trace.png` | 13 | One session's trace in MLflow: the deliver session, its tool calls, model turns and prompt |
| `architecture-m2.png`, `architecture-m2-wide.png` | 0, 17 | From v1 |

All captures are from run 2 (`wtpl9`), captured 2026-12-01 at 1920×1080; the judge's log is cropped below the line naming the Lightwell repository URL. A missing file renders as a visible to-do, as in v1.

## Conventions

v1's, unchanged: rose and emerald only for a failing and a passing test
(`regression` / `verified` in the verdict card), mono for machine strings,
one line per bullet at the panel's width, cyan for what is still to come
(`next`), and every number traced to [`MEASUREMENTS.md`](MEASUREMENTS.md) —
anything not measured is left out, never estimated.
