"use strict";
// osv-match.js — is a Maven package at a version affected by an OSV record?
//
// Implements the OSV schema's ECOSYSTEM range evaluation
// (https://ossf.github.io/osv-schema/#evaluation): events are sorted by
// version, "0" first, and walked in order; `introduced` turns the version
// affected, `fixed` turns it back, `last_affected` closes the range after the
// version it names. Explicit `versions` lists count too. Only Maven
// ecosystems are considered ("Maven", or a vendor's "<Vendor>:Maven"): that is
// the only one the Renovate pipeline builds.

const { compare } = require("./maven-version");

function eventVersion(e) {
  return e.introduced ?? e.fixed ?? e.last_affected ?? e.limit;
}

function sortEvents(events) {
  return [...events].sort((x, y) => {
    const a = eventVersion(x);
    const b = eventVersion(y);
    if (a === b) return 0;
    if (a === "0") return -1;
    if (b === "0") return 1;
    return compare(a, b);
  });
}

function inRange(range, version) {
  if (range.type !== "ECOSYSTEM") return false;
  let affected = false;
  for (const e of sortEvents(range.events || [])) {
    if (e.introduced !== undefined) {
      if (e.introduced === "0" || compare(version, e.introduced) >= 0) affected = true;
    } else if (e.fixed !== undefined) {
      if (compare(version, e.fixed) >= 0) affected = false;
    } else if (e.last_affected !== undefined) {
      if (compare(version, e.last_affected) > 0) affected = false;
    } else if (e.limit !== undefined) {
      if (compare(version, e.limit) >= 0) affected = false;
    }
  }
  return affected;
}

/** The affected[] entries of `record` that name the Maven package `name`. */
function entriesFor(record, name) {
  return (record.affected || []).filter(
    (a) => a.package && isMaven(a.package.ecosystem) && a.package.name === name
  );
}

// "Maven" (osv.dev, the demo dataset) or a vendor's Maven ecosystem such as
// "Red Hat Lightwell:Maven", which is what the Lightwell records carry.
function isMaven(ecosystem) {
  return ecosystem === "Maven" || /:Maven$/.test(String(ecosystem || ""));
}

/** Whether `record` declares Maven package `name` at `version` affected. */
function isAffected(record, name, version) {
  return entriesFor(record, name).some(
    (a) =>
      (a.versions || []).includes(version) ||
      (a.ranges || []).some((r) => inRange(r, version))
  );
}

/** The CVE a record is known by, or its own id when it has no CVE alias. */
function primaryId(record) {
  const cve = [record.id, ...(record.aliases || [])].find((x) => /^CVE-\d+-\d+$/.test(String(x)));
  return cve || record.id;
}

/**
 * Every CVE a record covers. The id and aliases first; a record with no CVE
 * there (Lightwell's: one record per rebuild, bundling every CVE it fixes, and
 * no aliases) names them in its references. Sorted; empty when there is none.
 */
function cvesOf(record) {
  const isCve = (x) => /^CVE-\d{4}-\d+$/.test(String(x));
  const direct = [record.id, ...(record.aliases || [])].filter(isCve);
  const found = direct.length
    ? direct
    : (record.references || [])
        .map((r) => (String(r.url || "").match(/CVE-\d{4}-\d+/) || [])[0])
        .filter(Boolean);
  return [...new Set(found)].sort();
}

module.exports = { isAffected, entriesFor, primaryId, cvesOf, isMaven };
