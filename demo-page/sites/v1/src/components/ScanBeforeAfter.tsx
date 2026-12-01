import { motion } from 'framer-motion';
import type { VulnDelta } from '../types';

interface Props {
  delta: VulnDelta;
  darkMode: boolean;
}

const BASE = import.meta.env.BASE_URL;

/** One of Trusted Profile Analyzer's summaries. The captures have a
 *  transparent background and dark text, so they sit on a white card. */
function Summary({ file, caption, delay, d }: { file: string; caption: string; delay: number; d: boolean }) {
  return (
    <motion.figure
      className="flex-1 flex flex-col items-center gap-2"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
    >
      <div className="w-full rounded-lg bg-white p-2">
        <img src={`${BASE}${file}`} alt={`${caption}: Trusted Profile Analyzer vulnerability summary`} className="w-full" />
      </div>
      <figcaption className={`text-[13px] ${d ? 'text-slate-400' : 'text-slate-500'}`}>{caption}</figcaption>
    </motion.figure>
  );
}

/** The same SBOM scanned before and after the remediation: the scanner's two
 *  summaries side by side, and the one line that matters underneath - how the
 *  target CVE is reported. */
export function ScanBeforeAfter({ delta, darkMode: d }: Props) {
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
      <div className={`text-[11px] mb-3 ${muted}`}>Trusted Profile Analyzer · the same SBOM, scanned twice</div>

      <div className="flex items-center gap-4">
        <Summary file={delta.beforeImage} caption="Before the patch" delay={0.1} d={d} />
        <span className={`text-3xl ${muted}`} aria-hidden="true">&rarr;</span>
        <Summary file={delta.afterImage} caption="After the patch" delay={0.5} d={d} />
      </div>

      <div className={`mt-3 pt-3 border-t flex items-center gap-3 ${rule}`}>
        <span className={`mono text-[16px] ${strong}`}>{delta.cve}</span>
        <span className={`mono text-[15px] ${muted}`}>{delta.beforeState}</span>
        <span className={muted} aria-hidden="true">&rarr;</span>
        <span className={`mono text-[16px] font-medium ${strong}`}>{delta.afterState}</span>
      </div>
    </motion.div>
  );
}
