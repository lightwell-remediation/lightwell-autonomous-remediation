"use strict";
// maven-version.js — order Maven versions the way Maven does.
//
// A port of the algorithm in Maven's ComparableVersion
// (https://maven.apache.org/ref/current/maven-artifact/apidocs/org/apache/maven/artifact/versioning/ComparableVersion.html):
// a version is a list of items split on '.', '-' and digit/letter
// transitions; '-' and a transition open a sub-list; numbers compare as
// numbers; known qualifiers order alpha < beta < milestone < rc < snapshot <
// release < sp; an unknown qualifier sorts after all of them, lexically.
//
// What matters here is the Lightwell rebuild qualifier:
//   3.6.9 < 3.6.9.rhlw-00003 < 3.6.9.rhlw-00004 < 3.6.10
// so a rebuild is later than the release it rebuilds and earlier than the
// next upstream patch — which is how the Lightwell OSV ranges are written.

const QUALIFIERS = ["alpha", "beta", "milestone", "rc", "snapshot", "", "sp"];
const ALIASES = { ga: "", final: "", release: "", cr: "rc" };
const RELEASE_INDEX = String(QUALIFIERS.indexOf(""));

const INT = 0;
const STRING = 1;
const LIST = 2;

function comparableQualifier(q) {
  const i = QUALIFIERS.indexOf(q);
  return i === -1 ? `${QUALIFIERS.length}-${q}` : String(i);
}

function intItem(text) {
  return { kind: INT, value: BigInt(text.replace(/^0+(?=\d)/, "") || "0") };
}

function stringItem(text, followedByDigit) {
  let value = text;
  if (followedByDigit && value.length === 1) {
    value = { a: "alpha", b: "beta", m: "milestone" }[value] || value;
  }
  value = Object.prototype.hasOwnProperty.call(ALIASES, value) ? ALIASES[value] : value;
  return { kind: STRING, value };
}

function listItem() {
  return { kind: LIST, items: [] };
}

function isNull(item) {
  if (item.kind === INT) return item.value === 0n;
  if (item.kind === STRING) return comparableQualifier(item.value) === RELEASE_INDEX;
  return item.items.length === 0;
}

function normalize(list) {
  for (let i = list.items.length - 1; i >= 0; i--) {
    const last = list.items[i];
    if (isNull(last)) {
      list.items.splice(i, 1);
    } else if (last.kind !== LIST) {
      break;
    }
  }
}

function parseItem(isDigit, text) {
  return isDigit ? intItem(text) : stringItem(text, false);
}

function parse(version) {
  const v = String(version).toLowerCase();
  const root = listItem();
  let list = root;
  const stack = [list];
  let isDigit = false;
  let start = 0;

  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (c === ".") {
      list.items.push(i === start ? intItem("0") : parseItem(isDigit, v.slice(start, i)));
      start = i + 1;
    } else if (c === "-") {
      list.items.push(i === start ? intItem("0") : parseItem(isDigit, v.slice(start, i)));
      start = i + 1;
      const sub = listItem();
      list.items.push(sub);
      list = sub;
      stack.push(list);
    } else if (c >= "0" && c <= "9") {
      if (!isDigit && i > start) {
        list.items.push(stringItem(v.slice(start, i), true));
        start = i;
        const sub = listItem();
        list.items.push(sub);
        list = sub;
        stack.push(list);
      }
      isDigit = true;
    } else {
      if (isDigit && i > start) {
        list.items.push(parseItem(true, v.slice(start, i)));
        start = i;
        const sub = listItem();
        list.items.push(sub);
        list = sub;
        stack.push(list);
      }
      isDigit = false;
    }
  }
  if (v.length > start) list.items.push(parseItem(isDigit, v.slice(start)));
  while (stack.length) normalize(stack.pop());
  return root;
}

// compareItem(a, b): b may be null, standing for "nothing at this position".
function compareItem(a, b) {
  if (a.kind === INT) {
    if (b === null) return a.value === 0n ? 0 : 1;
    if (b.kind === INT) return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
    return 1; // a number is later than a qualifier or a sub-list
  }
  if (a.kind === STRING) {
    if (b === null) return cmp(comparableQualifier(a.value), RELEASE_INDEX);
    if (b.kind === INT) return -1;
    if (b.kind === STRING) return cmp(comparableQualifier(a.value), comparableQualifier(b.value));
    return -1;
  }
  // LIST
  if (b === null) return a.items.length === 0 ? 0 : compareItem(a.items[0], null);
  if (b.kind === INT) return -1;
  if (b.kind === STRING) return 1;
  const n = Math.max(a.items.length, b.items.length);
  for (let i = 0; i < n; i++) {
    const l = i < a.items.length ? a.items[i] : null;
    const r = i < b.items.length ? b.items[i] : null;
    const result = l === null ? (r === null ? 0 : -compareItem(r, l)) : compareItem(l, r);
    if (result !== 0) return result;
  }
  return 0;
}

function cmp(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** compare(a, b) → -1, 0 or 1, by Maven's ordering. */
function compare(a, b) {
  return compareItem(parse(a), parse(b));
}

module.exports = { compare };
