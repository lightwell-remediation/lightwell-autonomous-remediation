#!/usr/bin/env node
// judgement-section.js — render a dual-agent run's judgement as a section of
// the pull request body.
//
// Appended by the runtime, not written by the model, for the same reason as
// the TPA section: the reviewer must see the verdict, the rationale, what was
// not delivered and which models were involved, whatever the narrative chose
// to say (docs/adr/0015-llm-as-a-judge-runtime-role.md). For a combination it
// also says whether the combination itself was delivered or the judge's
// fallback was, and why.
//
// Usage: judgement-section.js <judgement.json> [candidates-dir]
//        settlement.json beside the judgement, where a combination was
//        attempted: which candidate was delivered and what the combination
//        reached.
// Prints nothing, and exits 0, when the judgement is unreadable — a missing
// section is better than a delivery that fails on its last step.
//
// Contract: specs/agents/judge.spec.md — The Rationale Reaches the Reviewer,
//           A Combination Is Verified Like Any Patch

"use strict";

const fs = require("fs");
const path = require("path");

const read = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};

const file = process.argv[2];
const j = read(file);
if (!j) process.exit(0);
const dir = path.dirname(path.resolve(file));
const candidatesDir = process.argv[3] || path.join(dir, "..", "candidates");
const settlement = read(path.join(dir, "settlement.json"));

const stateOf = (name) => {
  const v = read(path.join(candidatesDir, name, "out", "verification.json"));
  return v ? v.terminal_state || "unknown" : "did not reach verification";
};

const models = j.models || {};
const assessments = j.assessments || {};
const names = Object.keys(assessments).sort();
const combination = j.terminal_state === "combine";
const delivered = settlement
  ? settlement.delivered
  : j.terminal_state === "selected"
    ? j.selected
    : j.fallback;
// The judge writes prose that quotes code, and an @Annotation in it is an
// @mention to GitHub: it links, and notifies, whichever user has that name
// (seen in a real run: @SpringBootTest and @Autowired). Inside a code span
// GitHub mentions no one, so any @word is quoted as code.
const noMentions = (s) => s.replace(/(^|[^\w`])@([A-Za-z][\w.-]*)/g, "$1`@$2`");
const oneLine = (s) => noMentions(String(s || "").replace(/\s+/g, " ").trim());
const tick = (s) => (s ? `\`${s}\`` : "the default model");

const out = [];
out.push("## Judgement", "");
out.push(
  `This change was chosen by an LLM judge between ${names.length} independently ` +
    `produced candidates. Verdict: **${j.terminal_state}**` +
    (delivered ? `, delivering ${delivered === "c" ? "the **combination**" : `candidate **${delivered}**`}.` : ".")
);
out.push("");

const rows = names.map((n) => [n, models[n], stateOf(n)]);
if (combination && settlement) {
  const c = read(path.join(candidatesDir, "c", "candidate.json")) || {};
  rows.push([
    `c — ${j.base} + from ${j.other || names.find((n) => n !== j.base)}`,
    c.model,
    settlement.combination_state || "did not reach verification",
  ]);
}
out.push("| Candidate | Model | Verification | Delivered |");
out.push("|---|---|---|---|");
for (const [name, model, state] of rows) {
  const key = name.split(" ")[0];
  out.push(`| ${name} | ${tick(model)} | ${state} | ${key === delivered ? "yes" : "no"} |`);
}
out.push("");

if (combination) {
  out.push(
    `**Combination asked for:** take candidate **${j.base}** as the base and, ` +
      `from the other candidate, ${oneLine(j.take)}`
  );
  out.push("");
  if (settlement && settlement.delivered === "c") {
    out.push("The combination was patched on top of the base and verified like any patch; it is what this pull request delivers.");
  } else if (settlement) {
    out.push(
      `The combination reached **${settlement.combination_state || "nothing"}**` +
        (settlement.combination_reason ? ` — ${oneLine(settlement.combination_reason)}` : "") +
        `. Candidate **${settlement.delivered}**, the fallback the judge named, is delivered instead.`
    );
  }
  out.push("");
}

out.push(`**Why:** ${oneLine(j.rationale)}`);
for (const name of names.filter((n) => n !== delivered && !(combination && n === j.base))) {
  const a = assessments[name] || {};
  out.push("");
  out.push(
    `**Candidate ${name}, not delivered as is:** ${oneLine(a.evidence)} ${oneLine(a.change)}`.trim()
  );
}

const judge = models.judge;
out.push("");
out.push(`Judge model: ${tick(judge)}.`);
const shared = names.filter((n) => judge && models[n] === judge);
if (shared.length) {
  out.push(
    `The judge used the same model as candidate${shared.length > 1 ? "s" : ""} ` +
      `${shared.join(" and ")}; weigh the verdict accordingly.`
  );
}
process.stdout.write("\n" + out.join("\n") + "\n");
