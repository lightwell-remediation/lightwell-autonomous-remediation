---
name: sync-repo-docs
description: >-
  Audit and sync README, AGENTS.md, ROADMAP, docs/agent-runtime.md, and
  cross-links with the actual repository layout, scripts, skills, roles, flags
  and Makefile targets. Use when the user asks to align or review documentation,
  after adding/removing paths, skills or files under agent-runtime/, or when the
  docs-repo-alignment rule applies.
---

# Sync Repository Documentation

Keep **index docs** aligned with the repo. Component install guides are handled
by `document-feature`; this skill covers structure, skills tables, and links.

## Quick audit commands

From repo root:

```bash
# Skills vs AGENTS.md table
ls -1 .agents/skills/

# Stale path grep (should return nothing after a clean audit)
rg -n 'deploy/kustomize|agent/src|agent/prompts' --glob '*.md'
```

## Checklist

Copy and complete:

```
Repo docs sync:
- [ ] 1. Compare AGENTS.md § Project Structure with filesystem
- [ ] 2. Compare README.md § Project Structure (shorter) with filesystem
- [ ] 3. Compare AGENTS.md § Agent Skills with .agents/skills/
- [ ] 4. Fix ROADMAP.md links to non-existent paths
- [ ] 5. Verify README.md § Documentation links resolve
- [ ] 6. Run stale-path grep; fix any hits
- [ ] 7. Run scripts/check-docs-sync.sh; fix every DRIFT line in docs/agent-runtime.md
```

## docs/agent-runtime.md (checked by a script)

The Layout tree, the roles table, the flags and the variables of that document
drift whenever `agent-runtime/` changes, and nobody notices until a reader does.
`scripts/check-docs-sync.sh` compares them with their sources and exits 1 on drift:

| Document says | Source it is checked against |
|---|---|
| Layout tree | files under `agent-runtime/` (fixtures excluded), both directions |
| Roles table | `KNOWN_ROLES` in `run-agent.sh` |
| Flags table | the `--flag)` cases of `run-agent.sh` |
| Variables table | `secrets/secrets.template.env` (warning only) |

The script finds the gap; **you** write the description. Take it from the file's
own header comment, and do not guess what a file does.

## Project structure template (AGENTS.md)

Use this as the baseline when rewriting § Project Structure:

```
lightwell-autonomous-remediation/
├── .github/
│   ├── pull_request_template.md
│   └── workflows/
├── .cursor/
│   ├── rules/
│   └── skills/
├── AGENTS.md
├── README.md
├── assets/
└── docs/
    ├── ROADMAP.md
    ├── DemoJam _ Red Hat One 2027.pdf
    └── adr/
```

> Update this template as components are added (agents, deploy, pipelines, tests, etc.)

## After syncing

- Do not create new markdown files unless the user asked or `document-feature` requires it
- English for all committed `.md` files
