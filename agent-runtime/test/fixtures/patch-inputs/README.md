# Patch-stage inputs

Recorded inputs for `scripts/test-patch.sh` and the `remediate-patch` Pipeline,
which run patch and verify on their own
([orchestration.md — Measuring the patch stage](../../../../docs/orchestration.md#measuring-the-patch-stage)).
One directory per application and vulnerability:

| File | What it is |
|---|---|
| `analysis.json` | The analysis document, served and held to its gate |
| `exploit-intent.json` | What a demonstrate session writes: the test, its file and what it asserts |
| `exploit-test.java` | The test itself, placed at the path the intent names |
| `fixture.vars` | `RECORD` (the OSV file, relative to the repository) and `VULNERABILITY` |

These are inputs, not verdicts. The run places the test, runs the suite and
lets the runtime decide whether it demonstrates the defect on the checkout in
front of it, as after a real demonstration. A test that passes there stops the
run before anything is patched.

## `cxf-hello-world-cve-2026-68079`

For a copy of the Apache CXF Hello World template (Developer Hub template
`apache-cxf-hello-world`, or `lw-apache-cxf-demo-template`), CVE-2026-68079
fixed by `cxf-rt-rs-security-oauth2` `4.2.2.rhlw-00008`. Recorded on
2026-12-28 against `lightwell-remediation/seve3` on cluster ln5ds:

- `analysis.json` from the analysis session of candidate b of
  `seve3-cve-2026-68079-8r5qk` (`claude-opus-4-6`), read off its MLflow trace.
- The test from the pull request that run `seve3-cve-2026-68079-t6bfp`
  delivered (candidate a, `claude-sonnet-4-6`): it failed against the
  unmodified application, and passed after the verified change, which moved
  the version and guarded `AuditedCodeDataProvider#removeCodeGrant`.
- `exploit-intent.json` written to match that test.

It needs the Lightwell rebuild in Nexus, like path A of the replication guide.
