import { motion, useReducedMotion } from 'framer-motion';
import type { Phase } from '../types';

/**
 * The remediation sequence from docs/orchestration.md, drawn as SVG so it is
 * editable in review and exportable for the D2 slide template.
 *
 *   claim -> analyse -> [remediable?] -> baseline -> [green?] -> demonstrate
 *         (retry x1) -> patch+verify (retry x1) -> deliver
 *
 * No sbom phase: the application's GitHub Action regenerates the SBOM on the
 * pull request, so the pipeline no longer does.
 *
 * Two modes:
 *   'strip' - one row, lit up to the current phase. Sits on every step page so
 *             the audience always knows what has already happened.
 *   'full'  - adds the gates with their terminal outcomes, the retry bounds, and
 *             the Milestone 2 overlay (Agent B and the judge) in dashed cyan.
 */

interface PhaseDef {
  id: Phase;
  label: string;
  /** false = a plain command, no model involved (docs/adr/0005). */
  agent: boolean;
}

const PHASES: PhaseDef[] = [
  { id: 'claim', label: 'claim', agent: false },
  { id: 'analyse', label: 'analyse', agent: true },
  { id: 'baseline', label: 'baseline', agent: false },
  { id: 'demonstrate', label: 'demonstrate', agent: true },
  { id: 'patch-verify', label: 'patch + verify', agent: true },
  { id: 'deliver', label: 'deliver', agent: true },
];

const NODE_W = 138;
const NODE_H = 38;
const GAP = 18;
/** Centres the six phases in the 1120-wide viewBox. */
const X0 = 101;
/** patch + verify. Agent B in the Milestone 2 overlay hangs above it. */
const PATCH_I = 4;
/** Phases with retries: 1 in the Pipeline. patch + verify is the bounded
 *  retry proper; demonstrate retries only when the output cap refused a reply
 *  on an untouched checkout (docs/orchestration.md). */
const RETRIES = [3, PATCH_I];

const nodeX = (i: number) => X0 + i * (NODE_W + GAP);
/** Gates sit on the connector after analyse (1) and after baseline (2). */
const gateX = (afterIndex: number) => nodeX(afterIndex) + NODE_W + GAP / 2;

interface Props {
  mode: 'strip' | 'full';
  /** Lights this phase and fills everything before it. */
  active?: Phase;
  /** Hex, inherited from the stage category. */
  accent: string;
  darkMode: boolean;
}

export function PipelineFlow({ mode, active, accent, darkMode: d }: Props) {
  const reduce = useReducedMotion();
  const full = mode === 'full';

  const rowY = full ? 110 : 10;
  const cy = rowY + NODE_H / 2;
  /** Retry arcs hang below the row, where nothing else is drawn. */
  const arcBase = rowY + NODE_H;

  const activeIndex = active ? PHASES.findIndex((p) => p.id === active) : -1;
  /** No active phase means this is the overview: every phase reads as defined
   *  rather than as not-yet-reached. */
  const overview = activeIndex < 0;

  const hairline = d ? '#1e293b' : '#cbd5e1';
  const connectorIdle = overview ? (d ? '#475569' : '#94a3b8') : hairline;
  const nodeStrokeIdle = overview ? (d ? '#334155' : '#94a3b8') : hairline;
  const dim = d ? '#64748b' : '#94a3b8';
  const neutralText = d ? '#cbd5e1' : '#334155';
  const inkText = d ? '#060a13' : '#ffffff';

  const state = (i: number) =>
    overview ? 'neutral' : i < activeIndex ? 'done' : i === activeIndex ? 'active' : 'idle';

  return (
    <svg
      viewBox={full ? '0 0 1120 300' : '0 0 1120 84'}
      width="100%"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={
        active
          ? `Remediation pipeline, currently at ${active}`
          : 'The remediation pipeline: claim, analyse, baseline, demonstrate, patch and verify, deliver'
      }
    >
      <defs>
        <marker id="pf-a" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" fill={connectorIdle} />
        </marker>
        <marker id="pf-a-hair" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" fill={hairline} />
        </marker>
        <marker id="pf-a-acc" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" fill={accent} />
        </marker>
        <marker id="pf-a-m2" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" fill="#22d3ee" />
        </marker>
        <marker id="pf-a-ok" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" fill="#34d399" />
        </marker>
      </defs>

      {/* ---- Milestone 2 overlay (full only) ------------------------------ */}
      {full && (
        <g>
          <text x={nodeX(PATCH_I)} y={16} fontSize="10.5" fill="#22d3ee" fontWeight="600">
            Milestone 2
          </text>

          <rect x={nodeX(PATCH_I)} y={26} width={NODE_W} height={32} rx="7"
            fill="none" stroke="#22d3ee" strokeWidth="1.2" strokeDasharray="4 3" />
          <text x={nodeX(PATCH_I) + NODE_W / 2} y={46} fontSize="11" fill="#22d3ee" textAnchor="middle" className="mono">
            agent B
          </text>
          <path d={`M${nodeX(PATCH_I) + NODE_W / 2},58 L${nodeX(PATCH_I) + NODE_W / 2},${rowY - 6}`}
            stroke="#22d3ee" strokeWidth="1.2" strokeDasharray="4 3" markerEnd="url(#pf-a-m2)" />

          <rect x={nodeX(5) - 10} y={26} width={NODE_W + 20} height={32} rx="7"
            fill="none" stroke="#22d3ee" strokeWidth="1.2" strokeDasharray="4 3" />
          <text x={nodeX(5) + NODE_W / 2} y={46} fontSize="11" fill="#22d3ee" textAnchor="middle" className="mono">
            llm-as-a-judge
          </text>
          <path d={`M${nodeX(5) + NODE_W / 2},58 L${nodeX(5) + NODE_W / 2},${rowY - 6}`}
            stroke="#22d3ee" strokeWidth="1.2" strokeDasharray="4 3" markerEnd="url(#pf-a-m2)" />
        </g>
      )}

      {/* ---- Connectors --------------------------------------------------- */}
      {PHASES.slice(0, -1).map((_, i) => {
        const lit = !overview && activeIndex > i;
        return (
          <path
            key={`c-${i}`}
            d={`M${nodeX(i) + NODE_W},${cy} L${nodeX(i + 1) - 2},${cy}`}
            stroke={lit ? accent : connectorIdle}
            strokeWidth={lit ? 1.8 : 1.3}
            markerEnd={lit ? 'url(#pf-a-acc)' : 'url(#pf-a)'}
          />
        );
      })}

      {/* ---- Retry arcs, each hanging below its phase ---------------------
              The label sits under the arc, not beside it: beside, the
              demonstrate label would run into the patch + verify arc. */}
      {RETRIES.map((i) => {
        const lit = !overview && activeIndex >= i;
        return (
          <g key={`r-${i}`}>
            <path
              d={`M${nodeX(i) + NODE_W - 16},${arcBase} C${nodeX(i) + NODE_W - 16},${arcBase + 26} ${nodeX(i) + 16},${arcBase + 26} ${nodeX(i) + 16},${arcBase + 3}`}
              fill="none"
              stroke={lit ? accent : connectorIdle}
              strokeWidth="1.3"
              markerEnd={lit ? 'url(#pf-a-acc)' : 'url(#pf-a)'}
            />
            <text x={nodeX(i) + NODE_W / 2} y={arcBase + 32} fontSize="9.5" fill={dim} textAnchor="middle" className="mono">
              retry &times;1
            </text>
          </g>
        );
      })}

      {/* ---- Gates -------------------------------------------------------- */}
      {[
        { after: 1, label: 'remediable?', no: ['not reachable —', 'nothing to change'], boxY: 196 },
        { after: 2, label: 'green?', no: ['baseline red —', 'run fails untouched'], boxY: 244 },
      ].map((gate) => {
        const gx = gateX(gate.after);
        const lit = !overview && activeIndex > gate.after;
        return (
          <g key={gate.label}>
            <path
              d={`M${gx},${cy - 6} L${gx + 6},${cy} L${gx},${cy + 6} L${gx - 6},${cy} z`}
              fill={d ? '#060a13' : '#ffffff'}
              stroke={lit ? accent : connectorIdle}
              strokeWidth="1.3"
            />
            {full && (
              <>
                <text x={gx} y={rowY + NODE_H + 22} fontSize="10" fill={dim} textAnchor="middle" className="mono">
                  {gate.label}
                </text>
                <path d={`M${gx},${rowY + NODE_H + 30} L${gx},${gate.boxY - 4}`}
                  stroke={hairline} strokeWidth="1.1" strokeDasharray="3 3" markerEnd="url(#pf-a-hair)" />
                <text x={gx + 9} y={gate.boxY - 9} fontSize="9.5" fill={dim} className="mono">no</text>
                <rect x={gx - 86} y={gate.boxY} width="172" height="36" rx="6" fill="none" stroke={hairline} strokeWidth="1.1" />
                <text x={gx} y={gate.boxY + 15} fontSize="10" fill={dim} textAnchor="middle">{gate.no[0]}</text>
                <text x={gx} y={gate.boxY + 28} fontSize="10" fill={dim} textAnchor="middle">{gate.no[1]}</text>
              </>
            )}
          </g>
        );
      })}

      {/* ---- What a delivered run ends in (full only) --------------------- */}
      {full && (
        <g>
          <path d={`M${nodeX(5) + NODE_W / 2},${arcBase} L${nodeX(5) + NODE_W / 2},192`}
            stroke="#34d399" strokeWidth="1.2" markerEnd="url(#pf-a-ok)" />
          <rect x={nodeX(5) + NODE_W / 2 - 86} y={196} width="172" height="36" rx="6"
            fill="none" stroke="#34d399" strokeWidth="1.1" opacity="0.75" />
          <text x={nodeX(5) + NODE_W / 2} y={211} fontSize="10" fill="#34d399" textAnchor="middle">pull request opened,</text>
          <text x={nodeX(5) + NODE_W / 2} y={224} fontSize="10" fill="#34d399" textAnchor="middle">run succeeds</text>
        </g>
      )}

      {/* ---- Phase nodes -------------------------------------------------- */}
      {PHASES.map((p, i) => {
        const s = state(i);
        const fill = s === 'active' ? accent : s === 'done' ? `${accent}26` : d ? '#0d1424' : '#ffffff';
        const stroke = s === 'active' || s === 'done' ? accent : nodeStrokeIdle;
        const text =
          s === 'active' ? inkText : s === 'done' ? accent : s === 'neutral' ? neutralText : dim;

        return (
          <g key={p.id}>
            <motion.rect
              x={nodeX(i)} y={rowY} width={NODE_W} height={NODE_H} rx="8"
              fill={fill} stroke={stroke} strokeWidth={s === 'active' ? 1.8 : 1.2}
              animate={s === 'active' && !reduce ? { opacity: [1, 0.76, 1] } : { opacity: 1 }}
              transition={s === 'active' && !reduce ? { repeat: Infinity, duration: 2.4, ease: 'easeInOut' } : {}}
            />
            {/* Filled dot = a model runs here. Ring = a plain command. */}
            {p.agent ? (
              <circle cx={nodeX(i) + 15} cy={cy} r="3.4" fill={text} />
            ) : (
              <circle cx={nodeX(i) + 15} cy={cy} r="3.4" fill="none" stroke={text} strokeWidth="1.2" />
            )}
            <text x={nodeX(i) + 26} y={cy + 4} fontSize="11.5" fill={text}
              fontWeight={s === 'active' ? 600 : 500} className="mono">
              {p.label}
            </text>
          </g>
        );
      })}

      {/* ---- Legend (full only — the step pages come after the sequence page,
              where this is already explained) ------------------------------ */}
      {full && (
      <g transform={`translate(${X0}, 292)`} fontSize="10" fill={dim}>
        <circle cx="4" cy="-4" r="3.4" fill={dim} />
        <text x="14" y="0">an agent decides here</text>
        <circle cx="152" cy="-4" r="3.4" fill="none" stroke={dim} strokeWidth="1.2" />
        <text x="162" y="0">a plain command</text>
        <path d="M284,-7 L290,-4 L284,-1 L278,-4 z" fill="none" stroke={dim} strokeWidth="1.1" />
        <text x="298" y="0">gate on the previous phase&apos;s result</text>
      </g>
      )}
    </svg>
  );
}
