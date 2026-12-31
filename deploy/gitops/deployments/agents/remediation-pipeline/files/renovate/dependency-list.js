"use strict";
// dependency-list.js — read the output of `mvn dependency:list -DoutputFile=…`
// into a map of groupId:artifactId → version.
//
// Lines look like
//   org.apache.cxf:cxf-core:jar:3.6.9:compile
//   org.foo:bar:jar:tests:1.0:test
//   org.foo:baz:jar:2.0:compile -- module baz (auto)
// i.e. group:artifact:type[:classifier]:version:scope, with an optional
// trailing annotation that newer plugin versions append.

const fs = require("fs");

function parseLine(line) {
  const text = line.trim().replace(/\s+--\s+.*$/, "").replace(/\s+\(optional\)$/, "");
  if (!/^[\w.-]+:[\w.-]+:/.test(text)) return null;
  const parts = text.split(":");
  if (parts.length === 5) {
    const [group, artifact, , version, scope] = parts;
    return { name: `${group}:${artifact}`, version, scope };
  }
  if (parts.length === 6) {
    const [group, artifact, , , version, scope] = parts;
    return { name: `${group}:${artifact}`, version, scope };
  }
  return null;
}

/** parse(text) → Map(name → version). A name seen twice keeps the first. */
function parse(text) {
  const deps = new Map();
  for (const line of String(text).split("\n")) {
    const d = parseLine(line);
    if (d && !deps.has(d.name)) deps.set(d.name, d.version);
  }
  return deps;
}

function read(path) {
  return parse(fs.readFileSync(path, "utf8"));
}

/** What moved between two resolutions: [{package, from, to}], sorted. */
function bumps(before, after) {
  const out = [];
  for (const [name, from] of before) {
    const to = after.get(name);
    if (to !== undefined && to !== from) out.push({ package: name, from, to });
  }
  return out.sort((a, b) => a.package.localeCompare(b.package));
}

module.exports = { parse, read, bumps };
