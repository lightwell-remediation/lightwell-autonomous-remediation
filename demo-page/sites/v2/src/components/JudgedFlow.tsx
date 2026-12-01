import { motion, useReducedMotion } from 'framer-motion';
import type { Phase } from '../types';

/**
 * The dual-agent run, remediate-judged, drawn as SVG
 * (docs/dual-agent-run.md in lightwell-autonomous-remediation).
 *
 * Three modes:
 *   'strip' - the parent's tasks in one row, lit up to the current one. Sits
 *             on every step page so the audience knows where the run is.
 *   'full'  - the whole run: one baseline, two candidate lanes in parallel,
 *             the judge and its three exits, the combination and settle.
 *   'lanes' - inside the two candidate runs, from the parent's base to the
 *             handoff.
 *
 * A filled dot means an agent decides there; a ring means a plain command
 * (ADR-0005). Emerald is kept for the delivered pull request, as in v1.
 */

interface Step {
  id: Phase;
  label: string;
  agent: boolean;
}

const STEPS: Step[] = [
  { id: 'claim', label: 'claim', agent: false },
  { id: 'checkout', label: 'checkout', agent: false },
  { id: 'baseline', label: 'baseline', agent: false },
  { id: 'candidates', label: 'a ‖ b', agent: true },
  { id: 'collect', label: 'collect', agent: false },
  { id: 'judge', label: 'judge', agent: true },
  { id: 'adopt', label: 'adopt', agent: false },
  { id: 'sbom', label: 'sbom', agent: false },
  { id: 'deliver', label: 'deliver', agent: true },
];

interface Props {
  mode: 'strip' | 'full' | 'lanes';
  /** Lights this parent task and fills everything before it (strip only). */
  active?: Phase;
  /** Hex, inherited from the stage category. */
  accent: string;
  darkMode: boolean;
}

interface Palette {
  hair: string;
  idle: string;
  node: string;
  nodeStroke: string;
  dim: string;
  text: string;
  ink: string;
  bg: string;
}

function palette(d: boolean, overview: boolean): Palette {
  return {
    hair: d ? '#1e293b' : '#cbd5e1',
    idle: overview ? (d ? '#475569' : '#94a3b8') : d ? '#1e293b' : '#cbd5e1',
    node: d ? '#0d1424' : '#ffffff',
    nodeStroke: overview ? (d ? '#334155' : '#94a3b8') : d ? '#1e293b' : '#cbd5e1',
    dim: d ? '#64748b' : '#94a3b8',
    text: d ? '#cbd5e1' : '#334155',
    ink: d ? '#060a13' : '#ffffff',
    bg: d ? '#060a13' : '#ffffff',
  };
}

const OK = '#34d399';

/** One task box: rect, a dot or a ring, and a mono label. */
function Box({
  x, y, w, h, label, agent, fill, stroke, color, bold, pulse, size = 11,
}: {
  x: number; y: number; w: number; h: number; label: string; agent: boolean;
  fill: string; stroke: string; color: string; bold?: boolean; pulse?: boolean; size?: number;
}) {
  const reduce = useReducedMotion();
  const cy = y + h / 2;
  return (
    <g>
      <motion.rect
        x={x} y={y} width={w} height={h} rx="7"
        fill={fill} stroke={stroke} strokeWidth={bold ? 1.8 : 1.2}
        animate={pulse && !reduce ? { opacity: [1, 0.76, 1] } : { opacity: 1 }}
        transition={pulse && !reduce ? { repeat: Infinity, duration: 2.4, ease: 'easeInOut' } : {}}
      />
      {agent ? (
        <circle cx={x + 12} cy={cy} r="3.2" fill={color} />
      ) : (
        <circle cx={x + 12} cy={cy} r="3.2" fill="none" stroke={color} strokeWidth="1.2" />
      )}
      <text x={x + 21} y={cy + 4} fontSize={size} fill={color} fontWeight={bold ? 600 : 500} className="mono">
        {label}
      </text>
    </g>
  );
}

function Diamond({ x, y, stroke, bg }: { x: number; y: number; stroke: string; bg: string }) {
  return (
    <path d={`M${x},${y - 6} L${x + 6},${y} L${x},${y + 6} L${x - 6},${y} z`} fill={bg} stroke={stroke} strokeWidth="1.3" />
  );
}

/** A two-line outcome box, the way v1 draws a gate's terminal state. */
function Outcome({
  x, y, w, lines, stroke, color,
}: { x: number; y: number; w: number; lines: string[]; stroke: string; color: string }) {
  const h = 14 + lines.length * 13;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="6" fill="none" stroke={stroke} strokeWidth="1.1" />
      {lines.map((l, i) => (
        <text key={i} x={x + w / 2} y={y + 16 + i * 13} fontSize="10" fill={color} textAnchor="middle">{l}</text>
      ))}
    </g>
  );
}

function Markers({ accent, p }: { accent: string; p: Palette }) {
  const m = (id: string, fill: string) => (
    <marker id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M0,0 L8,4 L0,8 z" fill={fill} />
    </marker>
  );
  return (
    <defs>
      {m('jf-a', p.idle)}
      {m('jf-hair', p.hair)}
      {m('jf-acc', accent)}
      {m('jf-ok', OK)}
    </defs>
  );
}

function Legend({ x, y, p }: { x: number; y: number; p: Palette }) {
  return (
    <g transform={`translate(${x}, ${y})`} fontSize="10" fill={p.dim}>
      <circle cx="4" cy="-4" r="3.2" fill={p.dim} />
      <text x="14" y="0">an agent decides here</text>
      <circle cx="152" cy="-4" r="3.2" fill="none" stroke={p.dim} strokeWidth="1.2" />
      <text x="162" y="0">a plain command</text>
      <path d="M284,-7 L290,-4 L284,-1 L278,-4 z" fill="none" stroke={p.dim} strokeWidth="1.1" />
      <text x="298" y="0">gate on the previous result</text>
      <text x="470" y="0">⇄ one bounded retry</text>
    </g>
  );
}

// ── strip ──────────────────────────────────────────────────────────────────

const S_W = 108;
const S_GAP = 13;
const S_X0 = 22;
const sx = (i: number) => S_X0 + i * (S_W + S_GAP);
/** Gates sit on the connector after these steps: baseline green?, any
 *  candidate verified?, the judge's verdict. */
const STRIP_GATES = [2, 4, 5];

function Strip({ active, accent, d }: { active?: Phase; accent: string; d: boolean }) {
  const activeIndex = active ? STEPS.findIndex((s) => s.id === active) : -1;
  const overview = activeIndex < 0;
  const p = palette(d, overview);
  const y = 10;
  const h = 36;
  const cy = y + h / 2;
  const state = (i: number) =>
    overview ? 'neutral' : i < activeIndex ? 'done' : i === activeIndex ? 'active' : 'idle';

  return (
    <svg viewBox="0 0 1120 58" width="100%" preserveAspectRatio="xMidYMid meet" role="img"
      aria-label={active ? `Dual-agent run, currently at ${active}` : 'The dual-agent run'}>
      <Markers accent={accent} p={p} />
      {STEPS.slice(0, -1).map((_, i) => {
        const lit = !overview && activeIndex > i;
        return (
          <path key={`c-${i}`} d={`M${sx(i) + S_W},${cy} L${sx(i + 1) - 2},${cy}`}
            stroke={lit ? accent : p.idle} strokeWidth={lit ? 1.8 : 1.3}
            markerEnd={lit ? 'url(#jf-acc)' : 'url(#jf-a)'} />
        );
      })}
      {STRIP_GATES.map((g) => (
        <Diamond key={g} x={sx(g) + S_W + S_GAP / 2} y={cy}
          stroke={!overview && activeIndex > g ? accent : p.idle} bg={p.bg} />
      ))}
      {STEPS.map((s, i) => {
        const st = state(i);
        return (
          <Box key={s.id} x={sx(i)} y={y} w={S_W} h={h} label={s.label} agent={s.agent}
            fill={st === 'active' ? accent : st === 'done' ? `${accent}26` : p.node}
            stroke={st === 'active' || st === 'done' ? accent : p.nodeStroke}
            color={st === 'active' ? p.ink : st === 'done' ? accent : st === 'neutral' ? p.text : p.dim}
            bold={st === 'active'} pulse={st === 'active'} size={11.5} />
        );
      })}
    </svg>
  );
}

// ── full ───────────────────────────────────────────────────────────────────

/** Main row. Lanes sit above and below it, between baseline and collect. */
const CY = 190;
const NH = 34;
const LANE_A = 140;
const LANE_B = 240;
const MINI_W = 104;
const MINI_H = 28;
const MINI_X = [322, 434, 546];
const FORK_X = 300;
const MERGE_X = 662;
/** x and width of the main-row boxes. */
const M = {
  claim: [8, 72], checkout: [90, 84], baseline: [184, 84],
  collect: [670, 74], judge: [762, 66], adopt: [848, 66], sbom: [924, 60], deliver: [994, 78],
} as const;
const G = { green: 282, verified: 753, verdict: 838 };

function Full({ accent, d }: { accent: string; d: boolean }) {
  const p = palette(d, true);
  const box = (x: number, w: number, label: string, agent: boolean, y = CY - NH / 2, h = NH, size = 11) => (
    <Box x={x} y={y} w={w} h={h} label={label} agent={agent} fill={p.node} stroke={p.nodeStroke} color={p.text} size={size} />
  );
  const arrow = (dd: string, key?: string, stroke = p.idle, marker = 'url(#jf-a)', dash?: string) => (
    <path key={key} d={dd} fill="none" stroke={stroke} strokeWidth="1.3" markerEnd={marker} strokeDasharray={dash} />
  );
  const main = (k: keyof typeof M, agent: boolean) => box(M[k][0], M[k][1], k, agent);
  const right = (k: keyof typeof M) => M[k][0] + M[k][1];
  const centre = (k: keyof typeof M) => M[k][0] + M[k][1] / 2;
  const lane = (cy: number, name: string) => (
    <g key={name}>
      <text x={FORK_X + 6} y={cy - 18} fontSize="11" fill={accent} fontWeight="600" className="mono">{name}</text>
      {arrow(`M${FORK_X},${cy} L${MINI_X[0] - 2},${cy}`)}
      {['analyse', 'demonstrate', 'patch + verify'].map((l, i) => (
        <g key={l}>
          {box(MINI_X[i], MINI_W, l, true, cy - MINI_H / 2, MINI_H, 9.5)}
          {i < 2 && arrow(`M${MINI_X[i] + MINI_W},${cy} L${MINI_X[i + 1] - 2},${cy}`)}
        </g>
      ))}
      {/* the bounded retry, hanging under patch + verify */}
      {arrow(
        `M${MINI_X[2] + MINI_W - 16},${cy + MINI_H / 2} C${MINI_X[2] + MINI_W - 16},${cy + MINI_H / 2 + 14} ${MINI_X[2] + 16},${cy + MINI_H / 2 + 14} ${MINI_X[2] + 16},${cy + MINI_H / 2 + 2}`
      )}
      <path d={`M${MINI_X[2] + MINI_W},${cy} L${MERGE_X},${cy} L${MERGE_X},${CY}`} fill="none" stroke={p.idle} strokeWidth="1.3" />
    </g>
  );

  return (
    <svg viewBox="0 86 1120 296" width="100%" preserveAspectRatio="xMidYMid meet" role="img"
      aria-label="The dual-agent run: claim, checkout and baseline once; two candidates in parallel; collect; the judge, which selects, asks for a combination or rejects; adopt, sbom and deliver one pull request">
      <Markers accent={accent} p={p} />

      {/* the two child runs */}
      <rect x={FORK_X - 8} y={108} width={MERGE_X - FORK_X + 2} height={164} rx="10" fill="none" stroke={accent} strokeWidth="1.1" strokeDasharray="4 3" opacity="0.7" />
      <text x={FORK_X - 4} y={101} fontSize="10" fill={accent} className="mono">two child PipelineRuns, in parallel</text>
      {lane(LANE_A, '‹run›-a')}
      {lane(LANE_B, '‹run›-b')}

      {/* main row */}
      {main('claim', false)}
      {arrow(`M${right('claim')},${CY} L${M.checkout[0] - 2},${CY}`)}
      {main('checkout', false)}
      {arrow(`M${right('checkout')},${CY} L${M.baseline[0] - 2},${CY}`)}
      {main('baseline', false)}
      {arrow(`M${right('baseline')},${CY} L${G.green - 8},${CY}`)}
      <Diamond x={G.green} y={CY} stroke={p.idle} bg={p.bg} />
      <path d={`M${G.green + 6},${CY} L${FORK_X},${CY} M${FORK_X},${LANE_A} L${FORK_X},${LANE_B}`} stroke={p.idle} strokeWidth="1.3" fill="none" />
      {arrow(`M${MERGE_X},${CY} L${M.collect[0] - 2},${CY}`)}
      {main('collect', false)}
      {arrow(`M${right('collect')},${CY} L${G.verified - 8},${CY}`)}
      <Diamond x={G.verified} y={CY} stroke={p.idle} bg={p.bg} />
      {arrow(`M${G.verified + 6},${CY} L${M.judge[0] - 2},${CY}`)}
      {main('judge', true)}
      {arrow(`M${right('judge')},${CY} L${G.verdict - 8},${CY}`)}
      <Diamond x={G.verdict} y={CY} stroke={accent} bg={p.bg} />
      {arrow(`M${G.verdict + 6},${CY} L${M.adopt[0] - 2},${CY}`, 'sel', accent, 'url(#jf-acc)')}
      <text x={M.adopt[0] + 2} y={CY - NH / 2 - 6} fontSize="9.5" fill={accent} className="mono">selected</text>
      {main('adopt', false)}
      {arrow(`M${right('adopt')},${CY} L${M.sbom[0] - 2},${CY}`)}
      {main('sbom', false)}
      {arrow(`M${right('sbom')},${CY} L${M.deliver[0] - 2},${CY}`)}
      {main('deliver', true)}

      {/* baseline gate */}
      <text x={G.green - 8} y={CY + 26} fontSize="10" fill={p.dim} textAnchor="end" className="mono">green?</text>
      {arrow(`M${G.green},${CY + 36} L${G.green},296`, 'g1', p.hair, 'url(#jf-hair)', '3 3')}
      <Outcome x={G.green - 72} y={300} w={144} lines={['red: no candidate', 'started, run fails']} stroke={p.hair} color={p.dim} />

      {/* collect gate */}
      <text x={G.verified} y={CY + 30} fontSize="10" fill={p.dim} textAnchor="middle" className="mono">verified?</text>
      {arrow(`M${G.verified},${CY + 36} L${G.verified},240 L706,240 L706,296`, 'g2', p.hair, 'url(#jf-hair)', '3 3')}
      <Outcome x={636} y={300} w={140} lines={['none: run fails', 'no-action: succeeds']} stroke={p.hair} color={p.dim} />

      {/* the judge's other two exits */}
      {arrow(`M${G.verdict},${CY - 6} L${G.verdict},146`, 'rej', p.hair, 'url(#jf-hair)', '3 3')}
      <text x={G.verdict - 5} y={162} fontSize="9.5" fill={p.dim} textAnchor="end" className="mono">rejected</text>
      <Outcome x={G.verdict - 70} y={104} w={140} lines={['no pull request,', 'run fails']} stroke={p.hair} color={p.dim} />

      {arrow(`M${G.verdict},${CY + 6} L${G.verdict},284`, 'comb', accent, 'url(#jf-acc)')}
      <text x={G.verdict - 5} y={CY + 46} fontSize="9.5" fill={accent} textAnchor="end" className="mono">combine</text>
      <rect x={790} y={288} width={160} height={40} rx="7" fill={p.node} stroke={accent} strokeWidth="1.2" />
      <text x={870} y={304} fontSize="10.5" fill={accent} textAnchor="middle" className="mono">‹run›-c</text>
      <text x={870} y={319} fontSize="9.5" fill={p.text} textAnchor="middle">base + take, patch ⇄ verify</text>
      {arrow(`M950,308 L963,308`)}
      <Box x={965} y={292} w={110} h={32} label="settle" agent={false} fill={p.node} stroke={p.nodeStroke} color={p.text} size={10.5} />
      <text x={1020} y={340} fontSize="9" fill={p.dim} textAnchor="middle">c if verified, else fallback</text>
      {arrow(`M1020,292 L1020,252 L${centre('adopt')},252 L${centre('adopt')},${CY + NH / 2 + 2}`)}

      {/* what a delivered run ends in */}
      {arrow(`M${centre('deliver')},${CY - NH / 2} L${centre('deliver')},146`, 'pr', OK, 'url(#jf-ok)')}
      <rect x={centre('deliver') - 58} y={104} width={116} height={40} rx="6" fill="none" stroke={OK} strokeWidth="1.1" opacity="0.8" />
      <text x={centre('deliver')} y={120} fontSize="10" fill={OK} textAnchor="middle">one pull request,</text>
      <text x={centre('deliver')} y={134} fontSize="10" fill={OK} textAnchor="middle">with the judgement</text>

      <Legend x={10} y={372} p={p} />
    </svg>
  );
}

// ── lanes ──────────────────────────────────────────────────────────────────

const L_STEPS: { label: string; agent: boolean }[] = [
  { label: 'seed', agent: false },
  { label: 'analyse', agent: true },
  { label: 'demonstrate', agent: true },
  { label: 'patch + verify', agent: true },
  { label: 'export', agent: false },
];
const L_W = 122;
const L_GAP = 16;
const L_X0 = 214;
const lx = (i: number) => L_X0 + i * (L_W + L_GAP);

function Lanes({ accent, d }: { accent: string; d: boolean }) {
  const p = palette(d, true);
  const rows = [
    { name: '‹run›-a', cy: 74 },
    { name: '‹run›-b', cy: 184 },
  ];
  const mid = 129;
  const arrow = (dd: string, key: string) => (
    <path key={key} d={dd} fill="none" stroke={p.idle} strokeWidth="1.3" markerEnd="url(#jf-a)" />
  );
  return (
    <svg viewBox="0 0 1120 262" width="100%" preserveAspectRatio="xMidYMid meet" role="img"
      aria-label="Inside the two candidate runs: seed from the parent's base, analyse, demonstrate, patch and verify with one retry, export to the handoff">
      <Markers accent={accent} p={p} />

      <rect x={10} y={mid - 30} width={160} height={60} rx="8" fill="none" stroke={p.nodeStroke} strokeWidth="1.2" />
      <text x={90} y={mid - 8} fontSize="10.5" fill={p.text} textAnchor="middle" className="mono">parent's base</text>
      <text x={90} y={mid + 8} fontSize="9.5" fill={p.dim} textAnchor="middle">one checkout,</text>
      <text x={90} y={mid + 21} fontSize="9.5" fill={p.dim} textAnchor="middle">one green baseline</text>

      {rows.map((r) => (
        <g key={r.name}>
          <text x={L_X0} y={r.cy - 26} fontSize="11" fill={accent} fontWeight="600" className="mono">{r.name}</text>
          {arrow(`M170,${mid} L190,${mid} L190,${r.cy} L${L_X0 - 2},${r.cy}`, `in-${r.name}`)}
          {L_STEPS.map((s, i) => (
            <g key={s.label}>
              <Box x={lx(i)} y={r.cy - 17} w={L_W} h={34} label={s.label} agent={s.agent}
                fill={p.node} stroke={p.nodeStroke} color={p.text} size={11} />
              {i < L_STEPS.length - 1 && arrow(`M${lx(i) + L_W},${r.cy} L${lx(i + 1) - 2},${r.cy}`, `c-${r.name}-${i}`)}
            </g>
          ))}
          {arrow(
            `M${lx(3) + L_W - 16},${r.cy + 17} C${lx(3) + L_W - 16},${r.cy + 38} ${lx(3) + 16},${r.cy + 38} ${lx(3) + 16},${r.cy + 20}`,
            `retry-${r.name}`
          )}
          {arrow(`M${lx(4) + L_W},${r.cy} L924,${r.cy} L924,${mid} L948,${mid}`, `out-${r.name}`)}
        </g>
      ))}

      <rect x={950} y={mid - 30} width={160} height={60} rx="8" fill="none" stroke={accent} strokeWidth="1.2" />
      <text x={1030} y={mid - 8} fontSize="10.5" fill={accent} textAnchor="middle" className="mono">handoff</text>
      <text x={1030} y={mid + 8} fontSize="9.5" fill={p.dim} textAnchor="middle">documents + diff,</text>
      <text x={1030} y={mid + 21} fontSize="9.5" fill={p.dim} textAnchor="middle">verified or not</text>

      <Legend x={10} y={254} p={p} />
    </svg>
  );
}

export function JudgedFlow({ mode, active, accent, darkMode }: Props) {
  if (mode === 'strip') return <Strip active={active} accent={accent} d={darkMode} />;
  if (mode === 'lanes') return <Lanes accent={accent} d={darkMode} />;
  return <Full accent={accent} d={darkMode} />;
}
