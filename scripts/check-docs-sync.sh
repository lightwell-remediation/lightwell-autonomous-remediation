#!/usr/bin/env bash
# check-docs-sync.sh — does docs/agent-runtime.md still describe agent-runtime/?
#
# Four things drift, and each is checked against its source, not by eye:
#
#   files      every file under agent-runtime/ (fixtures excluded) is named in
#              the Layout tree, and every file the tree names exists
#   roles      every role in KNOWN_ROLES (run-agent.sh) has a row in the roles table
#   flags      every --flag run-agent.sh parses is mentioned
#   variables  every variable in secrets.template.env is mentioned (warning only:
#              a few are read by tests and scripts, not the runtime)
#
# Run it after changing anything under agent-runtime/, and from the
# sync-repo-docs skill. Exit status: 0 in sync, 1 drift, 2 usage error.

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT" || exit 2
for f in docs/agent-runtime.md agent-runtime/run-agent.sh secrets/secrets.template.env; do
  [ -r "$f" ] || { echo "check-docs-sync: cannot read $f" >&2; exit 2; }
done

exec python3 -I - <<'PY'
import os, re, sys

doc = open("docs/agent-runtime.md").read()
runner = open("agent-runtime/run-agent.sh").read()
template = open("secrets/secrets.template.env").read()
problems, warnings = [], []

# ---- files ----------------------------------------------------------------
m = re.search(r"## Layout\n\n```\n(.*?)```", doc, re.S)
if not m:
    print("check-docs-sync: no Layout block in docs/agent-runtime.md", file=sys.stderr)
    sys.exit(2)
tree = m.group(1)

def expand(token):
    b = re.search(r"\{([^}]*)\}", token)
    if not b:
        return [token]
    return [x for opt in b.group(1).split(",")
            for x in expand(token[:b.start()] + opt + token[b.end():])]

named = set()
for token in re.findall(r"[A-Za-z0-9_.{},-]+", tree):
    if re.search(r"\.(sh|js|py|md|json)$", token) or token == "Containerfile":
        named.update(expand(token))

actual = {}
for root, dirs, files in os.walk("agent-runtime"):
    if root.startswith("agent-runtime/test/fixtures"):
        continue
    for name in files:
        actual.setdefault(name, os.path.join(root, name))

for name, path in sorted(actual.items()):
    if name not in named:
        problems.append(f"files: {path} is not in the Layout tree")
for name in sorted(named):
    if name not in actual and not name.startswith("settings."):
        problems.append(f"files: the Layout tree names {name}, which does not exist")
    elif name.startswith("settings.") and name not in actual:
        problems.append(f"files: the Layout tree names {name}, which does not exist")

# ---- roles ----------------------------------------------------------------
r = re.search(r"KNOWN_ROLES=\(([^)]*)\)", runner)
roles = re.findall(r'"([a-z]+)"', r.group(1)) if r else []
if not roles:
    problems.append("roles: could not read KNOWN_ROLES from run-agent.sh")
for role in roles:
    if role == "default":
        continue
    if not re.search(rf"^\| `{role}` \|", doc, re.M):
        problems.append(f"roles: `{role}` has no row in the roles table")

# ---- flags ----------------------------------------------------------------
for flag in sorted(set(re.findall(r"^\s+(--[a-z][a-z-]*)\)", runner, re.M))):
    if flag not in doc:
        problems.append(f"flags: {flag} is parsed by run-agent.sh and not documented")

# ---- variables ------------------------------------------------------------
for var in sorted(set(re.findall(r"^#?\s*([A-Z][A-Z0-9_]{2,})=", template, re.M))):
    if var not in doc:
        warnings.append(f"variables: {var} is in secrets.template.env and not documented")

for w in warnings:
    print(f"warn  {w}")
for p in problems:
    print(f"DRIFT {p}")
print(f"check-docs-sync: {len(problems)} drift, {len(warnings)} warning(s)")
sys.exit(1 if problems else 0)
PY
