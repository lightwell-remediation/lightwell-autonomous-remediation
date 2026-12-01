import { motion } from 'framer-motion';
import { stages } from '../data/stages';
import { GROUP_COLOR, GROUP_LABEL } from '../data/colors';
import type { Group } from '../data/colors';

interface PageDef {
  id: number;
  label: string;
  group: Group;
}

const pages: PageDef[] = [
  { id: 0, label: 'Architecture', group: 'intro' },
  ...stages.map((s) => ({
    id: s.id,
    label: s.short,
    group: s.category as Group,
  })),
];

/** One gradient stop per node, so the progress line changes colour exactly
 *  where the narrative changes act. */
const progressGradient = `linear-gradient(to right, ${pages
  .map((p, i) => `${GROUP_COLOR[p.group]} ${((i / (pages.length - 1)) * 100).toFixed(1)}%`)
  .join(', ')})`;

/** Consecutive pages that share a group. A group can appear twice - the
 *  closing page runs today, after the Milestone 2 page - and each run gets its
 *  own label, so a label always sits over the dots it names. */
const runs = pages.reduce<{ group: Group; first: number; last: number }[]>((acc, p, i) => {
  const prev = acc[acc.length - 1];
  if (prev && prev.group === p.group) prev.last = i;
  else acc.push({ group: p.group, first: i, last: i });
  return acc;
}, []);

/** Dots are 28px buttons spread by justify-between, so node i is centred at
 *  14px + i * (100% - 28px) / (n - 1). */
const nodeCentre = (i: number) => `calc(14px + ${i} * (100% - 28px) / ${pages.length - 1})`;

interface Props {
  currentPage: number;
  goToPage: (n: number) => void;
  darkMode: boolean;
}

/** Tailwind shades of GROUP_COLOR: the dark-mode one matches the dot, the
 *  light-mode one is a step darker for contrast on white. */
function labelClass(g: Group, d: boolean): string {
  switch (g) {
    case 'intro': return d ? 'text-slate-400' : 'text-slate-500';
    case 'problem': return d ? 'text-amber-400' : 'text-amber-600';
    case 'future': return d ? 'text-cyan-400' : 'text-cyan-700';
    case 'now': return d ? 'text-emerald-400' : 'text-emerald-600';
    case 'next': return d ? 'text-slate-400' : 'text-slate-500';
  }
}

export function StageTimeline({ currentPage, goToPage, darkMode: d }: Props) {
  return (
    <div className="w-full px-4 py-3">
      <div className="relative max-w-7xl mx-auto mb-2 h-4 text-xs font-medium">
        {/* No header over the opening slide: its dot is labelled underneath,
            and with v2's denser dots the two headers would collide. */}
        {runs.map((run, k) => {
          if (run.group === 'intro') return null;
          // The outermost labels align to their dot's outer edge, so they do
          // not run past the timeline.
          const edge = k === 0 ? 'left' : k === runs.length - 1 ? 'right' : null;
          const style =
            edge === 'left' ? { left: 0 }
              : edge === 'right' ? { right: 0 }
                : { left: nodeCentre((run.first + run.last) / 2), transform: 'translateX(-50%)' };
          return (
            <span key={`${run.group}-${run.first}`} className={`absolute top-0 whitespace-nowrap ${labelClass(run.group, d)}`} style={style}>
              {GROUP_LABEL[run.group]}
            </span>
          );
        })}
      </div>

      <div className="relative max-w-7xl mx-auto" style={{ height: 32 }}>
        <div className={`absolute top-1/2 left-[14px] right-[14px] h-px -translate-y-1/2 ${d ? 'bg-slate-800' : 'bg-slate-300'}`} />

        {currentPage > 0 && (
          <div
            className="absolute top-1/2 left-[14px] right-[14px] h-0.5 -translate-y-1/2 transition-[clip-path] duration-500"
            style={{
              // The gradient always spans every dot, so each colour change
              // sits on its dot; the clip shows it up to the current one.
              background: progressGradient,
              clipPath: `inset(0 ${(1 - currentPage / (pages.length - 1)) * 100}% 0 0)`,
            }}
          />
        )}

        <div className="relative flex justify-between items-center h-full">
          {pages.map((page) => {
            const isActive = page.id === currentPage;
            const isPast = page.id < currentPage;
            const color = GROUP_COLOR[page.group];

            return (
              <button
                key={page.id}
                onClick={() => goToPage(page.id)}
                aria-label={`Go to ${page.label}`}
                aria-current={isActive ? 'step' : undefined}
                className="relative flex flex-col items-center cursor-pointer z-10"
              >
                <motion.div
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-semibold border-2 transition-colors duration-300 ${
                    isActive
                      ? d ? 'text-slate-950' : 'text-white'
                      : isPast
                        ? ''
                        : d
                          ? 'bg-panel border-slate-700 text-slate-500'
                          : 'bg-white border-slate-300 text-slate-400'
                  }`}
                  style={
                    isActive
                      ? { backgroundColor: color, borderColor: color }
                      : isPast
                        ? { backgroundColor: `${color}26`, borderColor: color, color }
                        : undefined
                  }
                  animate={isActive ? { scale: [1, 1.12, 1] } : { scale: 1 }}
                  transition={isActive ? { repeat: Infinity, duration: 2.4, ease: 'easeInOut' } : {}}
                >
                  {page.id === 0 ? '◈' : page.id}
                </motion.div>
                <span
                  className={`absolute top-9 text-[9px] whitespace-nowrap font-medium transition-colors ${
                    isActive
                      ? d ? 'text-slate-200' : 'text-slate-700'
                      : isPast
                        ? d ? 'text-slate-400' : 'text-slate-500'
                        : d ? 'text-slate-600' : 'text-slate-400'
                  }`}
                >
                  {page.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
