# Remediating the Spring Boot application

> Status: validated twice on 2026-12-30 on cluster qtt4f (RHDP OCP 4.22). The same
> judged remediation as [the Apache CXF application](dual-agent-run.md), on the
> other Developer Hub template, `spring-boot-lw-poc`.

The Developer Hub catalog (`lightwell-remediation/rhdh-catalog`) offers two
templates. Both ask the same questions, so `scripts/dh-create-app.sh` creates
either one; only `--template` changes.

| | Apache CXF | Spring Boot |
|---|---|---|
| Template (`metadata.name`) | `apache-cxf-hello-world` (the default) | `spring-boot-lw-poc` |
| Vulnerable dependency | `org.apache.cxf:cxf-rt-rs-security-oauth2:4.2.2` | `org.springframework.security:spring-security-core:5.7.11` |
| CVE for the demo | CVE-2026-68079 | **CVE-2024-22257** |
| Lightwell rebuild | `4.2.2.rhlw-00008` | `5.7.11.rhlw-00006` |
| Record the run reads | `GHSA-7mxw-qv85-693m` (dataset) | `GHSA-f3jh-qvm4-mg39` (dataset) |
| Source change besides the bump | yes, `AuditedCodeDataProvider` | no, only `pom.xml` |
| Exploit test in the pull request | yes, fails before and passes after | **no**, `not-demonstrable` |

## Create the application

```bash
scripts/dh-create-app.sh lw-spring-boot-<guid>-dh --template spring-boot-lw-poc --check
scripts/dh-create-app.sh lw-spring-boot-<guid>-dh --template spring-boot-lw-poc
```

The last line is the repository URL (public, under `lightwell-remediation`). Its
two GitHub Actions upload the inventory to TPA, as for the CXF application.

## Run the judged remediation

```bash
scripts/run-remediation.sh GHSA-f3jh-qvm4-mg39 --vulnerability CVE-2024-22257 \
  --judged --repo lightwell-remediation/<name> \
  --model-a muse-spark-open-messages --model-b inkling-2-small-messages \
  --judge-model glm-5-3-messages --combine-model glm-5-3-messages
```

Result on qtt4f: both candidates verified (by provenance, see below), the judge (GLM 5.3) selected one, and
the pull request changes the `spring-security-core` version in `pom.xml` to
`5.7.11.rhlw-00006` and nothing else, plus the `chore(release)` commit. A run
takes about 9 minutes.

Two runs on qtt4f, 2026-12-30: the first with the Lightwell record
`RHLW-2026-630128d9882e951f` downloaded to a local file outside git, the second
with the dataset id shown above, once its fixed version was corrected (see
below). Both delivered the same one-line change, `5.7.11` to
`5.7.11.rhlw-00006`; the second took about 8 minutes, both candidates verified
and GLM selected Inkling. So the command above works as written. The
repository still held the first run's `remediate/*` branch, which the agents
could have read; the result did not change.

## What the run proves, and what it does not

This is a remediation **by provenance**, not by behaviour. On qtt4f both
candidates recorded the exploit as `not-demonstrable`, so the pull request has
no exploit test. The evidence is the resolved version `5.7.11.rhlw-00006` plus
the 9 baseline tests passing unchanged, and the body says so under **What this
does not establish**. The Apache CXF pull request has a before/after exploit
test. Do not present the two as equivalent.

Why the analysis lets it through: `analyze` ends in `remediable` when the
component is present, affected and a remediating version exists
([analyze.md](../agent-runtime/prompts/analyze.md), *Terminal state*).
Reachability is a separate field, and a `not-reachable` or `undetermined`
verdict does not stop the run: the prompt says the component "should still be
upgraded". Here `spring-security-core 5.7.11` is a direct dependency inside the
affected range, so it qualifies although the application has no Spring Security
code and the Lightwell record names no symbol for the CVE.

Choosing the CVE: one Lightwell record, `RHLW-2026-630128d9882e951f`, says that
`spring-security-core 5.7.11.rhlw-00006` fixes CVE-2024-22257, CVE-2024-38827
and CVE-2026-22746. On this application:

| CVE | Outcome |
|---|---|
| CVE-2026-22746 | The agent concluded `not-demonstrable` already at `demonstrate` (a timing side channel in `DaoAuthenticationProvider`), and the first run on it ended with no verified candidate and no pull request |
| CVE-2024-22257 | `demonstrate` also ended `not-demonstrable`, but the patch verified on the baseline tests and the run delivered |

CVE-2024-22257 is the one used because its run delivered. It is not a CVE the
agent could exercise. A test written by hand against `AuthenticatedVoter#vote`
with a null `Authentication` might work, but nobody has tried it.

## What the run needs

- **The record is a file, not a URL.** The pipeline holds no Lightwell
  credential since 2026-12-22 ([nexus.md](nexus.md)), so
  `run-remediation.sh RHLW-2026-…` fails in `analyze` with a 401 when it fetches
  the record. Pass the dataset id above, which is mounted as a ConfigMap.
- **The dataset must name a version Lightwell publishes.** Before 2026-12-30
  `GHSA-f3jh-qvm4-mg39` and `GHSA-q3v6-hm2v-pw99` said `5.7.12.rhlw-00006` and
  `5.7.14.rhlw-00006`; neither exists in the remediated repository, so both
  candidates ended in `cannot-patch`. Both now say `5.7.11.rhlw-00006`, as the
  Lightwell record does. Check any new record the same way: `maven-metadata.xml`
  of the artifact in the remediated repository lists what is published.
- **Nexus must reach Lightwell.** The remediated version has to resolve through
  `maven-public`; a `404` there with a `401 Unauthorized` in the Nexus log means
  the Lightwell credentials are wrong. Fix `secrets/secrets.env`, run
  `make -C deploy secrets` and delete Job `nexus-lightwell` in `nexus` so it
  declares the proxies again.

```bash
curl -sk -o /dev/null -w '%{http_code}\n' \
  https://nexus-nexus.<domain>/repository/maven-public/org/springframework/security/spring-security-core/5.7.11.rhlw-00006/spring-security-core-5.7.11.rhlw-00006.pom   # 200
```

## After the demo

Never merge the pull request. Close it and delete its `remediate/*` branch, or
the next run on that repository gets the answer.
