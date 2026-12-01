import { motion } from 'framer-motion';
import type { Comparison } from '../types';

interface Props {
  comparison: Comparison;
  darkMode: boolean;
}

/** Backticks render in mono, as in the explanation panel. */
function inline(text: string, d: boolean) {
  return text.split('`').map((seg, i) =>
    i % 2 === 1 ? (
      <code key={i} className={`mono text-[0.92em] ${d ? 'text-slate-100' : 'text-slate-800'}`}>{seg}</code>
    ) : (
      <span key={i}>{seg}</span>
    )
  );
}

/** A plain comparison, first column as row labels. */
export function ComparisonTable({ comparison: c, darkMode: d }: Props) {
  const muted = d ? 'text-slate-500' : 'text-slate-400';
  const label = d ? 'text-slate-400' : 'text-slate-500';
  const body = d ? 'text-slate-200' : 'text-slate-700';
  const rule = d ? 'border-slate-800' : 'border-slate-200';

  return (
    <motion.div
      className={`panel px-5 py-3 ${d ? '' : 'bg-slate-50 border-slate-200'}`}
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35 }}
    >
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {c.columns.map((col, i) => (
              <th key={i} className={`pb-2 text-left text-[13px] font-semibold ${i === 0 ? muted : body}`}>
                {inline(col, d)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {c.rows.map((row, r) => (
            <motion.tr
              key={r}
              className={`border-t ${rule}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.25, delay: 0.1 + r * 0.06 }}
            >
              {row.map((cell, i) => (
                <td key={i} className={`py-[7px] pr-4 align-top text-[15px] leading-snug ${i === 0 ? `${label} w-[190px]` : body}`}>
                  {inline(cell, d)}
                </td>
              ))}
            </motion.tr>
          ))}
        </tbody>
      </table>
    </motion.div>
  );
}
