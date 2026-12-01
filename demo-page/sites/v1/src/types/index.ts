/** The four narrative categories from docs/demo-narrative.md. Each one owns a
 *  colour, and the page timeline groups by it. */
export type Category = 'problem' | 'future' | 'now' | 'next';

/** The Tekton phases from docs/orchestration.md, in order. `outcome` is the
 *  `finally` task and is not a step the audience needs to see. */
export type Phase =
  | 'claim'
  | 'analyse'
  | 'baseline'
  | 'demonstrate'
  | 'patch-verify'
  | 'sbom'
  | 'deliver';

export interface Metric {
  label: string;
  /** Rendered in mono — these are machine values, with units. */
  value: string;
}

export interface TaskDuration {
  /** Same label the pipeline strip uses, so the table reads like the run the
   *  audience has just watched. */
  task: string;
  /** Filled dot or ring, as in the flow diagram. */
  agent: boolean;
  duration: string;
  /** USD, as the agent session reported it. Omit for a plain command. An
   *  estimate at list price, not what the model serving bills. */
  cost?: number;
  note?: string;
}

/** One PipelineRun, task by task. The totals are computed from these, not
 *  written by hand. */
export interface RunDurations {
  run: string;
  tasks: TaskDuration[];
  wallClock: string;
}

/** The same SBOM scanned before and after the remediation. */
export interface VulnDelta {
  cve: string;
  /** How the scanner reports that one CVE in each inventory. */
  beforeState: string;
  afterState: string;
  /** Filenames in public/: the scanner's own summary of each inventory. */
  beforeImage: string;
  afterImage: string;
}

export interface StageDefinition {
  id: number;
  slug: string;
  title: string;
  /** Short label for the page timeline. The pipeline phases use their task
   *  name here, so the timeline and the flow diagram read the same. */
  short: string;
  subtitle: string;
  /** One line of narration, shown in italic under the subtitle. Optional. */
  story?: string;
  category: Category;
  description: string;
  bullets: string[];
  /** Filename in public/. Omit and the flow diagram carries the page. */
  image?: string;
  /** Optional second image under the first. */
  image2?: string;
  /** A per-task table in the image column, instead of a screenshot. */
  durations?: RunDurations;
  /** Before and after scanner summaries side by side in the image column. */
  vulnDelta?: VulnDelta;
  /** Lights this phase in the pipeline diagram. */
  phase?: Phase;
  /** 'strip' = the compact run of phases above the screenshot.
   *  'full'  = the whole sequence with gates, retry and the Milestone 2 overlay. */
  flow?: 'strip' | 'full';
  /** Measured values. Everything here must be traceable to docs/measurements/. */
  metrics?: Metric[];
  /** What Milestone 2 adds at this step. Always rendered as "next", never
   *  blended into what runs today. */
  milestone2?: string;
  /** 'side' (default) = image left, panel right. 'stacked' = full-width image,
   *  panel below in two columns. */
  layout?: 'side' | 'stacked';
  /** Seconds this page holds during autoplay. The sum across all pages is the
   *  video length — keep it at 300. */
  autoplaySeconds: number;
}
