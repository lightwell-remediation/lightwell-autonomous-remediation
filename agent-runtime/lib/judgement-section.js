#!/usr/bin/env node
// judgement-section.js — render a dual-agent run's judgement as a section of
// the pull request body.
//
// Appended by the runtime, not written by the model, for the same reason as
// the TPA section: the reviewer must see the verdict, the rationale, what was
// not delivered and which models were involved, whatever the narrative chose
// to say (docs/adr/0015-llm-as-a-judge-runtime-role.md).
//
// Usage: judgement-section.js <judgement.json> [candidates-dir]
// Prints nothing, and exits 0, when the judgement is unreadable — a missing
// section is better than a delivery that fails on its last step.
//
// Contract: specs/agents/judge.spec.md — The Rationale Reaches the Reviewer

"use strict";

const fs = require("fs");
const path = require("path");

const file = process.argv[2];
let j;
try {
  j = JSON.parse(fs.readFileSync(file, "utf8"));
} catch {
  process.exit(0);
}
const candidatesDir =
  process.argv[3] || path.join(path.dirname(path.resolve(file)), "..", "candidates");

const stateOf = (name) => {
  try {
    const v = JSON.parse(
      fs.readFileSync(path.join(candidatesDir, name, "out", "verification.json"), "utf8")
    );
    return v.terminal_state || "unknown";
  } catch {
    return "did not reach verification";
  }
};

const models = j.models || {};
const assessments = j.assessments || {};
const names = Object.keys(assessments).sort();
const delivered = j.terminal_state === "selected" ? j.selected : j.fallback;
const oneLine = (s) => String(s || "").replace(/\s+/g, " ").trim();
const model = (name) => (models[name] ? `\`${models[name]}\`` : "the default model");

const out = [];
out.push("## Judgement", "");
out.push(
  `This change was chosen by an LLM judge between ${names.length} independently ` +
    `produced candidates. Verdict: **${j.terminal_state}**` +
    (delivered ? `, delivering candidate **${delivered}**.` : ".")
);
out.push("");
out.push("| Candidate | Model | Verification | Delivered |");
out.push("|---|---|---|---|");
for (const name of names) {
  out.push(`| ${name} | ${model(name)} | ${stateOf(name)} | ${name === delivered ? "yes" : "no"} |`);
}
out.push("");
out.push(`**Why:** ${oneLine(j.rationale)}`);
const others = names.filter((n) => n !== delivered);
for (const name of others) {
  const a = assessments[name] || {};
  out.push("");
  out.push(`**Candidate ${name}, not delivered:** ${oneLine(a.evidence)} ${oneLine(a.change)}`.trim());
}
const judge = models.judge;
out.push("");
out.push(`Judge model: ${judge ? `\`${judge}\`` : "the default model"}.`);
const shared = names.filter((n) => judge && models[n] === judge);
if (shared.length) {
  out.push(
    `The judge used the same model as candidate${shared.length > 1 ? "s" : ""} ` +
      `${shared.join(" and ")}; weigh the verdict accordingly.`
  );
}
process.stdout.write("\n" + out.join("\n") + "\n");
