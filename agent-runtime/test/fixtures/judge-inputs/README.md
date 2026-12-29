# Judge inputs

Recorded pairs of candidates for `scripts/test-judge.sh` and Pipeline
`remediate-judge` (orchestration-strategy.spec.md — The Judge Can Be Measured on
Its Own).

Each directory holds:

| File | What |
|---|---|
| `candidates.tar.gz` | `candidates/<name>/` exactly as `collect` leaves it in a dual-agent run: `candidate.json`, `candidate.diff`, `terminal-state`, `analysis-state` and the candidate's `out/` documents |
| `fixture.vars` | `RECORD` (the vulnerability record, relative to the repository root), `VULNERABILITY`, `SOURCE_RUN` and `VERDICT`, the verdict of the run they came from |

A recording is taken from a real run's workspace while its judge runs, read
only (`tar` of `/workspace/source/candidates` in the judge pod), because the
run removes the handoff when it ends. The candidates' diffs are against the
application they were made on, so pass that repository to `--repo`.

## Recordings

| Directory | Candidates | Recorded verdict |
|---|---|---|
| `cxf-hello-world-glm-muse-86bsj` | a GLM 5.3 (not verified: patching ran out of turns), b Muse (verified) | selected b (Opus 4.6). Only one candidate can be chosen, so it checks the verdict's form more than the judgement |
| `cxf-hello-world-muse-inkling-nqhmm` | a Muse (verified), b Inkling 2 Small (verified) | selected b (GLM 5.3). Both deliverable: the one that measures a judge's choice |
