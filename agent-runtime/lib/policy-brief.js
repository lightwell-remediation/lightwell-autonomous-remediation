#!/usr/bin/env node
// policy-brief.js — tell a session what its permission policy allows.
//
// Usage: policy-brief.js <settings.json>
// Exit:  0 and the brief on stdout; 1 if the file cannot be read or parsed.
//
// Without this a session learns its limits by calling a tool and being denied.
// Each denial costs a turn, and it is a tool error: the translator in front of
// a non-Claude model rejects a tool_result carrying is_error, which ends the
// session there. The brief is generated from the file the harness enforces,
// never written into a prompt, so the two cannot drift.
//
// Contract: specs/platform/agent-runtime.spec.md — Session Knows Its Policy

"use strict";

const fs = require("fs");

const file = process.argv[2];
let permissions;
try {
  permissions = JSON.parse(fs.readFileSync(file, "utf8")).permissions || {};
} catch (err) {
  console.error(`policy-brief: cannot read ${file}: ${err.message}`);
  process.exit(1);
}

const allow = Array.isArray(permissions.allow) ? permissions.allow : [];
const deny = Array.isArray(permissions.deny) ? permissions.deny : [];

const list = (rules) =>
  rules.length ? rules.map((r) => `- \`${r}\``).join("\n") : "- (none)";

// A bare tool name with no rule for any of its forms is not available at all;
// saying so explicitly is what stops a session from trying Bash "just once".
const bashAllowed = allow.some((r) => r === "Bash" || r.startsWith("Bash("));

process.stdout.write(
  [
    "# Your permission policy",
    "",
    "This session runs non-interactively under a fixed permission policy.",
    "Nobody can approve a request: a tool call that matches no allowed rule,",
    "or that matches a denied rule, is refused. A refused call does nothing,",
    "costs a turn and may end the session. Do not try one to find out.",
    "",
    "Allowed (a trailing `*` or `:*` matches any continuation of the command;",
    "a path pattern limits the tool to those paths):",
    "",
    list(allow),
    "",
    "Denied (these win over any allowed rule):",
    "",
    list(deny),
    "",
    bashAllowed
      ? "Run each shell command on its own, exactly in an allowed form: no " +
        "pipes, `&&`, `;` or redirections around it."
      : "You have no shell: Bash is not available in this session.",
    "If the task seems to need something outside this policy, do what the",
    "policy allows and say in your output what you could not do.",
    "",
  ].join("\n"),
);
