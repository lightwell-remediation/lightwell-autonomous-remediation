import { motion } from 'framer-motion';
import type { Verdict, VerificationState } from '../types';

interface Props {
  verdict: Verdict;
  darkMode: boolean;
}

/** Rose and emerald are a failing and a passing test, and nothing else:
 *  `verified` is a suite that passed, `regression` one that broke. */
function stateClass(s: VerificationState, d: boolean): string {
  if (s === 'verified') return d ? 'text-emerald-400' : 'text-emerald-600';
  if (s === 'regression') return d ? 'text-rose-400' : 'text-rose-600';
  return d ? 'text-slate-400' : 'text-slate-500';
}

/** A judgement from a real run, as its pull request records it: the
 *  candidates, what each reached, the verdict, and the judge's own words. */
export function VerdictCard({ verdict: v, darkMode: d }: Props) {
  const muted = d ? 'text-slate-500' : 'text-slate-400';
  const strong = d ? 'text-slate-100' : 'text-slate-800';
  const body = d ? 'text-slate-300' : 'text-slate-600';
  const rule = d ? 'border-slate-800' : 'border-slate-200';

  return (
    <motion.div
      className={`panel px-5 py-4 ${d ? '' : 'bg-slate-50 border-slate-200'}`}
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35 }}
    >
      <div className={`text-[11px] mb-2 ${muted}`}>
        PipelineRun <span className="mono">{v.run}</span>
      </div>

      <table className="w-full border-collapse">
        <thead>
          <tr className={`text-[11px] ${muted}`}>
            <th className="pb-1.5 pr-3 text-left font-normal">candidate</th>
            <th className="pb-1.5 pr-3 text-left font-normal">what it did</th>
            <th className="pb-1.5 pr-3 text-left font-normal">verification</th>
            <th className="pb-1.5 text-right font-normal">delivered</th>
          </tr>
        </thead>
        <tbody>
          {v.candidates.map((c, i) => (
            <motion.tr
              key={c.name}
              className={`border-t ${rule}`}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3, delay: 0.15 + i * 0.12 }}
            >
              <td className={`py-2 pr-3 mono text-[16px] font-semibold ${strong}`}>{c.name}</td>
              <td className={`py-2 pr-3 text-[14px] leading-snug ${body}`}>{c.summary}</td>
              <td className={`py-2 pr-3 mono text-[15px] ${stateClass(c.verification, d)}`}>{c.verification}</td>
              <td className={`py-2 text-right mono text-[15px] ${c.delivered ? strong : muted}`}>
                {c.delivered ? 'yes' : 'no'}
              </td>
            </motion.tr>
          ))}
        </tbody>
      </table>

      <motion.div
        className={`mt-3 pt-3 border-t ${rule}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.4, delay: 0.5 }}
      >
        <div className="flex items-baseline gap-3 mb-2">
          <span className={`text-[11px] ${muted}`}>verdict</span>
          <span className={`mono text-[18px] font-semibold ${strong}`}>{v.verdict}</span>
          <span className={`text-[12px] ${muted}`}>
            judge <span className="mono">{v.judgeModel}</span>
            {v.judgeCost && <> · <span className="mono">{v.judgeCost}</span></>}
          </span>
        </div>
        <blockquote className={`border-l-2 pl-3 text-[15px] leading-snug italic ${d ? 'border-cyan-400/60' : 'border-cyan-600/60'} ${body}`}>
          {v.rationale}
        </blockquote>
        {v.pullRequest && (
          <div className={`mt-2 text-[12px] ${muted}`}>
            quoted from <span className="mono">{v.pullRequest}</span>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
