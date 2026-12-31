#!/usr/bin/env node
"use strict";
// pr-check.js — is this still a Renovate pull request worth remediating?
//
// Usage: pr-check.js <pr.json> <files.json> <expected-head-sha>
// Environment:
//   RENOVATE_BOT_LOGINS     comma-separated logins Renovate opens PRs as
//   RENOVATE_BRANCH_PREFIX  head branch prefix (default "renovate/")
//   RENOVATE_ALLOWED_FILES  comma-separated paths the PR may touch
//                           (default "pom.xml,sbom.json")
//   RENOVATE_DONE_LABEL     label of a remediated PR (default "lightwell/remediated")
//
// <pr.json> is `gh api repos/<repo>/pulls/<n>`, <files.json> the filenames of
// `gh api --paginate repos/<repo>/pulls/<n>/files` as one JSON array. The
// event that started the run is a claim made at one moment; this re-reads
// the pull request at the moment the run actually starts.
//
// Prints "ok" or the reason to stop. Exit 0 for ok, 1 for stop, 2 for bad
// input.
//
// Contract: specs/devsecops/renovate-trigger.spec.md — The Run Revalidates
// the Pull Request

const fs = require("fs");

const list = (v, d) =>
  String(v ?? d)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

function check(pr, files, expectedSha, env) {
  const bots = list(env.RENOVATE_BOT_LOGINS, "renovate[bot],github-actions[bot]");
  const prefix = env.RENOVATE_BRANCH_PREFIX || "renovate/";
  const allowed = list(env.RENOVATE_ALLOWED_FILES, "pom.xml,sbom.json");
  const done = env.RENOVATE_DONE_LABEL || "lightwell/remediated";

  if (pr.state !== "open") return `the pull request is ${pr.state}`;
  const login = pr.user && pr.user.login;
  if (!bots.includes(login)) return `the pull request was opened by ${login}, not by ${bots.join(" or ")}`;
  const head = pr.head || {};
  const base = pr.base || {};
  if (!String(head.ref || "").startsWith(prefix)) return `head branch ${head.ref} does not start with ${prefix}`;
  if (!head.repo || !base.repo || head.repo.full_name !== base.repo.full_name) {
    return "the head branch is in another repository";
  }
  if (expectedSha && head.sha !== expectedSha) {
    return `the head moved: the event named ${expectedSha}, the pull request is at ${head.sha}`;
  }
  if ((pr.labels || []).some((l) => l.name === done)) return `the pull request is already labelled ${done}`;
  const extra = files.filter((f) => !allowed.includes(f));
  if (files.length === 0) return "the pull request changes no file";
  if (extra.length) return `the pull request changes more than the update: ${extra.join(", ")}`;
  return "ok";
}

function main([prPath, filesPath, expectedSha]) {
  let pr;
  let files;
  try {
    pr = JSON.parse(fs.readFileSync(prPath, "utf8"));
    files = JSON.parse(fs.readFileSync(filesPath, "utf8"));
  } catch (e) {
    console.error(`pr-check: cannot read the pull request: ${e.message}`);
    return 2;
  }
  const verdict = check(pr, files, expectedSha, process.env);
  process.stdout.write(verdict);
  return verdict === "ok" ? 0 : 1;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { check };
