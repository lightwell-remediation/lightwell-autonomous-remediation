# Renovate trigger: remediate the Renovate pull request itself

When Renovate opens a dependency update pull request in an application
repository, the `remediate-renovate` pipeline runs and updates **that same pull
request**. It adds:

- one commit with an exploit test for the advisory it remediates, which fails
  on the base branch and passes with the change. When the update alone leaves
  the defect reachable, the commit also holds the application change;
- a version commit;
- a section in the body: the advisory, the test, the patch, the verification,
  and the other advisories the update fixes;
- the label `lightwell/remediated`.

The remediation itself is `remediate`'s, with the same Tasks unchanged. Only the
start and the delivery belong to this pipeline. `remediate` and
`remediate-judged`, the runs started by hand, are not affected.

- Behaviour: [`renovate-trigger.spec.md`](../specs/devsecops/renovate-trigger.spec.md)
- Decision: [ADR-0021](adr/0021-renovate-pull-request-trigger.md)
- Chart: `deploy/gitops/deployments/agents/remediation-pipeline`, behind
  `renovateTrigger.enabled` (templates `trigger-*.yaml`,
  `task-renovate-*.yaml`, `pipeline-renovate.yaml`; scripts in
  `files/renovate/`)

## How a run goes

```
GitHub pull_request (opened | reopened | labeled lightwell/remediate)
  → Route → EventListener renovate-pr
      github interceptor: HMAC signature, event type
      cel interceptor:    renovate/ branch, Renovate login, not a fork
  → PipelineRun <repo>-pr<N>-<suffix> of remediate-renovate (or remediate-renovate-judged)
      intake       re-read the PR: open, same head, not remediated, only pom.xml/sbom.json
      claim        one run per application, waiting its turn (oldest first)
      resolve      mvn dependency:list on base and head → moved coordinates
                   → OSV records: old version affected, new one not
                   → one CVE for this run (most severe, or renovateTrigger.vulnerabilities)
      ── remediate's own Tasks, unchanged, on the PR's base ──
      analyze           held to that CVE
      baseline          the suite on the base
      demonstrate       an exploit test that fails on the base
      patch-and-verify  the version move (Renovate's) plus any application change;
                        exploit test passes, no regression
      ── ──
      deliver      one commit carried onto the Renovate head; refused unless the tree
                   is the verified one (sbom.json aside); push --force-with-lease,
                   version commit, body section, label
      finally      outcome comment on the PR, trace
```

`resolve` compares the **resolved** dependency trees, not the manifest. A
`spring-boot-starter-parent` update therefore fixes the `spring-security-core`
advisories it manages. Nothing in `resolve` or `deliver` is a model session
(ADR-0005).

The update is not taken as the fix. On the CXF template, `AuditedCodeDataProvider`
returns a removed authorization code grant from its own map. Renovate's
`4.2.2.rhlw-00008` alone leaves CVE-2026-68079 exploitable, and the patch phase
is what removes it (cluster-6rnbz, 2026-12-31).

## Prerequisites

- The platform deployed (`make deploy-all`), with OpenShift Pipelines, which
  already installs Tekton Triggers.
- An application repository with Renovate and Nexus, created from the Developer
  Hub templates in `lightwell-remediation/rhdh-catalog`.
- The GitHub App of `provision-app-repo` (skill, step 1), installed on the
  organisation with *All repositories*, and `secrets/github-app.env` filled in.
  - `make secrets` stores its id and key in `lightwell-github-app`.
  - `intake`, `deliver` and `outcome` each mint, when they start, a token
    restricted to the pull request's repository, with Contents and Pull requests
    write.
  - Nothing has to be prepared per application, and no token expires mid-run.
  - The key is mounted only in those three steps, never in an agent session
    (ADR-0021).
  - Without that Secret, the run falls back to a token per application: set
    `renovateTrigger.githubApp.secret: ""`. The run then reads
    `lightwell-github-<owner>-<repo>`, from `provision-app-repo --repo … --secret …`,
    or `renovateTrigger.githubSecret`.

## Deploy

The trigger is on by default in the platform
(`agents.remediationPipeline.values.renovateTrigger` in
`deploy/gitops/bootstrap-infra/values.yaml`), and `make deploy-all` does the
rest:

1. `make secrets` applies the webhook secret and the GitHub App key.
   `RENOVATE_WEBHOOK_SECRET` is not issued by anyone: left `CHANGE_ME`, the
   value already in `lightwell-renovate-webhook` is kept, or a new one is
   generated, and either way written back to `secrets/secrets.env`. The App
   key comes from `secrets/github-app.env` (`GH_APP_ID`,
   `GH_APP_PRIVATE_KEY_FILE`).

2. `make renovate-records` loads the OSV records the run matches updates
   against, from `lightwell/datasets/osv`: the same records Trusted Profile
   Analyzer holds for the demo. Run it again after the dataset changes.

   The resolver also reads Lightwell's own record shape: ecosystem
   `Red Hat Lightwell:Maven`, one record per rebuild, CVEs in the references.
   Each CVE is taken on its own. Against Lightwell's records (checked
   2026-12-31), `cxf-rt-rs-security-oauth2` `4.2.2 → 4.2.2.rhlw-00008` fixes 4
   CVEs. The dataset lists 11 for it, because it copies the 3.6.x records onto
   4.x. The dataset stays as it is while TPA is loaded from it.

3. The defaults, overridable in `deploy/values/local.yaml`:

   ```yaml
   agents:
     remediationPipeline:
       values:
         renovateTrigger:
           enabled: true                 # false turns the trigger off
           vulnerabilities: CVE-2026-68079   # "" for the most severe the update fixes
           mode: judged                  # single: one agent, no judge
           judged:
             modelA: inkling-2-small-messages
             modelB: muse-spark-open-messages
             judgeModel: glm-5-3-messages
             combineModel: glm-5-3-messages
   ```

   While iterating on the chart itself, `helm upgrade` it directly; the
   chart's own default is `enabled: false`.

   In the judged mode the run is `remediate-renovate-judged`: the same intake, claim,
   resolve and delivery, with `remediate-judged`'s candidates, judge and
   combination in between ([dual-agent-run.md](dual-agent-run.md)). It needs what `remediate-judged` needs: the handoff claim
   (`candidates.claimName`, `lightwell-candidates`) and the orchestrator
   service account (`serviceAccount.orchestrator`), which the trigger gives to
   the candidate, combine and cleanup tasks. The candidates read the record the
   resolve step chose from the records ConfigMap, mounted at `/osv`. The pull
   request section adds the judge's verdict and the delivered candidate's
   model.

4. Get the webhook URL:

   ```bash
   echo "https://$(oc get route lightwell-renovate-trigger -n lightwell-agents -o jsonpath='{.spec.host}')"
   ```

## Connect a repository

The Developer Hub templates connect it when the application is created. The
**Lightwell remediation trigger** form step takes the URL from step 4 and the
webhook secret, and adds a `github:webhook` step
(lightwell-remediation/rhdh-catalog#2). `scripts/dh-create-app.sh` fills both in
when the trigger is deployed; `--no-trigger` leaves the step out.

- The Developer Hub GitHub integration token (`RHDH_GITHUB_TOKEN`) needs
  **Webhooks: Read and write**, or the step fails after the repository is
  published.
- On cluster-6rnbz, 2026-12-31, the token lacked it: listing webhooks answered
  403.

For a repository created another way, go to **Settings → Webhooks → Add
webhook** and enter:

- **Payload URL**: the URL from step 4.
- **Content type**: `application/json`.
- **Secret**: the value of `RENOVATE_WEBHOOK_SECRET`.
- **Events**: *Let me select individual events* → **Pull requests** only.

Renovate runs on the template's schedule, and on demand from the repository's
**Actions → Renovate Dependency & Vulnerability Check → Run workflow**.

## Test

The deterministic part runs without a cluster:

```bash
scripts/test-renovate.sh
```

On a cluster:

1. Run the repository's Renovate workflow (Actions → Renovate → Run workflow).
2. When Renovate opens a pull request, watch the run start:

   ```bash
   tkn pipelinerun list -n lightwell-agents -l lightwell.dev/trigger=renovate
   ```

3. Check the result on the pull request. A successful run adds:
   - one `test: demonstrate <CVE>` commit for each demonstrated advisory;
   - a `chore(release): set version …` commit;
   - the *Lightwell remediation* section in the body;
   - the label `lightwell/remediated`.

   Whatever the outcome, the run also leaves a comment.

To run it again on the same pull request, for example after a failure, add the
label `lightwell/remediate`.

If an event never started a run, look at GitHub first: the webhook's **Recent
Deliveries** shows the request and the response. Tekton answers 202 even to an
event it then rejects. The EventListener logs only that each event started and
finished, not which interceptor refused it (seen on OpenShift Pipelines in
cluster-6rnbz, 2026-12-31). To see the refusal, raise the listener's log level
in the `config-logging-triggers` ConfigMap.

## Limits

- **Several pull requests at once run one after the other.** Renovate opens
  them in the same minute, so the second run waits in `claim-application` for
  the first to finish (`queueTimeoutSeconds`). Each run's budget, `timeout`,
  includes that wait.
- **Without the App key, the token lasts one hour.** The per-application
  fallback reads an installation token minted on the laptop (ADR-0012). A run
  that waits behind others can outlive it; re-mint it with
  `provision-app-repo.sh --repo … --secret …`. With `lightwell-github-app` this
  does not apply.
- **One advisory per run.** The phases take one record. The pull request lists
  the other advisories the update fixes as not remediated by the run.
- **The patch must move the version as Renovate did.** Delivery refuses a change
  whose tree, on top of Renovate's head, is not the one verified.
  Both limits are addressed by one planned change in the
  [ROADMAP](ROADMAP.md): every advisory proven by a test, and a patch on
  Renovate's head that does not move versions. A plain loop over the phases
  is not enough, because analyze skips an advisory once the version is moved.
- **A run takes minutes or hours depending on the model.** Inkling finished
  analyze and demonstrate in about three minutes on cluster-6rnbz; GLM 5.3 took
  about 15 minutes per advisory.
- **The records are a ConfigMap built from the dataset**, the same records TPA holds; re-run `make renovate-records` after the dataset changes. The Trusted Profile
  Analyzer is meant to replace it once it can answer "fixed between version A
  and version B".
- **No replay scenario yet.** Unlike `remediate` (ADR-0009), this pipeline
  cannot yet be exercised without sessions.
- **Renovate stops rebasing the branch.** Once the run has pushed to it, the
  branch has commits from someone else, and Renovate treats it as edited.
