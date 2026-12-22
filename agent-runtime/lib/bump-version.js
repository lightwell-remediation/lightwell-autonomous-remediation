#!/usr/bin/env node
// bump-version.js — mark the application version a remediation pull request
// carries, by setting a fourth component of the project version in pom.xml
// to the short hash of the remediation commit.
//
// Done by the runtime, not the model: editing a version is a command, and the
// rule has to be the same on every run (docs/adr/0005-determinism-boundary.md).
//
// The three numbers of semantic versioning belong to the application's own
// maintainers; the agent never touches them. It only owns a fourth, and a
// commit hash there cannot collide: two remediations of the same release get
// two different versions, where a counter would give both the same.
//   1.0.1            + 9c1d7e2 -> 1.0.1.9c1d7e2
//   1.0.1.4          + 9c1d7e2 -> 1.0.1.9c1d7e2   (a fourth component is replaced)
//   1.0.1.ab12cd3    + 9c1d7e2 -> 1.0.1.9c1d7e2   (an earlier remediation's hash too)
//   1.0.1-SNAPSHOT   + 9c1d7e2 -> 1.0.1.9c1d7e2-SNAPSHOT   (a qualifier is kept)
//
// Only the project's own <version> (a direct child of <project>) is edited,
// never the parent's, a dependency's or a plugin's. A version that is a
// property reference (${revision}) is left alone: the number lives elsewhere.
//
// Usage: bump-version.js <pom.xml> <short-hash>
// Prints "<old> <new>" on a change. Prints nothing and exits 0 when there is
// nothing to set (no project version, a property reference, or the version
// already carries that hash). Exits 1 on an unreadable file, a hash that is
// not lowercase hex, or a version that is not MAJOR.MINOR.PATCH.

"use strict";

const fs = require("fs");

const [file, hash] = process.argv.slice(2);
if (!file || !hash) {
  console.error("usage: bump-version.js <pom.xml> <short-hash>");
  process.exit(1);
}
if (!/^[0-9a-f]{4,40}$/.test(hash)) {
  console.error(`"${hash}" is not a short commit hash`);
  process.exit(1);
}

let xml;
try {
  xml = fs.readFileSync(file, "utf8");
} catch (e) {
  console.error(`cannot read ${file}: ${e.message}`);
  process.exit(1);
}

// Comments and CDATA can hold tags that are not elements. Blank them out,
// keeping the length, so offsets found in the masked text apply to the original.
const masked = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g,
  (m) => " ".repeat(m.length));

// Walk the tags tracking depth: the project's own version is the <version>
// opened at depth 1 (a child of the root element).
const tag = /<(\/?)([A-Za-z_][\w.:-]*)[^>]*?(\/?)>/g;
let depth = 0;
let found = null;
for (let m; (m = tag.exec(masked)); ) {
  const [, closing, name, selfClosing] = m;
  if (closing) { depth--; continue; }
  if (selfClosing) continue;
  depth++;
  if (name === "version" && depth === 2) {
    const start = m.index + m[0].length;
    const end = masked.indexOf("</version>", start);
    if (end !== -1) { found = { start, end }; break; }
  }
}

if (!found) process.exit(0);

const current = xml.slice(found.start, found.end).trim();
if (current.includes("${")) process.exit(0);

// The fourth component, if any, is a counter or an earlier hash: lowercase
// hex either way. Anything after it is a qualifier and is kept.
const parts = current.match(/^(\d+(?:\.\d+){2})(?:\.([0-9a-f]+))?([-.+].*)?$/);
if (!parts) {
  console.error(`version "${current}" is not MAJOR.MINOR.PATCH[.N][-qualifier]`);
  process.exit(1);
}

const [, base, , qualifier = ""] = parts;
const next = `${base}.${hash}${qualifier}`;
if (next === current) process.exit(0);

fs.writeFileSync(file, xml.slice(0, found.start) + next + xml.slice(found.end));
process.stdout.write(`${current} ${next}\n`);
