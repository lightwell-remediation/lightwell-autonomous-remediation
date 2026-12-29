# ADR-0020: Isolate The Agent Session With Flags, Not `--bare`

## Status

Proposed

## Date

2026-12-28

## Layer

Agents

## Context

`run-agent.sh` started every session with `claude --bare` so that nothing from
the repository under remediation (its CLAUDE.md, hooks, MCP servers) could shape
the session. [ADR-0010](0010-agent-tracing.md) records one consequence of that
choice: hooks never run, so traces are exported after the run.

`--bare` does more than isolate. It sets `CLAUDE_CODE_SIMPLE=1`, and checked
against the pinned harness (Claude Code 2.1.295, in the runtime image, with a
fake Messages endpoint that records the request) the model gets:

| Launch | Tools in the request | System prompt |
|---|---|---|
| `--bare` | Bash, Edit, Read | ~300 characters |
| `--bare --tools Bash,Read,Edit,Write,Glob,Grep` | Bash, Edit, Read | ~300 characters |
| `--setting-sources "" --strict-mcp-config --disable-slash-commands --tools Bash,Read,Edit,Write,Glob,Grep` | Bash, Edit, Glob, Grep, Read, Write | ~27,000 characters (the standard one) |

Every role prompt and every role policy was written for Write, Glob and Grep.
The model was never given them. In the MLflow traces of the ln5ds and bgjh9
runs (December 2026), 0 of 22+ sessions called Write. The models created
`out/patch.json` with an Edit whose `old_string` was empty. To list or search
files they could only use the shell, and the policy refuses `ls`, `grep`,
`cat > …` and similar shell commands. The patch-only baseline on ln5ds
(2026-12-28, claude-sonnet-4-6) logged 1–6 refused commands per patch session.
0 of 4 runs verified on the first attempt. One run exhausted its turn budget on
the retry. The `feat/david/role-permissions-in-prompt` branch told the model
which tools it was allowed to use. It did not help, because the tools it listed
were not there.

## Options

### A. Keep `--bare`, rewrite the prompts for three tools

Tell the model to create files with an empty-`old_string` Edit, and allow
`ls`, `find` and `grep` in the policies.

- **Pros:** the isolation flag stays one flag.
- **Cons:** the model works without the standard system prompt's guidance on
  how to use its tools. Searching goes through shell allowlist patterns, which
  are harder to keep narrow than Glob and Grep. Every prompt and policy has to
  fight the harness's own defaults.

### B. Drop `--bare`, rebuild the isolation from flags, and test it (chosen)

`--setting-sources ""` (no user, project or local settings, so no CLAUDE.md,
AGENTS.md, `.claude/` hooks or permissions from the checkout),
`--strict-mcp-config` (no MCP servers, `.mcp.json` included),
`--disable-slash-commands` (no skills or commands) and
`--tools Bash,Read,Edit,Write,Glob,Grep`. `CLAUDE_CODE_DISABLE_CLAUDE_MDS=1` and
`CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` cover the rest.

- **Pros:** the model gets the tools the prompts and policies were written
  for, and the standard guidance on using them. `--settings` stays the only
  configuration the session sees.
- **Cons:** ADR-0010 called a flag-by-flag rebuild fragile, because nothing
  reports when it breaks. `agent-runtime/test/session-isolation.test.sh`
  addresses that. It runs `run-agent.sh` with the real harness against a fake
  endpoint, on a checkout that carries a poisoned CLAUDE.md, AGENTS.md,
  CLAUDE.local.md, `.claude/settings.json` (a hook and `Bash(*)`) and
  `.mcp.json`. It fails if any of them reaches the request, runs or starts, or
  if the tool set changes. Checked: it fails against the `--bare` launch (tool
  set) and against a launch without `--setting-sources ""` (CLAUDE.md and the
  hook). Each request carries about 7k more tokens of system prompt.

### C. Agent SDK instead of the CLI

- **Cons:** a rewrite of the harness boundary for one flag's side effect, and
  the starter kit ships the CLI.

## Decision

Option B. The session is launched without `--bare`, with the flags above.
The isolation test runs locally and in the runtime image on every harness bump.

## Consequences

- ADR-0010's decision does not change. The session's own policy carries no
  hook, and the checkout's settings are not loaded, so tracing is still
  exported after the run.
- A harness bump re-runs `session-isolation.test.sh` in the new image before
  the version moves, as `trace-capture.test.sh` already does for the MLflow
  client.
- The effect on stability is measured with the patch-only scenario
  (`scripts/test-patch.sh`), the same fixture and model before and after.

## Validation

- 2026-12-28: `session-isolation.test.sh` 5/5 with Claude Code 2.1.358 (local)
  and 2.1.295 (runtime image). Negative controls fail as expected.
- Pending: the patch-only baseline in the cluster against a `wip-` image of this
  change.
