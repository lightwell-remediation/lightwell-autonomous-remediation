#!/usr/bin/env node
"use strict";
// pr-section.js — the section a Renovate run adds to the pull request body.
//
// Usage: pr-section.js <body.md> <out-dir> <vulnerability> <run-name> <result.md>
//
// <out-dir> is the run's document directory: renovate/advisories.json from the
// resolve step, and analysis.json, exploit.json, patch.json and
// verification.json from remediate's phases. In the judged mode, also
// judgement.json, settlement.json and ../candidates/<name>/candidate.json. Renovate's own text stays. The
// section sits between two markers, so a later run replaces its own section
// instead of stacking a second one. Everything in it comes from the run's
// documents; no session writes it (ADR-0005).
//
// Contract: specs/devsecops/renovate-trigger.spec.md — The Same Pull Request
// Is Updated

const fs = require("fs");
const path = require("path");

const START = "<!-- lightwell-remediation:start -->";
const END = "<!-- lightwell-remediation:end -->";

const readJson = (p, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
};

const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const code = (s) => "`" + String(s ?? "").replace(/`/g, "'") + "`";

/**
 * docs: {advisories, analysis, exploit, patch, verification}. Any may be
 * missing; the section says what the run established and no more.
 */
function render(docs, vulnerability, runName) {
  const { advisories = [], exploit, patch, verification, judgement, settlement, candidates = {} } = docs;
  const fixed = advisories.find((a) => a.vulnerability === vulnerability) || {};
  const lines = [START, "### Lightwell remediation", ""];

  lines.push(
    `Remediated **${cell(vulnerability)}**` +
      (fixed.package ? ` in ${code(fixed.package)} ${code(fixed.from)} → ${code(fixed.to)}` : "") +
      (fixed.advisory && fixed.advisory !== vulnerability ? ` (record ${code(fixed.advisory)})` : "") +
      "."
  );
  lines.push("");

  if (exploit && exploit.test) {
    lines.push(`- **Exploit test**: ${code(exploit.test)}${exploit.file ? ` in ${code(exploit.file)}` : ""}.` +
      (exploit.asserts ? ` It asserts that ${cell(exploit.asserts).replace(/^./, (c) => c.toLowerCase())}` : ""));
    lines.push("  It failed on this pull request's base, before the update.");
  }
  if (patch) {
    const moved = (patch.artifacts_moved || []).map((a) => `${code(a.coordinates)} ${code(a.from)} → ${code(a.to)}`);
    if (moved.length) lines.push(`- **Version**: ${moved.join("; ")}, as this pull request already proposed.`);
    const changes = patch.source_changes || [];
    if (changes.length) {
      lines.push("- **The update alone was not enough.** Application changes:");
      for (const c of changes) lines.push(`  - ${code(c.file)}: ${cell(c.what)}${c.why ? ` (${cell(c.why)})` : ""}`);
    } else {
      lines.push("- **The update alone is the fix**: no application code changed.");
    }
  }
  if (verification) {
    const e = verification.exploit_test || {};
    const regressions = (verification.regressions || []).length;
    lines.push(
      `- **Verification**: ${cell(verification.terminal_state)}` +
        (e.passed_after ? "; the exploit test passes" : "") +
        (verification.baseline_tests ? `; ${verification.baseline_tests} baseline test(s), ${regressions} regression(s)` : "") +
        "."
    );
  }

  if (judgement && judgement.terminal_state) {
    // The judged mode: which candidate was delivered, as adopt chose it.
    const delivered = judgement.terminal_state === "selected" ? judgement.selected
      : judgement.terminal_state === "combine" && settlement ? settlement.delivered : null;
    const model = delivered && candidates[delivered] && candidates[delivered].model;
    lines.push(
      `- **Judge**: ${cell(judgement.terminal_state)}` +
        (delivered ? `; delivered candidate ${code(delivered)}${model ? ` (${code(model)})` : ""}` : "") +
        "." + (judgement.rationale ? ` ${cell(judgement.rationale)}` : "")
    );
  }

  const others = advisories.filter((a) => a.vulnerability !== vulnerability);
  if (others.length) {
    lines.push("");
    lines.push(`This update also fixes the following, which this run did not remediate (one advisory per run):`);
    lines.push("");
    for (const a of others) {
      lines.push(`- ${cell(a.vulnerability)}${a.severity ? ` (${cell(a.severity)})` : ""}${a.summary ? `: ${cell(a.summary)}` : ""}`);
    }
  }

  lines.push("");
  lines.push(`<sub>Lightwell remediation run \`${cell(runName)}\`.</sub>`);
  lines.push(END);
  return lines.join("\n");
}

function splice(body, section) {
  const text = String(body || "");
  const s = text.indexOf(START);
  const e = text.indexOf(END);
  if (s !== -1 && e > s) {
    return text.slice(0, s) + section + text.slice(e + END.length);
  }
  return (text.trimEnd() ? text.trimEnd() + "\n\n---\n\n" : "") + section + "\n";
}

// candidates/<name>/candidate.json, as collect copies them into the run's
// workspace: the model each candidate ran with.
function readCandidates(dir) {
  const out = {};
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const c = readJson(path.join(dir, name, "candidate.json"), null);
    if (c) out[name] = c;
  }
  return out;
}

function main([bodyPath, outDir, vulnerability, runName, resultPath]) {
  if (!resultPath) {
    console.error("usage: pr-section.js <body.md> <out-dir> <vulnerability> <run-name> <result.md>");
    return 2;
  }
  let body = "";
  try {
    body = fs.readFileSync(bodyPath, "utf8");
  } catch {
    body = "";
  }
  const docs = {
    advisories: readJson(path.join(outDir, "renovate", "advisories.json"), []),
    analysis: readJson(path.join(outDir, "analysis.json"), null),
    exploit: readJson(path.join(outDir, "exploit.json"), null),
    patch: readJson(path.join(outDir, "patch.json"), null),
    verification: readJson(path.join(outDir, "verification.json"), null),
    judgement: readJson(path.join(outDir, "judgement.json"), null),
    settlement: readJson(path.join(outDir, "settlement.json"), null),
    candidates: readCandidates(path.join(outDir, "..", "candidates")),
  };
  fs.writeFileSync(resultPath, splice(body, render(docs, vulnerability, runName)));
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { render, splice, START, END };
