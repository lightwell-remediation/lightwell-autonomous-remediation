import { motion } from 'framer-motion';
import type { StageDefinition } from '../types';
import { fadeInUp, staggerContainer } from '../animations/variants';

interface Props {
  stage: StageDefinition;
  darkMode: boolean;
  columns?: number;
}

/** Content is written with backticks around machine strings - coordinates,
 *  task names, field names. They render in mono, nothing else does. */
function inline(text: string, d: boolean) {
  return text.split('`').map((seg, i) =>
    i % 2 === 1 ? (
      <code key={i} className={`mono text-[0.9em] ${d ? 'text-slate-200' : 'text-slate-800'}`}>
        {seg}
      </code>
    ) : (
      <span key={i}>{seg}</span>
    )
  );
}

export function ExplanationPanel({ stage, darkMode: d, columns }: Props) {
  const bulletColor =
    stage.category === 'problem'
      ? 'bg-amber-400'
      : stage.category === 'future'
        ? 'bg-cyan-400'
        : stage.category === 'now'
          ? 'bg-emerald-400'
          : 'bg-slate-400';

  return (
    <motion.div
      className={`panel p-5 ${d ? '' : 'bg-slate-50 border-slate-200'}`}
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      key={stage.id}
    >
      {stage.description && (
        <motion.p
          className={`text-[18px] leading-snug mb-4 ${d ? 'text-slate-200' : 'text-slate-700'}`}
          variants={fadeInUp}
        >
          {inline(stage.description, d)}
        </motion.p>
      )}

      <motion.ul
        className={columns === 2 ? 'columns-2 gap-7' : 'space-y-3'}
        variants={staggerContainer}
        initial="hidden"
        animate="visible"
      >
        {stage.bullets.map((bullet, i) => (
          <motion.li
            key={i}
            className={`flex items-start gap-2.5 ${columns === 2 ? 'mb-2 break-inside-avoid' : ''}`}
            variants={fadeInUp}
          >
            <span className={`mt-2 w-2 h-2 rounded-full shrink-0 ${bulletColor}`} />
            <span className={`text-[17px] leading-snug ${d ? 'text-slate-200' : 'text-slate-700'}`}>
              {inline(bullet, d)}
            </span>
          </motion.li>
        ))}
      </motion.ul>

      {stage.metrics && stage.metrics.length > 0 && (
        <motion.div
          className={`mt-4 pt-3 flex flex-wrap gap-x-6 gap-y-2 border-t ${d ? 'border-slate-800' : 'border-slate-200'}`}
          variants={fadeInUp}
        >
          {stage.metrics.map((m) => (
            <div key={m.label}>
              <div className={`text-[11px] ${d ? 'text-slate-500' : 'text-slate-400'}`}>{m.label}</div>
              <div className={`mono text-[18px] font-medium ${d ? 'text-slate-100' : 'text-slate-800'}`}>
                {m.value}
              </div>
            </div>
          ))}
        </motion.div>
      )}

      {/* Always cyan, whatever the stage colour. What runs today and what is
          still to come never share a colour. */}
      {stage.milestone2 && (
        <motion.div
          className={`mt-4 pt-3 border-t ${d ? 'border-slate-800' : 'border-slate-200'}`}
          variants={fadeInUp}
        >
          <div className="text-[11px] font-semibold text-cyan-400 mb-1">Milestone 2</div>
          <p className={`text-[16px] leading-snug ${d ? 'text-slate-400' : 'text-slate-500'}`}>
            {inline(stage.milestone2, d)}
          </p>
        </motion.div>
      )}
    </motion.div>
  );
}
