"use strict";
// Tests for the deterministic half of remediate-renovate. No cluster, no
// inference: `node --test` from the repository root, or
// scripts/test-renovate.sh.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { compare } = require("./maven-version");
const { isAffected, primaryId } = require("./osv-match");
const deps = require("./dependency-list");
const resolver = require("./resolve-advisories");
const { render, splice, START, END } = require("./pr-section");
const { check } = require("./pr-check");

const DATASET = path.resolve(__dirname, "../../../../../../../lightwell/datasets/osv");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "renovate-test-"));

test("maven ordering: Lightwell rebuilds sit between the release and the next patch", () => {
  assert.equal(compare("3.6.9", "3.6.9.rhlw-00003"), -1);
  assert.equal(compare("3.6.9.rhlw-00003", "3.6.9.rhlw-00004"), -1);
  assert.equal(compare("3.6.9.rhlw-00004", "3.6.10"), -1);
  assert.equal(compare("3.6.9.rhlw-00004", "3.6.9.rhlw-00004"), 0);
});

test("maven ordering: qualifiers and trailing zeros", () => {
  assert.equal(compare("1.0", "1.0.0"), 0);
  assert.equal(compare("1.0.0.RELEASE", "1.0.0"), 0);
  assert.equal(compare("1.0-alpha-1", "1.0"), -1);
  assert.equal(compare("1.0-SNAPSHOT", "1.0"), -1);
  assert.equal(compare("1.0-rc1", "1.0-SNAPSHOT"), -1);
  assert.equal(compare("1.0", "1.0-sp"), -1);
  assert.equal(compare("1.10", "1.9"), 1);
});

test("osv: ranges with introduced, fixed and last_affected", () => {
  const record = {
    id: "GHSA-test",
    aliases: ["CVE-2026-1"],
    affected: [
      {
        package: { ecosystem: "Maven", name: "g:a" },
        ranges: [
          {
            type: "ECOSYSTEM",
            events: [{ introduced: "0" }, { fixed: "3.6.9.rhlw-00003" }, { introduced: "3.6.10" }, { fixed: "4.1.7" }],
          },
        ],
      },
      {
        package: { ecosystem: "Maven", name: "g:b" },
        ranges: [{ type: "ECOSYSTEM", events: [{ introduced: "2.0" }, { last_affected: "2.5" }] }],
      },
    ],
  };
  assert.equal(isAffected(record, "g:a", "3.6.9"), true);
  assert.equal(isAffected(record, "g:a", "3.6.9.rhlw-00003"), false);
  assert.equal(isAffected(record, "g:a", "3.6.9.rhlw-00004"), false);
  assert.equal(isAffected(record, "g:a", "4.0.0"), true);
  assert.equal(isAffected(record, "g:a", "4.1.7"), false);
  assert.equal(isAffected(record, "g:b", "2.5"), true);
  assert.equal(isAffected(record, "g:b", "2.5.1"), false);
  assert.equal(isAffected(record, "g:c", "1.0"), false);
  assert.equal(primaryId(record), "CVE-2026-1");
  assert.equal(primaryId({ id: "GHSA-x", aliases: [] }), "GHSA-x");
});

test("dependency:list parsing, classifiers and module annotations", () => {
  const m = deps.parse(
    [
      "The following files have been resolved:",
      "   org.apache.cxf:cxf-core:jar:3.6.9:compile",
      "   org.foo:bar:jar:tests:1.0:test",
      "   org.foo:baz:jar:2.0:compile -- module baz (auto)",
      "   none",
    ].join("\n")
  );
  assert.equal(m.get("org.apache.cxf:cxf-core"), "3.6.9");
  assert.equal(m.get("org.foo:bar"), "1.0");
  assert.equal(m.get("org.foo:baz"), "2.0");
  assert.equal(m.size, 3);
  assert.deepEqual(deps.bumps(new Map([["a:b", "1"], ["c:d", "2"]]), new Map([["a:b", "1.1"], ["c:d", "2"]])), [
    { package: "a:b", from: "1", to: "1.1" },
  ]);
});

function resolve(baseLines, headLines, recordsDir = DATASET) {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "base.txt"), baseLines.join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "head.txt"), headLines.join("\n") + "\n");
  const out = path.join(dir, "out");
  const write = process.stdout.write;
  const err = console.error;
  process.stdout.write = () => true;
  console.error = () => {};
  let status;
  try {
    status = resolver.main([path.join(dir, "base.txt"), path.join(dir, "head.txt"), recordsDir, out]);
  } finally {
    process.stdout.write = write;
    console.error = err;
  }
  return { status, out, advisories: JSON.parse(fs.readFileSync(path.join(out, "advisories.json"), "utf8")) };
}

test("resolve: the CXF rebuild fixes every CXF advisory in the dataset", () => {
  const cxf = "org.apache.cxf:cxf-rt-rs-security-oauth2";
  const { status, out, advisories } = resolve([`   ${cxf}:jar:3.6.9:compile`], [`   ${cxf}:jar:3.6.9.rhlw-00004:compile`]);
  assert.equal(status, 0);
  const ids = advisories.map((a) => a.id).sort();
  assert.deepEqual(ids, [
    "GHSA-4qr2-3mpc-grqm",
    "GHSA-542g-m3fx-q86f",
    "GHSA-5c8v-93q6-cjxj",
    "GHSA-7hjx-472h-3f7q",
    "GHSA-7mxw-qv85-693m",
    "GHSA-83r6-96m8-r52p",
    "GHSA-9mrv-8pvf-hf4m",
    "GHSA-f8p7-h97q-7vx7",
    "GHSA-g5v7-jchf-7jrr",
    "GHSA-pwwh-3685-58r7",
    "GHSA-xf62-wr5p-5p95",
  ]);
  assert.ok(advisories.every((a) => a.package === cxf && a.from === "3.6.9" && a.to === "3.6.9.rhlw-00004"));
  assert.ok(advisories.every((a) => /^CVE-/.test(a.vulnerability)));
  for (const a of advisories) assert.ok(fs.existsSync(path.join(out, a.record)));
  // Most severe first: the CRITICAL CVE-2026-68079 before any MODERATE one.
  const ranks = { CRITICAL: 0, HIGH: 1, MODERATE: 2, MEDIUM: 2, LOW: 3 };
  const order = advisories.map((a) => ranks[a.severity] ?? 9);
  assert.deepEqual(order, [...order].sort((x, y) => x - y));
  assert.equal(advisories.find((a) => a.vulnerability === "CVE-2026-68079").severity, "CRITICAL");
  assert.ok(advisories.findIndex((a) => a.vulnerability === "CVE-2026-68079") < advisories.findIndex((a) => a.vulnerability === "CVE-2026-50623"));
});

test("resolve: rebuild to rebuild fixes nothing the earlier rebuild had not", () => {
  const cxf = "org.apache.cxf:cxf-rt-rs-security-oauth2";
  const { advisories } = resolve(
    [`   ${cxf}:jar:3.6.9.rhlw-00003:compile`],
    [`   ${cxf}:jar:3.6.9.rhlw-00004:compile`]
  );
  assert.deepEqual(advisories, []);
});

test("resolve: a parent bump fixes what it manages (transitive)", () => {
  const { advisories } = resolve(
    ["   org.springframework.security:spring-security-core:jar:5.7.11:compile"],
    ["   org.springframework.security:spring-security-core:jar:5.7.11.rhlw-00006:compile"]
  );
  assert.ok(advisories.length > 0);
  assert.ok(advisories.some((a) => a.vulnerability === "CVE-2026-22746"));
});

test("resolve: an unknown package fixes nothing", () => {
  const { advisories } = resolve(["   org.x:y:jar:1.0:compile"], ["   org.x:y:jar:2.0:compile"]);
  assert.deepEqual(advisories, []);
});

test("pr section: names the remediated CVE, the patch and the rest; replaced on a second run", () => {
  const docs = {
    advisories: [
      { vulnerability: "CVE-1", advisory: "RHLW-1", package: "g:a", from: "1", to: "1.rhlw-2", severity: "CRITICAL" },
      { vulnerability: "CVE-2", advisory: "RHLW-1", package: "g:a", from: "1", to: "1.rhlw-2", severity: "HIGH", summary: "other" },
    ],
    exploit: { terminal_state: "demonstrated", test: "T#exploit", file: "src/test/T.java", asserts: "A code is redeemed once" },
    patch: {
      terminal_state: "patched",
      artifacts_moved: [{ coordinates: "g:a", from: "1", to: "1.rhlw-2" }],
      source_changes: [{ file: "src/main/P.java", what: "no longer returns a removed grant", why: "kept the defect alive" }],
    },
    verification: { terminal_state: "verified", baseline_tests: 3, regressions: [], exploit_test: { passed_after: true } },
  };
  const section = render(docs, "CVE-1", "run-1");
  assert.match(section, /Remediated \*\*CVE-1\*\*/);
  assert.match(section, /T#exploit/);
  assert.match(section, /update alone was not enough/);
  assert.match(section, /src\/main\/P.java/);
  assert.match(section, /verified; the exploit test passes; 3 baseline test\(s\), 0 regression\(s\)/);
  assert.match(section, /- CVE-2 \(HIGH\): other/);
  assert.doesNotMatch(section, /- CVE-1 /);

  const once = splice("Renovate text", section);
  assert.ok(once.startsWith("Renovate text\n\n---\n\n" + START));
  const twice = splice(once, render({ ...docs, patch: { ...docs.patch, source_changes: [] } }, "CVE-1", "run-2"));
  assert.equal(twice.split(START).length, 2);
  assert.match(twice, /update alone is the fix/);
  assert.match(twice, /run-2/);
  assert.ok(twice.includes(END));
});

test("pr section: the judged mode names the verdict and the delivered candidate's model", () => {
  const base = { advisories: [{ vulnerability: "CVE-1", package: "g:a", from: "1", to: "2" }] };
  const selected = render({ ...base, judgement: { terminal_state: "selected", selected: "b", rationale: "b closes the replay" },
    candidates: { a: { model: "glm" }, b: { model: "inkling" } } }, "CVE-1", "r");
  assert.match(selected, /\*\*Judge\*\*: selected; delivered candidate `b` \(`inkling`\)\. b closes the replay/);
  const combined = render({ ...base, judgement: { terminal_state: "combine" }, settlement: { delivered: "c" },
    candidates: { c: { model: "opus" } } }, "CVE-1", "r");
  assert.match(combined, /combine; delivered candidate `c` \(`opus`\)/);
  assert.doesNotMatch(render(base, "CVE-1", "r"), /Judge/);
});

test("pr check: accepts a Renovate PR and names the reason otherwise", () => {
  const pr = {
    state: "open",
    user: { login: "github-actions[bot]" },
    head: { ref: "renovate/cxf-4.x", sha: "abc", repo: { full_name: "o/r" } },
    base: { ref: "main", repo: { full_name: "o/r" } },
    labels: [],
  };
  const env = {};
  assert.equal(check(pr, ["pom.xml"], "abc", env), "ok");
  assert.equal(check(pr, ["pom.xml", "sbom.json"], "abc", env), "ok");
  assert.match(check({ ...pr, state: "closed" }, ["pom.xml"], "abc", env), /closed/);
  assert.match(check(pr, ["pom.xml"], "def", env), /head moved/);
  assert.match(check(pr, ["pom.xml", "src/App.java"], "abc", env), /more than the update/);
  assert.match(check({ ...pr, user: { login: "someone" } }, ["pom.xml"], "abc", env), /opened by someone/);
  assert.match(check({ ...pr, labels: [{ name: "lightwell/remediated" }] }, ["pom.xml"], "abc", env), /already labelled/);
  assert.match(
    check({ ...pr, head: { ...pr.head, repo: { full_name: "fork/r" } } }, ["pom.xml"], "abc", env),
    /another repository/
  );
  assert.match(check({ ...pr, head: { ...pr.head, ref: "feature/x" } }, ["pom.xml"], "abc", env), /does not start/);
});

// ── github-token.js ─────────────────────────────────────────────────────
const crypto = require("crypto");
const githubToken = require("./github-token.js");

function withFetch(handler, fn) {
  const original = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, init });
    const { status, body } = handler(url, init);
    return { status, json: async () => body };
  };
  return fn(calls).finally(() => { global.fetch = original; });
}

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs1", format: "pem" });

test("the App JWT is RS256, issued by the App, valid under ten minutes", () => {
  const jwt = githubToken.appJwt(12345, pem, 1000000);
  const [h, p, s] = jwt.split(".");
  const ok = crypto.createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, Buffer.from(s, "base64url"));
  assert.equal(ok, true);
  const payload = JSON.parse(Buffer.from(p, "base64url"));
  assert.equal(payload.iss, "12345");
  assert.ok(payload.exp - payload.iat <= 600);
});

test("the token is restricted to the pull request's repository", () =>
  withFetch((url) => url.endsWith("/installation")
    ? { status: 200, body: { id: 77 } }
    : { status: 201, body: { token: "t", expires_at: "x", permissions: { contents: "write", pull_requests: "write", metadata: "read" } } },
  async (calls) => {
    const token = await githubToken.mint("org/app", 1, pem);
    assert.equal(token.token, "t");
    assert.match(calls[0].url, /\/repos\/org\/app\/installation$/);
    assert.match(calls[1].url, /\/app\/installations\/77\/access_tokens$/);
    assert.deepEqual(JSON.parse(calls[1].init.body).repositories, ["app"]);
  }));

test("a repository the App is not installed on is named", () =>
  withFetch(() => ({ status: 404, body: { message: "Not Found" } }), async () => {
    await assert.rejects(githubToken.mint("org/other", 1, pem), /not installed on org\/other/);
  }));

test("a token without write on the pull requests is refused", () =>
  withFetch((url) => url.endsWith("/installation")
    ? { status: 200, body: { id: 1 } }
    : { status: 201, body: { token: "t", permissions: { contents: "write", pull_requests: "read" } } },
  async () => {
    await assert.rejects(githubToken.mint("org/app", 1, pem), /pull_requests: write/);
  }));

// ── Lightwell-shaped records ────────────────────────────────────────────
// Synthetic, in the shape Lightwell serves: one record per rebuild, ecosystem
// "Red Hat Lightwell:Maven", no aliases, the CVEs only in the references.
function lightwellRecords() {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "RHLW-TEST-1.json"), JSON.stringify({
    id: "RHLW-TEST-1",
    summary: "Lightwell Security Advisory: example 4.2.2.rhlw-00006",
    references: [
      { type: "WEB", url: "https://repo.example/maven2" },
      { type: "ADVISORY", url: "https://cve.example/cves/2026/1xxx/CVE-2026-1003.json" },
      { type: "ADVISORY", url: "https://cve.example/cves/2026/1xxx/CVE-2026-1001.json" },
      { type: "ADVISORY", url: "https://nvd.example/vuln/detail/CVE-2026-1001" },
    ],
    affected: [{
      package: { ecosystem: "Red Hat Lightwell:Maven", name: "org.example:lib" },
      ranges: [{ type: "ECOSYSTEM", events: [{ introduced: "4.2.2" }, { fixed: "4.2.2.rhlw-00006" }] }],
      versions: ["4.2.2"],
    }],
  }));
  return dir;
}

test("resolve: a Lightwell record gives one advisory per CVE it bundles", () => {
  const { status, out, advisories } = resolve(
    ["   org.example:lib:jar:4.2.2:compile"], ["   org.example:lib:jar:4.2.2.rhlw-00008:compile"], lightwellRecords());
  assert.equal(status, 0);
  assert.deepEqual(advisories.map((a) => a.vulnerability), ["CVE-2026-1001", "CVE-2026-1003"]);
  assert.deepEqual(advisories.map((a) => a.id), ["CVE-2026-1001", "CVE-2026-1003"]);
  assert.ok(advisories.every((a) => a.advisory === "RHLW-TEST-1" && a.record === "records/RHLW-TEST-1.json"));
  assert.ok(advisories.every((a) => a.file === "RHLW-TEST-1.json"));
  assert.ok(fs.existsSync(path.join(out, "records", "RHLW-TEST-1.json")));
});

test("resolve: RENOVATE_VULNERABILITIES keeps only the CVEs named", () => {
  process.env.RENOVATE_VULNERABILITIES = "CVE-2026-1003";
  try {
    const { advisories } = resolve(
      ["   org.example:lib:jar:4.2.2:compile"], ["   org.example:lib:jar:4.2.2.rhlw-00008:compile"], lightwellRecords());
    assert.deepEqual(advisories.map((a) => a.vulnerability), ["CVE-2026-1003"]);
  } finally {
    delete process.env.RENOVATE_VULNERABILITIES;
  }
});

test("resolve: a later rebuild of an already fixed version fixes nothing", () => {
  const { advisories } = resolve(
    ["   org.example:lib:jar:4.2.2.rhlw-00007:compile"], ["   org.example:lib:jar:4.2.2.rhlw-00008:compile"], lightwellRecords());
  assert.equal(advisories.length, 0);
});
