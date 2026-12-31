# ADR-0021: A Renovate Pull Request Triggers Its Own Remediation Through a Tekton EventListener

## Status

Proposed

## Date

2026-12-31

## Layer

Agents

## Context

Every remediation today starts by hand. Someone runs `scripts/run-remediation.sh`,
which creates a `PipelineRun` with one OSV record. The run makes the dependency
bump itself and opens its own `remediate/<id>-<timestamp>` pull request.
[`pipeline.spec.md`](../../specs/devsecops/pipeline.spec.md) requires a run to
start from an alert with nobody acting, and says that the choice of trigger
mechanism needs an ADR.

The application repositories created from the Developer Hub templates
(`lightwell-remediation/rhdh-catalog`) now run Renovate as a GitHub Action,
weekly or on demand. Renovate resolves through Nexus
([ADR-0019](0019-nexus-lightwell-maven-front-end.md)), so it proposes Lightwell
rebuilds such as `3.6.9 → 3.6.9.rhlw-00004`. The update policy is
deterministic: it lives in each repository's `renovate.json`. Renovate cannot
set the application version, and it does not say which advisories a bump fixes.
Its pull request body has the package table only.

Several facts constrain the trigger:

- **Triggers is already installed.** OpenShift Pipelines installs Tekton
  Triggers with the default `TektonConfig` profile. The CRDs are present and
  nothing is deployed
  ([ADR-0009](0009-tekton-pipeline-orchestration.md) planned for it to plug
  in).
- **Pipelines as Code is also installed** by the same profile.
- **The token belongs to the application.** Every application has its own
  GitHub token in `lightwell-github-<owner>-<repo>`
  ([ADR-0011](0011-target-repository-run-parameter.md)). That token is minted
  outside the cluster
  ([ADR-0012](0012-per-deployment-app-repo-and-github-app-token.md)).
- **The SBOM workflow pushes to the branch.** The application's `sbom.yml`
  workflow pushes `sbom.json` to the pull request branch whenever `pom.xml`
  changes.
- **The behaviour is specified separately.** What the run has to do is in
  [`renovate-trigger.spec.md`](../../specs/devsecops/renovate-trigger.spec.md).

## Options Considered

### Option 1: GitHub webhook to a Tekton Triggers `EventListener`

The cluster exposes an `EventListener` behind an edge-TLS Route. The GitHub
interceptor checks the HMAC signature. A CEL interceptor accepts only Renovate
pull requests (`opened`, `reopened`, or `labeled` with `lightwell/remediate`)
and derives the application key and its Secret name. A `TriggerTemplate`
creates the `PipelineRun`.

- **Pros:**
  - Everything that decides whether a run happens lives in this repository and
    in the cluster, next to the pipeline it starts.
  - GitHub holds only a webhook secret, which can start a run and do nothing
    else.
  - It is the Red Hat product the pipeline spec already maps to this
    requirement, so nothing new is installed.
- **Cons:**
  - It needs a public Route, so GitHub-hosted delivery has to reach the
    cluster.
  - There is one more shared secret to apply with `make secrets` and to
    configure on every repository's webhook.
  - Rejections only appear in the EventListener log.

### Option 2: A GitHub Action that creates the `PipelineRun`

After Renovate, a workflow in the application repository reads the pull
request and calls the cluster API. This is the pattern of the MTA lab
(`mta-remediation-evaluation`, `renovate.yml` → `amf-remediation.yml`).

- **Pros:**
  - It is the simplest to debug, because the decision is visible in the Action
    log.
  - The pull request is validated where the GitHub token already is.
- **Cons:**
  - A cluster ServiceAccount token sits in every application repository, and
    it can create runs with any parameters.
  - The filtering logic is copied into every template and every repository,
    and drifts.

### Option 3: Pipelines as Code

A `Repository` CR per application. The `PipelineRun` is defined in `.tekton/`
in the application repository, or referenced remotely.

- **Pros:**
  - It handles GitHub authentication, check runs on the pull request, and
    `/retest` comments.
  - It also ships with OpenShift Pipelines.
- **Cons:**
  - It puts our pipeline definition, or a pointer to it, into every application
    repository, coupling them to this one.
  - It is built for CI on every push, while this is a single run per update
    that pushes to the same branch it was triggered from.
  - Its GitHub App adds a second token model beside ADR-0012.

## Decision

Option 1. A new pipeline, `remediate-renovate`, is started by a Tekton Triggers
`EventListener` that receives GitHub `pull_request` webhooks. The chart for it is
part of `agents-remediation-pipeline`, behind
`renovateTrigger.enabled`: off in the chart, on in the platform's bootstrap
since 2026-12-31, when it became the demo's main path.

The run behaves as `renovate-trigger.spec.md` requires:

- It re-reads the pull request and pins its head commit.
- It works out which advisories the bump fixes, deterministically, by
  comparing the dependency trees resolved on the base and on the head against
  OSV records preloaded in a ConfigMap.
- It remediates one of those advisories, the most severe or the one the
  deployment names. It uses `remediate`'s own Tasks, unchanged, on the pull
  request's base: `analyze`, `baseline`, `demonstrate` and `patch-and-verify`.
- It delivers the verified change to the same pull request. The change goes on
  top of Renovate's head as one commit, and the run refuses to push if the
  resulting tree differs from the verified one (other than `sbom.json`). The
  push is guarded by `--force-with-lease`.

Only the start (intake, queue, resolve) and the delivery are new. They are
Task scripts plus the scripts the chart ships in a ConfigMap (version ordering,
range matching, the pull request section), not code in the runtime image. The
agent runtime is not changed, and neither are the pipelines started by hand
(`remediate`, `remediate-judged`) or their Tasks.

#### Why the phases of `remediate`, and not a remediation of its own

The first version of this pipeline treated Renovate's update as the fix. It ran
`analyze` and `demonstrate` per advisory, then checked deterministically that
each exploit test passed on Renovate's head, with no patch session. It was
cheaper, and it was wrong for the application the demo is built on. On
cluster-6rnbz on 2026-12-31, CVE-2026-68079 was demonstrated, and the test still
failed on Renovate's head. The CXF template's `AuditedCodeDataProvider` returns
a removed grant from its own map, so the code stays redeemable twice whatever
the library does. The patch prompt was written for exactly this case
("application code that reaches around the fixed library").

| Option | For | Against |
|---|---|---|
| `remediate`'s phases on the base (**chosen**) | One remediation to maintain; the patch handles code that keeps the defect alive; the judged mode can be plugged in later | One advisory per run; the patch repeats Renovate's version move, which delivery has to reconcile |
| Demonstrate and verify on Renovate's head, no patch | Cheapest; fully deterministic after the test | Fails whenever the application keeps the defect alive, which is the demo's case |
| A patch session on Renovate's head when verification fails | Builds on Renovate's update rather than repeating it | A second remediation flow beside `remediate`, with its own prompts and gates to keep in step |

### The credential: an installation token per step, minted in the cluster

A webhook-started run has no person to mint its token, and an installation
token lasts one hour. That rules out ADR-0012's laptop renewal for this
pipeline.

- The GitHub App's private key is stored in the cluster, in the Secret
  `lightwell-github-app`. `make secrets` creates it from
  `secrets/github-app.env` ([ADR-0007](0007-in-cluster-credential-delivery.md)).
- The three steps that talk to GitHub are `renovate-intake`,
  `renovate-deliver` and `renovate-outcome`. Each one, when it starts:
  - signs an App JWT;
  - looks up the App installation on the pull request's repository;
  - mints an installation token restricted to that repository, with
    `contents` and `pull_requests` write.
- The key is mounted only in those three deterministic steps. The agent
  sessions (`analyze`, `demonstrate`) never see it, nor a token for the
  repository.
- Without `lightwell-github-app`, the run falls back to the application's own
  Secret (`lightwell-github-<owner>-<repo>`), as before.

Options weighed for the credential:

| Option | For | Against |
|---|---|---|
| Per-step token from the App key in the cluster (**chosen**) | Nothing to prepare per application; no expiry, however long the run | The organisation-wide App key lives in the cluster |
| CronJob renewing every per-application Secret | Tasks unchanged | Still one Secret per application, created by someone; the key is in the cluster anyway |
| Fine-grained PAT per application | No App key in the cluster | Created by a person for every repository; it expires and is tied to a person |

This partly supersedes ADR-0012 for this pipeline. The App key now lives in the
cluster as well as on the laptop. The pipelines started by hand keep the
laptop-minted token.

## Consequences

### Positive

- A remediation starts the moment Renovate opens the pull request. That is the
  first half of `pipeline.spec.md` § A Run Starts From an Alert.
- One pull request holds the bump, the proof that it fixes each advisory, and
  any adaptation. The reviewer reads one diff.
- Which advisories a bump fixes is computed, not inferred. This follows the
  determinism boundary of [ADR-0005](0005-determinism-boundary.md).

### Negative

- **Delivery changes shape.** A second delivery path pushes to an existing
  branch and edits the pull request instead of opening a new one. It lives in a
  Task script, so it is one more path to test outside the runtime's own tests.
- **One advisory per run.** The phases take one record. The pull request lists
  the other advisories the update fixes as not remediated by this run.
  Remediating them all is planned in the ROADMAP, not as chained runs nor as
  a plain loop over the phases: analyze skips an advisory once the version is
  moved, so each advisory is proven by its own exploit test instead, run on
  the base and on Renovate's head. That change needs its own ADR.
- **The patch repeats Renovate's version move.** Delivery carries the change
  onto Renovate's head. An identical move applies cleanly, and a different one
  is refused, because the tree pushed must be the tree that was verified.
  A patch that runs on Renovate's head and moves no version is planned with
  the change above.
- **Runs queue instead of refusing.** Renovate opens several pull requests for
  one application at once, and a refusing claim made them refuse each other
  (cluster-6rnbz, 2026-12-31). The Renovate pipeline waits for its turn,
  oldest first; `remediate` keeps the refusing claim.
- **The App key is in the cluster.** Anyone who can read Secrets in
  `lightwell-agents` can mint a token for any repository the App is installed
  on. Each token is still limited to one repository and to `contents` and
  `pull_requests`. The key is mounted only in deterministic steps, never in an
  agent session.
- **The template has to register the webhook.** Every application repository
  needs its webhook pointing at the Route, which is a change to the Developer
  Hub templates.

### Neutral

- The advisory source is a ConfigMap built from `lightwell/datasets/osv` for
  now. The Trusted Profile Analyzer
  ([ADR-0013](0013-trusted-profile-analyzer-in-cluster.md)) already holds the
  same records and becomes the source once it can answer "fixed between version
  A and B". Changing the source does not change the spec.
- The judged mode is a second pipeline, `remediate-renovate-judged`, chosen
  per deployment (`renovateTrigger.mode`). It uses the same start and the same
  delivery as the single mode. In between are `remediate-judged`'s Tasks,
  unchanged: one baseline, two candidate child runs, collect, the judge, and
  combine/settle and adopt. The candidates and the judge read the record from
  the records ConfigMap, the same way a hand-started judged run reads it from
  its own ConfigMap. Only one mode at a time, because the trigger starts one
  pipeline per event.

## Validation

cluster-6rnbz, 2026-12-31, Inkling (`inkling-2-small-messages`) through the
in-cluster MaaS, on `lightwell-remediation/lw-apache-cxf-6rnbz-renovate`, which
was created from the CXF template:

- A real Renovate pull request reached the `EventListener` through the
  repository webhook. Unsigned events and `synchronize` events started nothing.
- Each step that talks to GitHub minted its own installation token from
  `lightwell-github-app`. The token reached that repository only.
- Run `renovate-pr1-ns4p5` succeeded in 7 minutes:
  - CVE-2026-68079 was demonstrated on the base.
  - The patch moved `cxf-rt-rs-security-oauth2` to `4.2.2.rhlw-00008`, as
    Renovate had, and removed `AuditedCodeDataProvider`'s replay path.
  - Verification passed with no regression.
  - Delivery carried the change onto Renovate's head with an identical tree,
    and pushed it with the version commit, the body section, the label and the
    comment.
- Run `renovate-pr4-sfmnr`, in the judged mode, succeeded in 14 minutes on a
  fresh Renovate pull request. Inkling and Muse Spark were the candidates and
  GLM 5.3 the judge. Candidate A was cancelled while its patch waited for CPU,
  and the judge selected candidate B, which verified. Delivery was the same as
  in the single mode, plus the judge's verdict in the pull request section.
- The earlier design, with no patch, was refuted on the same pull request: the
  test was demonstrated, and it still failed on Renovate's head.

## References

- [Red Hat OpenShift Pipelines — Triggers](https://docs.redhat.com/en/documentation/red_hat_openshift_pipelines/)
- [Tekton Triggers — Interceptors (GitHub, CEL)](https://tekton.dev/docs/triggers/interceptors/)
- [Renovate — configuration options](https://docs.renovatebot.com/configuration-options/)
- [`renovate-trigger.spec.md`](../../specs/devsecops/renovate-trigger.spec.md),
  [`pipeline.spec.md`](../../specs/devsecops/pipeline.spec.md)
- [ADR-0005](0005-determinism-boundary.md),
  [ADR-0009](0009-tekton-pipeline-orchestration.md),
  [ADR-0011](0011-target-repository-run-parameter.md),
  [ADR-0012](0012-per-deployment-app-repo-and-github-app-token.md),
  [ADR-0013](0013-trusted-profile-analyzer-in-cluster.md),
  [ADR-0019](0019-nexus-lightwell-maven-front-end.md)
