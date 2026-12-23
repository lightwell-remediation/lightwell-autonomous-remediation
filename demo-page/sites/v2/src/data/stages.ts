import type { StageDefinition } from '../types';

/**
 * v2: the dual-agent pipeline, remediate-judged, as a live demo.
 *
 * problem -> stage 1
 * future  -> stages 2-3: the two ways to run, and the dual-agent run end to end
 * now     -> stages 4-16: the run, task by task, then two real runs, the pull
 *            request, the trace, what it costs, how it is tested and run
 * next    -> stage 17
 *
 * No autoplay budget: presented live. Every number traces to MEASUREMENTS.md
 * — PipelineRuns demo-pmxh6-cve-2026-68079-b88m9 (2026-11-30) and
 * demo-pmxh6-b-cve-2026-68079-wtpl9 (2026-12-01). Do not round them up, and
 * leave out what was not measured rather than estimate it.
 */

const RUN_1 = 'demo-pmxh6-cve-2026-68079-b88m9';
const RUN_2 = 'demo-pmxh6-b-cve-2026-68079-wtpl9';
const MODEL = 'claude-sonnet-4-6';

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
      'Every service that resolves the coordinate inherits the advisory. Telling an exposed service from an affected inventory, and a fix from a version bump that compiles, is where the time goes.',
    bullets: [
      'Trusted Profile Analyzer finds the CVE in the inventory',
      '`cxf-rt-rs-security-oauth2@4.2.2`: four CVEs',
      'A version bump that compiles looks exactly like a fix',
      'One agent can get it wrong and still look right',
      'What scales: a pull request with the evidence, chosen on evidence',
    ],
    image: 'tpa-advisory.png',
  },
  {
    id: 2,
    slug: 'two-ways',
    short: 'Two ways',
    title: 'Two ways to run a remediation',
    subtitle: 'The single sequence stays. The dual-agent run sits next to it.',
    story: 'Nothing that was submitted changed. A second Pipeline was added beside it.',
    category: 'future',
    description:
      'Same agent runtime, same phases, same gates. What the dual-agent run adds is a second opinion and someone to weigh both.',
    bullets: [
      '`remediate` is untouched and still a valid way to run',
      '`remediate-judged` adds a candidate, a judge and a combination',
      'One claim, one baseline, at most one pull request in both',
      'Models are a parameter: one per candidate, one for the judge',
    ],
    comparison: {
      columns: ['', '`remediate`', '`remediate-judged`'],
      rows: [
        ['agents', 'one sequence', 'two candidates in parallel, a judge, a combination on request'],
        ['checkout and baseline', 'after the analysis', 'once, by the parent, before both candidates'],
        ['who opens the pull request', 'the sequence, once verified', 'the parent, after a verdict that passed its gate'],
        ['PipelineRuns', 'one', 'the parent plus `‹run›-a`, `‹run›-b`, and `‹run›-c` on combine'],
        ['launch', '`run-remediation.sh ‹record›`', '`run-remediation.sh ‹record› --judged`'],
        ['measured', '`10m41s`, ~$0.94 (`remediate-8ksnt`)', '`19m33s` ~$2.20 and `23m25s` ~$2.51, two real runs'],
      ],
    },
    layout: 'stacked',
  },
  {
    id: 3,
    slug: 'end-to-end',
    short: 'End to end',
    title: 'The dual-agent run',
    subtitle: 'One baseline, two candidates, one judge, one pull request',
    story: 'Everything a script can decide, a script decides. The judge is the one place a model chooses.',
    category: 'future',
    description:
      'A parent Pipeline holds the claim and takes the baseline once, starts two candidate runs, and hands what they produced to a judge. Only the parent delivers.',
    bullets: [
      'Candidates are PipelineRuns of their own, created with `oc`',
      'A failed candidate is evidence for the judge, not a failure',
      'The judge selects, asks for a combination, or rejects',
      'A combination is a third run, verified like any patch',
      "If it fails, the judge's fallback is delivered instead",
      'Dashed: the two child runs. Emerald: the one pull request',
    ],
    flow: 'full',
  },
  {
    id: 4,
    slug: 'once',
    short: 'Baseline once',
    title: 'One claim, one checkout, one baseline',
    subtitle: 'What a script computes is computed once',
    story: 'Two candidates, one suite run: both are measured against the same green tree.',
    category: 'now',
    description:
      'The parent claims the application, clones once and runs the suite once. Both candidates start from that commit and verify against that baseline.',
    bullets: [
      'Only the parent holds the claim',
      'Red baseline: no candidate is started',
      'Analysis stays per candidate',
      'Paid even when nothing needs doing',
    ],
    metrics: [
      { label: 'checkout', value: '13s' },
      { label: 'baseline', value: '33s' },
    ],
    // The parent's graph and these figures: run 2, wtpl9.
    image: 'judged-parent-graph.png',
    phase: 'baseline',
    flow: 'strip',
    layout: 'stacked',
  },
  {
    id: 5,
    slug: 'candidates',
    short: 'Candidates',
    title: 'Two candidates, in parallel',
    subtitle: 'Each one a PipelineRun you can open, cancel and replay on its own',
    story: 'The parent waits on both; the slower one sets the pace, not the sum.',
    category: 'now',
    description:
      'Each candidate task creates a child run and waits for it. Pipelines-in-Pipelines would do it natively, but it is alpha and returns no results.',
    bullets: [
      'Deleting the parent deletes them',
      'Cancelling the parent cancels them',
      'Each keeps its own 1h30m timeout',
      'A different model is one flag',
    ],
    metrics: [
      { label: 'candidate a', value: '14m16s' },
      { label: 'candidate b', value: '14m32s' },
      { label: 'parent', value: '23m25s' },
    ],
    // The PipelineRuns list and these figures: run 2, wtpl9.
    image: 'judged-children-list.png',
    phase: 'candidates',
    flow: 'strip',
    next: 'Agent B on a different model through MaaS, then on a different harness.',
  },
  {
    id: 6,
    slug: 'inside-a-candidate',
    short: 'Inside one',
    title: 'Inside a candidate',
    subtitle: 'The same phases as the single sequence, minus the delivery',
    story: 'Analyse, demonstrate a failing test, patch until it passes. Then stop, and hand everything over.',
    category: 'now',
    description:
      'A candidate seeds its workspace from the parent, then runs the phases the single sequence runs. It never pushes and never opens a pull request.',
    bullets: [
      'A test that fails on the vulnerable code, before any change',
      'Patch and verify, with one bounded retry on a regression',
      'Export runs whatever happened: a failure is handed off too',
      'Traces land in the parent’s experiment, suffixed `-a` / `-b`',
    ],
    flow: 'lanes',
  },
  {
    id: 7,
    slug: 'handoff',
    short: 'Handoff',
    title: 'Documents and a diff, not a tree',
    subtitle: 'What a candidate leaves for the judge',
    story: 'The parent’s checkout is the commit both started from, so a diff is all it takes.',
    category: 'now',
    description:
      'Applied to the parent’s checkout, a candidate’s diff reproduces its tree. That is what the judge reads and what gets delivered.',
    bullets: [
      'A diff that does not apply fails the run',
      'Cleanup removes it after every run',
      'A cancelled run’s leftovers: swept by the next',
    ],
    comparison: {
      columns: ['path', 'what'],
      rows: [
        ['`‹run›/base/`', 'the checkout with its history, and the one green baseline'],
        ['`‹run›/a/` `‹run›/b/`', '`candidate.json`, `candidate.diff`, and the phase documents'],
        ['`‹run›/c/`', 'the combination, only after a combine verdict'],
      ],
    },
    phase: 'collect',
    flow: 'strip',
  },
  {
    id: 8,
    slug: 'judge',
    short: 'The judge',
    title: 'A judge that only reads, checked by code',
    subtitle: 'The one decision in the run that needs a model',
    story: 'It may not edit, build or run anything. A judge that can edit is a third candidate nobody verified.',
    category: 'now',
    description:
      'A read-only role. It assesses each candidate alone on four criteria, then decides. A deterministic gate refuses any verdict that would deliver what did not verify.',
    bullets: [
      'Right version, strong evidence, small change',
      'Each assessed alone: a defence against bias',
      'Never delivers an unverified candidate',
      'A shared model is disclosed in the PR',
    ],
    image: 'judged-judge-log.png',
    phase: 'judge',
    flow: 'strip',
    next: 'A judge on a different model from the candidates, and EvalHub scoring across runs.',
  },
  {
    id: 9,
    slug: 'run-1',
    short: 'Run 1',
    title: 'Run 1: the judge catches an incomplete fix',
    subtitle: 'One candidate bumped the library. Only one fixed the application.',
    story: 'A version bump that compiles looks like a fix. Its own test said otherwise.',
    category: 'now',
    description:
      'Only one candidate found that the application re-enabled redeemed grants itself — and only that one verified.',
    bullets: [
      'b’s own exploit test still failed',
      'The library fix alone was not enough',
      'The gate would have refused b anyway',
    ],
    verdict: {
      run: RUN_1,
      verdict: 'selected',
      candidates: [
        { name: 'a', model: MODEL, verification: 'verified', delivered: true,
          summary: 'Library upgrade, and removed the fallback that returned a redeemed grant' },
        { name: 'b', model: MODEL, verification: 'regression', delivered: false,
          summary: 'Library upgrade only; its exploit test still failed after the retry' },
      ],
      rationale:
        'It is the only verified candidate, and it correctly remediates CVE-2026-68079 at both layers … Candidate B performed the library upgrade but left the application-level re-enablement untouched. Its own exploit test … still failed after the upgrade, confirming that the library fix alone is insufficient in this codebase.',
      judgeModel: MODEL,
      judgeCost: '~$0.15',
      pullRequest: 'lw-apache-cxf-demo-pmxh6#2',
    },
  },
  {
    id: 10,
    slug: 'run-2',
    short: 'Run 2',
    title: 'Run 2: two correct fixes, the better test wins',
    subtitle: 'Both verified. The judge weighed quality, not correctness.',
    story: 'This is what a tie-breaker cannot do and a judge can.',
    category: 'now',
    description:
      'A fresh repository. Same version, same source fix, both proven. The difference was how they proved it.',
    bullets: [
      'a: a plain unit test of one class',
      'b: the whole Spring context, for one method',
      'Four files delivered, judgement in the body',
    ],
    verdict: {
      run: RUN_2,
      verdict: 'selected',
      candidates: [
        { name: 'a', model: MODEL, verification: 'verified', delivered: true,
          summary: 'Upgrade and fix; exploit test as a plain unit test' },
        { name: 'b', model: MODEL, verification: 'verified', delivered: false,
          summary: 'Same upgrade and fix; exploit test through @SpringBootTest' },
      ],
      rationale:
        'Both candidates apply the correct remediated version 4.2.2.rhlw-00006, make the identical fix to AuditedCodeDataProvider … The deciding factor is the test design: candidate A uses a plain unit test … Candidate B uses @SpringBootTest and @Autowired, loading the full application context for a test that only exercises a single data-provider method.',
      judgeModel: MODEL,
      judgeCost: '~$0.21',
      pullRequest: 'lw-apache-cxf-demo-pmxh6-b#1',
    },
  },
  {
    id: 11,
    slug: 'verdicts',
    short: 'Verdicts',
    title: 'Selected, combined or rejected',
    subtitle: 'Every way a run can end, decided by rule after the judgement',
    story: 'The judge decides once. What follows is a rule, not a second judgement.',
    category: 'now',
    description:
      'A combination takes a base and something specific from the other, and is verified as a third run. If it fails, the judge’s fallback is delivered.',
    bullets: [
      'A child run, so a failure keeps the fallback',
      'Tekton: retries or continue-on-error, not both',
      'Replayed both ways, not yet seen for real',
    ],
    comparison: {
      columns: ['how it ends', 'run', 'pull request'],
      rows: [
        ['`selected`', 'succeeds', 'that candidate'],
        ['`combine`, verified', 'succeeds', 'the combination'],
        ['`combine`, failed', 'succeeds', 'the fallback, saying why'],
        ['`rejected`', 'fails', 'none'],
        ['nothing verified', 'fails', 'none, no judgement'],
        ['`no-action-needed`', 'succeeds', 'none needed'],
      ],
    },
  },
  {
    id: 12,
    slug: 'deliver',
    short: 'deliver',
    title: 'One pull request, with the judgement in it',
    subtitle: 'The reviewer is the judge’s judge',
    story: 'The rationale, the candidate not delivered, and the models: appended by the runtime, not phrased by a model.',
    category: 'now',
    description:
      'The parent applies the chosen diff, marks the pom version with the commit hash and opens the pull request, with the verdict, why, and what was not delivered. The application’s own GitHub Action regenerates the SBOM on it.',
    bullets: [
      'A version per remediation: 1.0.0.‹hash›',
      'A token scoped to one repository',
      'A human reviews. Nothing self-merges',
    ],
    metrics: [
      { label: 'deliver', value: '1m33s' },
    ],
    // Run 2's pull request, its Judgement section rendered by GitHub's
    // markdown API from the PR body (the private repository needs a login
    // the capturing browser did not have).
    image: 'judged-pr-judgement.png',
    phase: 'deliver',
    flow: 'strip',
    next: 'Developer Hub as the front door: catalog entry, run status and the pull request in one place.',
  },
  {
    id: 13,
    slug: 'trace',
    short: 'Traces',
    title: 'One run, one experiment',
    subtitle: 'Every session of every candidate, in MLflow on Red Hat OpenShift AI',
    story: 'Why did a candidate need a second attempt? Open its patch session.',
    category: 'now',
    description:
      'Each child exports its sessions into the parent’s experiment, suffixed with its letter. A retry is a second trace in the same session, and each trace shows every tool call and model turn.',
    bullets: [
      'Experiment `lightwell/‹run›`',
      'Sessions `‹run›-patch-a`, `‹run›-patch-b`, …',
      'Run 2: ten sessions, one experiment',
    ],
    // One session's trace in MLflow: the deliver session, its tool calls and
    // model turns on the timeline, and the prompt it was given.
    image: 'judged-mlflow-trace.png',
  },
  {
    id: 14,
    slug: 'what-it-costs',
    short: 'What it costs',
    title: 'What a judged remediation costs',
    subtitle: 'Time and money, measured on two real runs',
    story: 'Twice the single sequence’s time, because the slower candidate sets the pace.',
    category: 'now',
    description:
      'The candidates run side by side, so a run takes the slower one plus the judge and delivery — but pays for both.',
    bullets: [
      'Run 1: 19m33s, ~$2.20',
      'Run 2: 23m25s, ~$2.51',
      'About 2.3× the single sequence’s ~$0.94',
      'The judge: ~$0.15 and ~$0.21 of that',
      'Each candidate ~$1, as one sequence costs',
    ],
    runs: [
      {
        run: RUN_1,
        caption: 'The parent: a verified, b regressed, the judge selected a. Measured when the pipeline still had an sbom task (1m23s), since moved to the application’s GitHub Action',
        tasks: [
          { task: 'claim', agent: false, duration: '9s' },
          { task: 'checkout', agent: false, duration: '33s' },
          { task: 'baseline', agent: false, duration: '37s' },
          { task: 'candidate-a', agent: true, duration: '11m54s', cost: 0.944, note: 'in parallel' },
          { task: 'candidate-b', agent: true, duration: '13m03s', cost: 0.98, note: 'in parallel' },
          { task: 'collect', agent: false, duration: '14s' },
          { task: 'judge', agent: true, duration: '1m15s', cost: 0.148 },
          { task: 'adopt', agent: false, duration: '9s' },
          { task: 'deliver', agent: true, duration: '1m38s', cost: 0.124 },
        ],
        wallClock: '19m33s',
      },
    ],
    next: 'Open-source models through MaaS, per candidate, compared on time and cost.',
  },
  {
    id: 15,
    slug: 'tested',
    short: 'Tested',
    title: 'Every branch, tested for nothing',
    subtitle: 'No model, no cost, on the cluster and on a laptop',
    story: 'The real run still found a bug the replays could not see. That gap now has a test of its own.',
    category: 'now',
    description:
      'Every phase is a document in and a document out, so every ending replays from recorded documents in minutes. The runtime around a session has its own tests, with the model stubbed.',
    bullets: [
      '14 replay scenarios: 6 single-sequence, 8 judged, each child checked',
      'Selected, rejected, combine, fallback, red baseline, nothing verified',
      'A probe proves cancelling the parent stops its candidates',
      'The judge’s gate: 28 cases; the runtime around it: 8, harness stubbed',
      'Replays never run the agent runtime — the first real run found what they missed',
    ],
    metrics: [
      { label: 'replay scenarios', value: '14 / 14' },
      { label: 'cluster', value: 'OpenShift Pipelines 1.24.4' },
    ],
  },
  {
    id: 16,
    slug: 'run-it',
    short: 'Run it',
    title: 'Another team can run this',
    subtitle: 'One flag on the same launcher',
    story: 'Run 2 started from a repository created minutes earlier, with a token scoped to it alone.',
    category: 'now',
    description:
      'Argo CD deploys the stack from an app-of-apps on a fresh RHDP cluster. A new application repository and its own token are one script; the judged run is one flag.',
    bullets: [
      '`make deploy-all`, then `make validate`',
      '`provision-app-repo.sh ‹name›`: a private copy and a token for it alone',
      '`run-remediation.sh ‹record› --judged`',
      '`--model-a`, `--model-b`, `--judge-model`, `--combine-model`',
      'RHOAI 3.x, OpenShift Pipelines, MLflow, Trusted Profile Analyzer, MaaS',
    ],
    flow: 'full',
  },
  {
    id: 17,
    slug: 'next-steps',
    short: 'Next',
    title: 'What comes next',
    subtitle: 'Two agents and a judge run today. This is what is still to come.',
    category: 'next',
    description:
      'Today both candidates and the judge run the same model. Next: make them genuinely different, and measure whether that is better.',
    bullets: [
      'Candidate B on a different model, then a different harness',
      'A judge that shares no model with either candidate',
      'EvalHub scoring each candidate across runs',
      'OpenShell sandboxes, NeMo Guardrails on every prompt',
      'Developer Hub as the front door, a real Lightwell webhook',
    ],
    image: 'architecture-m2-wide.png',
    layout: 'stacked',
  },
];
