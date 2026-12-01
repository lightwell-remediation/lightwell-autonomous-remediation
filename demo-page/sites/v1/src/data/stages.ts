import type { StageDefinition } from '../types';

/**
 * The five acts of docs/demo-narrative.md, as pages.
 *
 * Act 1 (problem)  -> stage 1
 * Act 2 (future)   -> page 0, the architecture image slide
 * Act 3 (future)   -> stage 2, the sequence
 * Act 4 (now)      -> stages 3-10, one page per pipeline phase plus the numbers
 * Act 5 (next)     -> stage 12, closing the video, after stage 11 on replicability
 *
 * autoplaySeconds across every page, including the image slide in App.tsx,
 * sums to 300. Keep it there: it is the video length.
 *
 * Every number here is traceable to docs/measurements/. Do not round them up.
 */
export const stages: StageDefinition[] = [
  {
    id: 1,
    slug: 'alert-is-not-the-fix',
    short: 'The alert',
    title: 'The alert is not the fix',
    subtitle: 'Lightwell ships the remediated artifact. Someone still has to use it.',
    story: 'The advisory lands on a Tuesday. The patch lands in a sprint, three weeks later.',
    category: 'problem',
    description:
      'Lightwell rebuilds the affected artifact and publishes it. Every service that resolves the coordinate inherits the advisory, and everything after that is manual.',
    bullets: [
      'Trusted Profile Analyzer finds the CVE in the inventory',
      '`cxf-rt-rs-security-oauth2@4.2.2`: four CVEs',
      'Most are affected in the inventory, not at runtime',
      'Telling those two apart by hand is where the time goes',
      'A version bump that compiles looks exactly like a fix',
      'What scales: a pull request with the evidence attached',
    ],
    image: 'tpa-advisory.png',
    autoplaySeconds: 40,
  },
  {
    id: 2,
    slug: 'the-sequence',
    short: 'The sequence',
    title: 'The sequence',
    subtitle: 'Seven phases, two gates, two bounded retries',
    story: 'Every phase is a document in and a document out, which is why the whole thing replays for free.',
    category: 'future',
    description:
      'A Tekton Pipeline, one Task per phase, each gate a condition on the last result. Four phases run an agent; three are plain commands.',
    bullets: [
      'Gates end the run honestly: not reachable, or a red baseline',
      'A retry is a number, not a second copy of the phases',
      'State passes as files, so the whole run replays for free',
      'Six scenarios cover every branch - no model, no cluster',
      'Dashed cyan is Milestone 2',
    ],
    flow: 'full',
    layout: 'stacked',
    autoplaySeconds: 25,
  },
  {
    id: 3,
    slug: 'claim',
    short: 'claim',
    title: 'Claim the application',
    subtitle: 'One remediation per application at a time',
    story: 'The first thing the pipeline does is refuse to run twice.',
    category: 'now',
    description:
      '`flock` does not cross pods, so the lock is a Kubernetes question: list the runs for this application, refuse if one is live.',
    bullets: [
      'Runs on `ose-cli`. No model involved',
      'Lists on the `lightwell.dev/application` label',
      'Different applications may remediate concurrently',
      'List-then-start is not atomic: milliseconds against minutes',
    ],
    metrics: [{ label: 'duration', value: '7s' }],
    milestone2:
      'The trigger. Today a PipelineRun is created by hand; the Lightwell webhook arrives through Developer Hub.',
    image: 'run-claim.png',
    phase: 'claim',
    flow: 'strip',
    autoplaySeconds: 10,
  },
  {
    id: 4,
    slug: 'analyse',
    short: 'analyse',
    title: 'Is this application actually affected?',
    subtitle: 'Reachability, not a version number',
    story: 'The verdict that matters: the vulnerable class is never instantiated.',
    category: 'now',
    description:
      'One question: is the vulnerable code reachable here? On the default branch, no - the class is never instantiated. Affected in the inventory, not in execution.',
    bullets: [
      'The 216 KB inventory never enters the session',
      'The dependency tree does. The agent reasons over it',
      '`Read`, `Glob`, `Grep`, one `Write` path. No shell',
      'An agent with no shell cannot be talked into one',
    ],
    metrics: [
      { label: 'duration', value: '1m05s' },
      { label: 'model cost', value: '~$0.11' },
    ],
    milestone2: 'The same analysis traced end to end in MLflow, and scored in EvalHub.',
    image: 'run-analysis.png',
    phase: 'analyse',
    flow: 'strip',
    autoplaySeconds: 25,
  },
  {
    id: 5,
    slug: 'baseline',
    short: 'baseline',
    title: 'Green before anything is touched',
    subtitle: 'The suite passes on the unmodified tree',
    story: 'Without this, a test that fails after the patch proves nothing.',
    category: 'now',
    description:
      'The suite runs against the tree exactly as it arrived. No model - a build and a document.',
    bullets: [
      'A red baseline ends the run, unchanged',
      'Same toolchain as the later comparison, so the two compare',
      'Every patch attempt restores this exact state first',
    ],
    metrics: [{ label: 'duration', value: '13s' }],
    image: 'run-baseline.png',
    phase: 'baseline',
    flow: 'strip',
    autoplaySeconds: 10,
  },
  {
    id: 6,
    slug: 'demonstrate',
    short: 'demonstrate',
    title: 'A test that fails because of the vulnerability',
    subtitle: 'Red before green',
    story: 'This is the step that stops a dependency bump from passing as a fix.',
    category: 'now',
    description:
      'The agent writes a test against the untouched application, and it has to fail - because the vulnerability is really there.',
    bullets: [
      'It states the contract, not the bug',
      'Red first, against the tree nobody has touched',
      'This artifact is what every later phase trusts',
    ],
    metrics: [
      { label: 'duration', value: '2m33s' },
      { label: 'attempts', value: '1' },
      { label: 'model cost', value: '~$0.26' },
    ],
    milestone2:
      'A judge reads the assertion and says whether it expresses a security guarantee or its negation. No deterministic gate can.',
    image: 'run-demonstrate.png',
    phase: 'demonstrate',
    flow: 'strip',
    autoplaySeconds: 30,
  },
  {
    id: 7,
    slug: 'patch-verify',
    short: 'patch + verify',
    title: 'Patch, then prove it',
    subtitle: 'The test that failed has to pass',
    story: 'A version bump that compiles is not enough. The test from the last step decides.',
    category: 'now',
    description:
      'One Task: patch, restore the baseline, verify. This run moved the version and fixed the code in one attempt, and the failing test now passes.',
    bullets: [
      'Resolves `4.2.2.rhlw-00006` from the Lightwell repositories',
      'The baseline is restored before every attempt',
      'Only a regression retries. `cannot-verify` never does',
      'A bot that edits `pom.xml` stops at attempt one',
    ],
    metrics: [
      { label: 'duration', value: '4m45s' },
      { label: 'attempts', value: '1' },
      { label: 'model cost', value: '~$0.47' },
    ],
    milestone2:
      'Agent A and Agent B produce divergent patches on different models. The judge picks one, combines them, or rejects both.',
    image: 'run-patch-verify.png',
    phase: 'patch-verify',
    flow: 'strip',
    autoplaySeconds: 30,
  },
  {
    id: 8,
    slug: 'sbom',
    short: 'sbom',
    title: 'The scanner that raised the alert clears it',
    subtitle: 'An automated validation loop, closed',
    story: 'A pull request whose inventory still named the broken version would bring the advisory straight back.',
    category: 'now',
    description:
      'Syft rebuilds the SBOM from the verified tree, and Trusted Profile Analyzer scans it again. CVE-2026-68079 is no longer reported.',
    bullets: [
      'Same scanner, before and after: no new tool to trust',
      'No critical vulnerabilities left: 2 before, 0 after',
      'Total vulnerabilities halved, 8 to 4',
      'The pull request links both SBOMs for the reviewer',
    ],
    metrics: [{ label: 'duration', value: '36s' }],
    // Trusted Profile Analyzer, the two SBOMs the delivered PR links: the
    // baseline and the remediated branch. PRs #30 and #31 report the same. The CVE states are the PR's own
    // table; the images are TPA's vulnerability summary for each SBOM.
    vulnDelta: {
      cve: 'CVE-2026-68079',
      beforeState: 'affected',
      afterState: 'not reported',
      beforeImage: 'tpa-sbom-before.png',
      afterImage: 'tpa-sbom-after.png',
    },
    phase: 'sbom',
    flow: 'strip',
    autoplaySeconds: 18,
  },
  {
    id: 9,
    slug: 'deliver',
    short: 'deliver',
    title: 'A pull request a human can trust',
    subtitle: 'Evidence, with its limits stated',
    story: 'This is the artifact a human reviews. Everything before it exists to make this reviewable in minutes.',
    category: 'now',
    description:
      'A pull request with the patch, the test, the inventory, and how far its own evidence goes. It does not claim the application is fixed.',
    bullets: [
      'A token scoped to that one repository',
      'A human reviews and promotes. Nothing self-merges',
    ],
    metrics: [
      { label: 'duration', value: '1m16s' },
      { label: 'model cost', value: '~$0.10' },
    ],
    milestone2:
      'Developer Hub as the front door: catalog entry, run status and the pull request in one place.',
    image: 'run-pull-request.png',
    phase: 'deliver',
    flow: 'strip',
    autoplaySeconds: 25,
  },
  {
    id: 10,
    slug: 'what-it-costs',
    short: 'What it costs',
    title: 'What a remediation costs',
    subtitle: 'Time and money, measured on one real run',
    story: 'Eleven minutes and under a dollar, on model serving the customer already owns.',
    category: 'now',
    description:
      'From claim to a reviewable pull request with nobody at the keyboard. The model only runs where a decision is needed.',
    bullets: [
      'Speed counts as much as cost: both decide adoption',
      'Under 11 minutes from advisory to a reviewable pull request',
      'The fix waits for a reviewer, not for a sprint',
    ],
    metrics: [
      { label: 'wall clock', value: '10m41s' },
      { label: 'model cost / run', value: '~$0.94' },
      { label: 'model', value: 'claude-sonnet-4-6' },
    ],
    milestone2:
      'Run the same pipeline on open-source models served through MaaS, where we have access, and compare time and cost.',
    // PipelineRun remediate-8ksnt, 2026-10-28 (CVE-2026-68079, PR #31 on
    // lw-apache-cxf-demo): TaskRun start/completion times, and cost_usd from
    // each agent session's own log; patch + verify is the patch and verify
    // sessions together. Logs archived when it finished. Every phase page
    // quotes the same run, and the screenshots come from it.
    durations: {
      run: 'remediate-8ksnt',
      tasks: [
        { task: 'claim', agent: false, duration: '7s' },
        { task: 'analyse', agent: true, duration: '1m05s', cost: 0.108 },
        { task: 'baseline', agent: false, duration: '13s' },
        { task: 'demonstrate', agent: true, duration: '2m33s', cost: 0.255 },
        { task: 'patch + verify', agent: true, duration: '4m45s', cost: 0.473 },
        { task: 'sbom', agent: false, duration: '36s' },
        { task: 'deliver', agent: true, duration: '1m16s', cost: 0.1 },
        { task: 'outcome', agent: false, duration: '5s' },
      ],
      wallClock: '10m41s',
    },
    autoplaySeconds: 20,
  },
  {
    id: 11,
    slug: 'reproducible',
    short: 'Replicable',
    title: 'Another team can run this',
    subtitle: 'One command on a fresh cluster',
    story: 'Adapted for the Red Hat Demo Platform, so it is not a session on one laptop.',
    category: 'now',
    description:
      'Argo CD deploys the whole stack from an app-of-apps. One command against a fresh RHDP cluster.',
    bullets: [
      '`make deploy-all`, and `make validate` proves it',
      'RHOAI 3.x, OpenShift Pipelines, MaaS for inference',
      "The agent image layers on Red Hat's agentic starter kit",
      'Six scenarios replay with no cluster and no credentials',
      'Dashed cyan is still to come. Everything else runs',
    ],
    flow: 'full',
    layout: 'stacked',
    autoplaySeconds: 17,
  },
  {
    id: 12,
    slug: 'next-steps',
    short: 'Next',
    title: 'What Milestone 2 adds',
    subtitle: "What the target architecture adds to today's pipeline",
    category: 'next',
    description:
      'Two agents propose fixes on different models, and a judge decides. Every session is sandboxed, traced and scored.',
    bullets: [
      'Agent A and Agent B, each on its own model',
      'An LLM-as-a-judge picks, combines or rejects',
      'OpenShell sandboxes every agent session',
      'MLflow traces and EvalHub scores each candidate',
      'NeMo Guardrails via TrustyAI on every prompt',
      'Developer Hub as the front door, real Lightwell webhook',
    ],
    image: 'architecture-m2-wide.png',
    layout: 'stacked',
    autoplaySeconds: 25,
  },
];
