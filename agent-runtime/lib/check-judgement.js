#!/usr/bin/env node
// check-judgement.js — hold a judgement to what the candidates' own documents say.
//
// Usage: check-judgement.js <judgement.json>
//        CANDIDATES_DIR  where the candidates were handed off (default:
//                        <judgement dir>/../candidates), one directory per
//                        candidate holding out/verification.json
// Exit:  0 a well-formed verdict the evidence allows: selected, combine or
//        rejected. Whether the run delivers is the pipeline's call, read from
//        terminal_state; this only decides whether the judgement stands.
//        1 malformed, or a verdict that contradicts the candidates' evidence
//
// The judge compares; this checks what needs no comparing. A model choosing a
// candidate that did not verify would undo the one guarantee every pull
// request carries, so that is made impossible rather than unlikely
// (docs/adr/0005-determinism-boundary.md).
//
// Contract: specs/agents/judge.spec.md — The Verdict Is Checked Before Anything Acts on It

"use strict";

const fs = require("fs");
const path = require("path");

const VERDICTS = new Set(["selected", "combine", "rejected"]);
// The four criteria of judge.spec.md — Assess Each Candidate Before Comparing Them.
const CRITERIA = ["remediation", "evidence", "change", "unexplained"];

const file = process.argv[2];
if (!file) {
  console.error("check-judgement: usage: check-judgement.js <judgement.json>");
  process.exit(1);
}

const fail = (message) => {
  console.error(`run-agent: ${message}`);
  process.exit(1);
};

if (!fs.existsSync(file)) fail(`the judge produced no document at ${file}`);

let j;
try {
  j = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (err) {
  fail(`cannot parse ${file}: ${err.message}`);
}

const candidatesDir =
  process.env.CANDIDATES_DIR ||
  path.join(path.dirname(path.resolve(file)), "..", "candidates");

// What each candidate's own verification concluded. Absent document means the
// candidate never reached verification (it stopped earlier, or was cancelled).
const candidates = {};
let names = [];
try {
  names = fs
    .readdirSync(candidatesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
} catch {
  fail(`no candidates to hold the judgement against at ${candidatesDir}`);
}
if (!names.length) fail(`no candidates found in ${candidatesDir}`);
for (const name of names) {
  let state = null;
  try {
    const v = JSON.parse(
      fs.readFileSync(path.join(candidatesDir, name, "out", "verification.json"), "utf8")
    );
    state = v.terminal_state || "unknown";
  } catch {
    state = null;
  }
  candidates[name] = state;
}

const verdict = j.terminal_state;
const field = (key, value) => console.error(`run-agent:   ${key}: ${value ?? "—"}`);
console.error("run-agent: judgement summary");
field("verdict", verdict);
field(
  "candidates",
  names.map((n) => `${n}=${candidates[n] || "not verified"}`).join(", ")
);
if (verdict === "selected") field("selected", j.selected);
if (verdict === "combine") field("base / fallback", `${j.base} / ${j.fallback}`);

if (!VERDICTS.has(verdict)) {
  fail(
    `the judgement has no recognised verdict (got ${JSON.stringify(
      verdict
    )}) — expected one of ${[...VERDICTS].join(", ")}`
  );
}

if (typeof j.rationale !== "string" || !j.rationale.trim()) {
  fail("the judgement gives no rationale — a verdict nobody can read cannot be reviewed");
}

// Every candidate assessed on its own, against every criterion, before any
// comparison: the cheap defence against position and length bias, and what
// lets a reviewer check the verdict against its reasons.
const assessments = j.assessments || {};
for (const name of names) {
  const a = assessments[name];
  if (!a || typeof a !== "object") fail(`the judgement does not assess candidate ${name}`);
  const missing = CRITERIA.filter((c) => typeof a[c] !== "string" || !a[c].trim());
  if (missing.length) {
    fail(`the assessment of candidate ${name} leaves out: ${missing.join(", ")}`);
  }
}
const unknown = Object.keys(assessments).filter((n) => !(n in candidates));
if (unknown.length) {
  fail(`the judgement assesses candidates that were not handed off: ${unknown.join(", ")}`);
}

const known = (name, role) => {
  if (!name || !(name in candidates)) {
    fail(`the judgement names ${JSON.stringify(name)} as ${role}, which is not a candidate`);
  }
};
const verified = (name, role) => {
  if (candidates[name] !== "verified") {
    fail(
      `the judgement names candidate ${name} as ${role}, but its verification reached ${
        candidates[name] || "nothing"
      } — only a verified candidate can be delivered`
    );
  }
};

if (verdict === "selected") {
  known(j.selected, "selected");
  verified(j.selected, "selected");
}

if (verdict === "combine") {
  known(j.base, "base");
  known(j.fallback, "fallback");
  // The base's demonstration and the run's baseline are what the combination
  // is verified against, so the base must have got as far as verification.
  if (!candidates[j.base]) {
    fail(`the judgement takes candidate ${j.base} as the base, but it never reached verification`);
  }
  verified(j.fallback, "fallback");
  if (typeof j.take !== "string" || !j.take.trim()) {
    fail("a combination must say what to take from the other candidate");
  }
}

console.error(`run-agent: judgement stands (${verdict})`);
