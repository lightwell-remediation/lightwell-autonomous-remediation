import { motion } from 'framer-motion';
import type { RunDurations } from '../types';

interface Props {
  durations: RunDurations;
  darkMode: boolean;
}

/** "4m22s" -> 262. Only the m/s forms the measurements use. */
function toSeconds(value: string): number {
  const m = value.match(/^(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m) throw new Error(`Unparseable duration: ${value}`);
  return Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0);
}

const usd = (n: number) => `~$${n.toFixed(2)}`;

/** The PipelineRun as a table rather than a console screenshot: legible at
 *  1080p, and every value comes from the run. Bars are slate on purpose -
 *  emerald and rose belong to passing and failing tests. */
export function DurationTable({ durations, darkMode: d }: Props) {
  const longest = Math.max(...durations.tasks.map((t) => toSeconds(t.duration)));
  const totalCost = durations.tasks.reduce((a, t) => a + (t.cost ?? 0), 0);
  /** An agent task whose session cost was not recovered: the total would be
   *  a floor, not a total, so it is shown as one. */
  const partial = durations.tasks.some((t) => t.agent && t.cost === undefined);

  const muted = d ? 'text-slate-500' : 'text-slate-400';
  const strong = d ? 'text-slate-100' : 'text-slate-800';
  const rule = d ? 'border-slate-800' : 'border-slate-200';

  return (
    <motion.div
      className={`panel px-5 py-4 ${d ? '' : 'bg-slate-50 border-slate-200'}`}
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35 }}
    >
      {durations.caption && (
        <div className={`text-[13px] mb-2 ${d ? 'text-slate-300' : 'text-slate-600'}`}>{durations.caption}</div>
      )}
      <table className="w-full border-collapse">
        <thead>
          <tr className={`text-[11px] font-normal ${muted}`}>
            <th className="pb-2 text-left font-normal" colSpan={2}>
              PipelineRun <span className="mono">{durations.run}</span>
            </th>
            <th className="pb-2 text-right font-normal">duration</th>
            <th className="pb-2 text-right font-normal whitespace-nowrap">model cost (est.)</th>
          </tr>
        </thead>
        <tbody>
          {durations.tasks.map((t, i) => (
            <tr key={t.task} className={`border-t ${rule}`}>
              <td className="py-[7px] pr-3 w-[170px] whitespace-nowrap">
                <span className="inline-flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      t.agent ? (d ? 'bg-slate-300' : 'bg-slate-600') : `border ${d ? 'border-slate-400' : 'border-slate-500'}`
                    }`}
                    aria-hidden="true"
                  />
                  <span className={`mono text-[16px] ${strong}`}>{t.task}</span>
                </span>
              </td>
              <td className="py-[7px] pr-4">
                <div className="flex items-center gap-3">
                  <motion.div
                    className={`h-2.5 rounded-sm ${d ? 'bg-slate-500' : 'bg-slate-400'}`}
                    initial={{ width: 0 }}
                    animate={{ width: `${(toSeconds(t.duration) / longest) * 100}%` }}
                    transition={{ duration: 0.6, delay: 0.15 + i * 0.06, ease: 'easeOut' }}
                  />
                  {t.note && <span className={`text-[13px] whitespace-nowrap ${muted}`}>{t.note}</span>}
                </div>
              </td>
              <td className={`py-[7px] text-right mono text-[16px] w-[72px] ${strong}`}>{t.duration}</td>
              <td className={`py-[7px] text-right mono text-[16px] w-[92px] ${t.cost ? strong : muted}`}>
                {t.cost ? usd(t.cost) : '-'}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={`border-t-2 ${rule}`}>
            <td className={`pt-2.5 text-[14px] ${muted}`} colSpan={2}>end to end</td>
            <td className={`pt-2.5 text-right mono text-[16px] font-medium ${strong}`}>{durations.wallClock}</td>
            <td className={`pt-2.5 text-right mono text-[16px] font-medium ${totalCost ? strong : muted}`}>
              {totalCost ? `${partial ? '≥ ' : ''}${usd(totalCost)}` : '-'}
            </td>
          </tr>
        </tfoot>
      </table>
      <p className={`mt-3 text-[12px] ${muted}`}>
        Model costs are estimates at list price, as each agent session reports them. Plain commands use no model.
        {partial && ' A dash on an agent task is a session whose cost was not recovered; the total is then a floor.'}
      </p>
    </motion.div>
  );
}
