/** The four narrative categories. Each one owns a colour, and the page
 *  timeline groups by it. */
export type Category = 'problem' | 'future' | 'now' | 'next';

/** The parent Pipeline's tasks, remediate-judged, in order — the row the
 *  step pages light up. `candidates` stands for the two child runs. The
 *  finally tasks (outcome, trace, cleanup) are not steps the audience needs. */
export type Phase =
  | 'claim'
  | 'checkout'
  | 'baseline'
  | 'candidates'
  | 'collect'
  | 'judge'
  | 'adopt'
  | 'sbom'
  | 'deliver';

export interface Metric {
  label: string;
  /** Rendered in mono — these are machine values, with units. */
  value: string;
}

export interface TaskDuration {
  /** Same label the pipeline diagram uses. */
  task: string;
  /** Filled dot or ring, as in the flow diagram. */
  agent: boolean;
  duration: string;
  /** USD, as the agent session reported it. Omit for a plain command, or
   *  where the session's cost was not recovered — never estimate one. */
  cost?: number;
  note?: string;
}

/** One PipelineRun, task by task. Totals are computed from these. */
export interface RunDurations {
  run: string;
  /** One line above the table: which run this is and what it showed. */
  caption?: string;
  tasks: TaskDuration[];
  wallClock: string;
}

export type VerificationState = 'verified' | 'regression' | 'cannot-verify' | 'not reached';

export interface CandidateResult {
  name: string;
  model: string;
  verification: VerificationState;
  delivered: boolean;
  /** One line: what this candidate did. */
  summary: string;
}

/** A judgement from a real run, drawn from its pull request. */
export interface Verdict {
  run: string;
  verdict: 'selected' | 'combine' | 'rejected';
  candidates: CandidateResult[];
  /** The judge's rationale, quoted from the pull request, trimmed — never
   *  reworded. */
  rationale: string;
  judgeModel: string;
  judgeCost?: string;
  /** owner/repo#n, rendered in mono. */
  pullRequest?: string;
}

/** A plain table in the image column: header row, then rows. Backticks render
 *  in mono, as in the panel. */
export interface Comparison {
  columns: string[];
  rows: string[][];
}

export interface StageDefinition {
  id: number;
  slug: string;
  title: string;
  /** Short label for the page timeline. Keep it to one or two words: v2 has
   *  more pages than v1, so the dots are closer together. */
  short: string;
  subtitle: string;
  /** One line of narration, shown in italic under the subtitle. Optional. */
  story?: string;
  category: Category;
  description: string;
  bullets: string[];
  /** Filename in public/. Omit and the diagram or a data block carries the page. */
  image?: string;
  /** Optional second image under the first. */
  image2?: string;
  /** Per-task tables in the image column, one per run, instead of a screenshot. */
  runs?: RunDurations[];
  /** A real judgement, drawn from data. */
  verdict?: Verdict;
  /** A plain table in the image column. */
  comparison?: Comparison;
  /** Lights this parent task on the strip. */
  phase?: Phase;
  /** 'strip' = the parent's tasks in one row, above the content.
   *  'full'  = the whole dual-agent run: candidates, judge and its exits.
   *  'lanes' = inside the two candidate runs. */
  flow?: 'strip' | 'full' | 'lanes';
  /** Measured values. Everything here must be traceable to MEASUREMENTS.md. */
  metrics?: Metric[];
  /** What is still to come at this step. Always rendered cyan, never blended
   *  into what runs today. */
  next?: string;
  /** 'side' (default) = image left, panel right. 'stacked' = full-width
   *  block, panel below in two columns. */
  layout?: 'side' | 'stacked';
}
