#!/usr/bin/env node
// retry-brief.js — what the previous attempt's verification found, as a
// section of the patch prompt for the second attempt.
//
// The bounded retry exists so a second attempt can address the cause the
// first one missed (code-patching.spec.md — A Returned Regression Is
// Addressed at Its Cause). The evidence was on disk but nothing put it in
// front of the session: the second attempt started from the same prompt as
// the first, and two real runs repeated the same incomplete patch. The
// runtime states it here, computed from the documents, instead of hoping
// the session goes looking (docs/adr/0005-determinism-boundary.md).
//
// Usage: retry-brief.js <verification.json> [exploit.json]
// Prints nothing, and exits 0, unless the verification reached `regression`
// — the only state that is retried.

"use strict";

const fs = require("fs");

const read = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};

const [verificationFile, exploitFile] = process.argv.slice(2);
const v = read(verificationFile);
if (!v || v.terminal_state !== "regression") process.exit(0);
const e = (exploitFile && read(exploitFile)) || {};
const line = (s) => String(s || "").replace(/\s+/g, " ").trim();

const out = [];
out.push("## This is the second attempt");
out.push("");
out.push(
  "Your first patch did not verify. The working directory still holds that change. " +
    "Read what verification established before touching anything — the full document " +
    `is \`${verificationFile}\` — and address the cause it names, not the symptom.`
);
out.push("");
if (v.reason) out.push(`**Why it did not verify:** ${line(v.reason)}`, "");

const x = v.exploit_test || {};
if (x.available && x.passed_after === false) {
  out.push(
    `**The defect is still there.** The test written to demonstrate it${
      e.test ? `, \`${e.test}\`,` : ""
    } failed before your change and still fails after it.`
  );
  if (e.asserts) out.push(`It asserts: ${line(e.asserts)}`);
  if (e.exercises) out.push(`It exercises: ${line(e.exercises)}`);
  if (e.file) out.push(`Read it: \`${e.file}\`.`);
  out.push(
    "Moving the version was not enough. Find what in the application still produces the " +
      "behaviour the test rejects — a call that has to change, or code of the application's own " +
      "that re-creates the defect — and fix that, with coverage, within the remediation's scope."
  );
  out.push("");
}

const regressions = (v.regressions || []).filter((r) => r.attribution !== "asserts-changed-behaviour");
if (regressions.length) {
  out.push("**Tests your change broke:**");
  for (const r of regressions) {
    out.push(`- \`${r.test}\`${r.detail || r.asserts ? ` — ${line(r.detail || r.asserts)}` : ""}`);
  }
  out.push("");
}
if ((v.missing_or_altered || []).length) {
  out.push(
    `**Baseline tests missing or altered:** ${v.missing_or_altered.map((t) => `\`${t}\``).join(", ")}. ` +
      "Restore them; never weaken a test to make the suite pass."
  );
  out.push("");
}
if (v.not_established) out.push(`**Not established:** ${line(v.not_established)}`, "");

out.push(
  "If you cannot establish the cause, report `cannot-patch` and say why: this is the last attempt, " +
    "and a speculative change here is worse than an admitted gap."
);
process.stdout.write("\n\n" + out.join("\n") + "\n");
