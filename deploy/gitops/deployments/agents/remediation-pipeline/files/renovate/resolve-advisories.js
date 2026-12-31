#!/usr/bin/env node
"use strict";
// resolve-advisories.js — which advisories does a Renovate bump fix?
//
// Usage: resolve-advisories.js <base-deps.txt> <head-deps.txt> <records-dir> <out-dir>
//
// Reads two `mvn dependency:list` outputs, one from the pull request's base
// and one from its head, and every OSV record in <records-dir>. An advisory is
// fixed by the bump when a package it names moved between the two
// resolutions, the old version is affected and the new one is not.
//
// The resolved tree is compared, not the manifest: a parent or BOM bump
// (spring-boot-starter-parent) fixes advisories filed against what it
// manages (spring-security-core), which the manifest never names.
//
// Writes, under <out-dir>:
//   bumps.json       [{package, from, to}] — every coordinate that moved
//   advisories.json  [{id, advisory, record, vulnerability, package, from, to,
//                    summary}] — one per CVE: a record that bundles several
//                    CVEs (Lightwell's) gives one entry each, id = the CVE;
//                    file = the record's key in the records ConfigMap
//   records/<id>.json  the selected OSV records
// Advisories are listed most severe first (database_specific.severity:
// CRITICAL, HIGH, MODERATE/MEDIUM, LOW, then unrated), then by CVE, so a run
// that demonstrates only some of them starts with the ones that matter most.
// Prints the number of advisories. Exit 0 on success, 2 on bad input.
//
// Contract: specs/devsecops/renovate-trigger.spec.md — The Run Finds the
// Advisories the Bump Fixes

const fs = require("fs");
const path = require("path");
const deps = require("./dependency-list");
const { isAffected, primaryId, cvesOf } = require("./osv-match");

const SEVERITY_RANK = { CRITICAL: 0, HIGH: 1, MODERATE: 2, MEDIUM: 2, LOW: 3 };
const severityOf = (record) =>
  String((record.database_specific && record.database_specific.severity) || "").toUpperCase() || null;
const rank = (s) => (s && SEVERITY_RANK[s] !== undefined ? SEVERITY_RANK[s] : 9);

function main(argv) {
  const [basePath, headPath, recordsDir, outDir] = argv;
  if (!outDir) {
    console.error("usage: resolve-advisories.js <base-deps> <head-deps> <records-dir> <out-dir>");
    return 2;
  }

  const before = deps.read(basePath);
  const after = deps.read(headPath);
  if (before.size === 0 || after.size === 0) {
    console.error("resolve-advisories: a dependency list is empty — the build did not resolve");
    return 2;
  }

  const records = [];
  for (const f of fs.readdirSync(recordsDir).sort()) {
    if (!f.endsWith(".json")) continue;
    try {
      const r = JSON.parse(fs.readFileSync(path.join(recordsDir, f), "utf8"));
      if (r && r.id && !r.withdrawn) records.push({ file: f, record: r });
    } catch {
      console.error(`resolve-advisories: skipping ${f} — not valid JSON`);
    }
  }

  // RENOVATE_VULNERABILITIES: a comma-separated list of CVEs to keep, to try
  // one advisory while iterating. Empty keeps every one.
  const only = new Set(
    String(process.env.RENOVATE_VULNERABILITIES || "").split(",").map((x) => x.trim()).filter(Boolean)
  );

  const moved = deps.bumps(before, after);
  const selected = new Map();
  for (const b of moved) {
    for (const { file, record } of records) {
      if (!(isAffected(record, b.package, b.from) && !isAffected(record, b.package, b.to))) continue;
      // One entry per CVE. A Lightwell record bundles every CVE its rebuild
      // fixes; each is analysed and demonstrated on its own, against the
      // same record (run-agent.sh --vulnerability holds the session to it).
      const cves = cvesOf(record);
      const vulnerabilities = cves.length ? cves : [primaryId(record)];
      for (const vulnerability of vulnerabilities) {
        if (only.size && !only.has(vulnerability)) continue;
        const id = vulnerabilities.length > 1 ? vulnerability : record.id;
        if (selected.has(vulnerability)) continue;
        selected.set(vulnerability, {
          id,
          advisory: record.id,
          vulnerability,
          package: b.package,
          from: b.from,
          to: b.to,
          severity: severityOf(record),
          summary: record.summary || null,
          record: `records/${record.id}.json`,
          file,
          _record: record,
        });
      }
    }
  }
  if (only.size) console.error(`resolve-advisories: kept only ${[...only].join(", ")} (RENOVATE_VULNERABILITIES)`);

  fs.mkdirSync(path.join(outDir, "records"), { recursive: true });
  const advisories = [];
  const ordered = [...selected.values()].sort(
    (x, y) => rank(x.severity) - rank(y.severity) || x.vulnerability.localeCompare(y.vulnerability)
  );
  for (const a of ordered) {
    const { _record, ...rest } = a;
    fs.writeFileSync(path.join(outDir, rest.record), JSON.stringify(_record, null, 2) + "\n");
    advisories.push(rest);
  }
  fs.writeFileSync(path.join(outDir, "bumps.json"), JSON.stringify(moved, null, 2) + "\n");
  fs.writeFileSync(path.join(outDir, "advisories.json"), JSON.stringify(advisories, null, 2) + "\n");

  console.error(`resolve-advisories: ${moved.length} coordinate(s) moved, ${advisories.length} advisory(ies) fixed`);
  // What moved, so a run that fixes nothing can be read without the workspace.
  for (const b of moved.slice(0, 40)) {
    console.error(`resolve-advisories:   moved ${b.package} ${b.from} -> ${b.to}`);
  }
  if (moved.length > 40) console.error(`resolve-advisories:   … and ${moved.length - 40} more (bumps.json)`);
  for (const a of advisories) {
    console.error(`resolve-advisories:   ${a.vulnerability} (${a.id}) ${a.package} ${a.from} -> ${a.to}`);
  }
  process.stdout.write(String(advisories.length));
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { main };
