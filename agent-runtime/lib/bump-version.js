#!/usr/bin/env node
// bump-version.js — mark the application version a remediation pull request
// carries, by adding a fourth number to the project version in pom.xml.
//
// Done by the runtime, not the model: editing a version is a command, and the
// numbering has to be the same on every run (docs/adr/0005-determinism-boundary.md).
//
// The three numbers of semantic versioning belong to the application's own
// maintainers; the agent never touches them. It only owns a fourth:
//   1.0.1        -> 1.0.1.1   (none yet: start at 1)
//   1.0.1.1      -> 1.0.1.2   (already one: increment it)
//   1.0.1-SNAPSHOT -> 1.0.1.1-SNAPSHOT   (a qualifier is kept as it is)
//
// Only the project's own <version> (a direct child of <project>) is edited,
// never the parent's, a dependency's or a plugin's. A version that is a
// property reference (${revision}) is left alone: the number lives elsewhere.
//
// Usage: bump-version.js <pom.xml>
// Prints "<old> <new>" on a change. Prints nothing and exits 0 when there is
// nothing to bump (no project version, or a property reference). Exits 1 on
// an unreadable file or a version that is not numeric.

"use strict";

const fs = require("fs");

const file = process.argv[2];
if (!file) {
  console.error("usage: bump-version.js <pom.xml>");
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

const parts = current.match(/^(\d+(?:\.\d+){2})(?:\.(\d+))?([-.+].*)?$/);
if (!parts) {
  console.error(`version "${current}" is not MAJOR.MINOR.PATCH[.N][-qualifier]`);
  process.exit(1);
}

const [, base, fourth, qualifier = ""] = parts;
const next = `${base}.${fourth === undefined ? 1 : Number(fourth) + 1}${qualifier}`;

fs.writeFileSync(file, xml.slice(0, found.start) + next + xml.slice(found.end));
process.stdout.write(`${current} ${next}\n`);
