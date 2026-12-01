import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useStageNavigation, AUTOPLAY_INTERVALS } from './hooks/useStageNavigation';
import { stages } from './data/stages';
import { StageTimeline } from './components/StageTimeline';
import { GROUP_COLOR, GROUP_LABEL } from './data/colors';
import { ImageSlide } from './components/ImageSlide';
import { ExplanationPanel } from './components/ExplanationPanel';
import { JudgedFlow } from './components/JudgedFlow';
import { DurationTable } from './components/DurationTable';
import { VerdictCard } from './components/VerdictCard';
import { ComparisonTable } from './components/ComparisonTable';
import type { Category } from './types';

const BASE = import.meta.env.BASE_URL;

/** Full-bleed image pages, interleaved by page index. Add an entry here to put
 *  another diagram between stages; the stage ids do not change. */
const imageSlides: {
  page: number;
  src: string;
  alt: string;
  title?: string;
  subtitle?: string;
}[] = [
  {
    page: 0,
    src: `${BASE}architecture-m2.png`,
    // No title: the diagram has one baked in, and it needs every pixel.
    alt: 'Target architecture: Lightwell alert through Developer Hub and a Tekton pipeline of sandboxed agents, on Red Hat OpenShift AI',
  },
];

function App() {
  const {
    currentPage, currentStage, goToPage, nextPage, prevPage, totalPages,
    autoplay, toggleAutoplay, intervalSec, setIntervalSec,
  } = useStageNavigation();

  const stage = useMemo(
    () => (currentStage ? stages.find((s) => s.id === currentStage) ?? null : null),
    [currentStage]
  );
  const [darkMode, setDarkMode] = useState(true);
  const d = darkMode;

  const imageSlide = imageSlides.find((s) => s.page === currentPage);
  const accent = stage ? GROUP_COLOR[stage.category] : GROUP_COLOR.intro;

  const categoryText = (c: Category) =>
    c === 'problem' ? (d ? 'text-amber-400' : 'text-amber-600')
      : c === 'future' ? (d ? 'text-cyan-400' : 'text-cyan-700')
        : c === 'now' ? (d ? 'text-emerald-400' : 'text-emerald-600')
          : (d ? 'text-slate-400' : 'text-slate-500');

  const nextButton = stage
    ? stage.category === 'problem' ? 'text-white bg-amber-600 hover:bg-amber-500 cursor-pointer'
      : stage.category === 'future' ? 'text-white bg-cyan-700 hover:bg-cyan-600 cursor-pointer'
        : stage.category === 'now' ? 'text-white bg-emerald-600 hover:bg-emerald-500 cursor-pointer'
          : 'text-white bg-slate-600 hover:bg-slate-500 cursor-pointer'
    : 'text-white bg-slate-600 hover:bg-slate-500 cursor-pointer';

  const chip = `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
    d ? 'bg-panel text-slate-400 border border-slate-800 hover:border-slate-600'
      : 'bg-slate-100 text-slate-600 border border-slate-300 hover:border-slate-400'
  }`;

  /** The onError fallback names the file the team still has to capture, so a
   *  missing screenshot is a to-do on screen rather than a broken image. */
  const placeholder = (file: string) => `
    <div class="flex items-center justify-center h-80 ${d ? 'text-slate-600' : 'text-slate-400'}">
      <div class="text-center">
        <div class="text-sm font-medium">Screenshot to capture</div>
        <div class="text-xs mt-1.5 opacity-70" style="font-family:'IBM Plex Mono',monospace">public/${file}</div>
      </div>
    </div>`;

  /** Step pages lose height to the pipeline strip, and stacked pages to the
   *  panel underneath, so their images cap lower. Side-by-side pages without
   *  the strip can give a dense diagram room to be read. */
  const capClass =
    stage?.flow === 'strip' ? 'max-h-[430px]'
      : stage?.layout === 'stacked' ? 'max-h-[405px]'
        : 'max-h-[560px]';

  /** fit: the frame hugs the image instead of spanning the row, for a capped
   *  wide image that would otherwise sit between two empty bands. */
  const screenshot = (file: string, cap: boolean, fit = false) => (
    <motion.div
      className={fit ? 'frame w-fit max-w-full mx-auto' : 'frame'}
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35 }}
    >
      <img
        src={`${BASE}${file}`}
        alt={stage?.title ?? ''}
        className={`${fit ? 'block max-w-full' : 'w-full'} object-contain ${cap ? capClass : ''}`}
        onError={(e) => {
          const t = e.target as HTMLImageElement;
          t.style.display = 'none';
          t.parentElement!.innerHTML = placeholder(file);
        }}
      />
    </motion.div>
  );

  return (
    <div className={`app-shell flex flex-col transition-colors duration-300 ${d ? 'bg-ink' : 'bg-white'}`}>
      <header className={`border-b px-6 py-3 ${d ? 'border-slate-800' : 'border-slate-200'}`}>
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {/* The one Red Hat red on the page. */}
            <span className="w-[3px] h-8 rounded-sm bg-rh-red shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h1 className={`text-lg font-bold tracking-tight truncate ${d ? 'text-slate-100' : 'text-slate-900'}`}>
                Lightwell Autonomous Remediation
              </h1>
              <p className={`text-xs ${d ? 'text-slate-500' : 'text-slate-500'}`}>
                An alert tells you what is broken. It does not do the work.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button onClick={toggleAutoplay} aria-pressed={autoplay}
              className={autoplay
                ? `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    d ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                      : 'border-emerald-600/40 bg-emerald-500/10 text-emerald-700'
                  }`
                : chip}>
              {autoplay ? (
                <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true"><rect x="1" y="1" width="3" height="8" rx="0.5" /><rect x="6" y="1" width="3" height="8" rx="0.5" /></svg>
              ) : (
                <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true"><polygon points="2,1 9,5 2,9" /></svg>
              )}
              Autoplay
            </button>

            {autoplay && (
              <select
                value={String(intervalSec)}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                aria-label="Autoplay pacing"
                className={`mono text-xs rounded-lg px-2 py-1.5 cursor-pointer focus:outline-none ${
                  d ? 'bg-panel text-slate-300 border border-slate-800' : 'bg-slate-100 text-slate-600 border border-slate-300'
                }`}
              >
                {AUTOPLAY_INTERVALS.map((s) => (<option key={s} value={s}>{s}s each</option>))}
              </select>
            )}

            <button onClick={() => setDarkMode((v) => !v)} className={chip}>
              {d ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </header>

      <div className={`border-b pt-2 pb-5 ${d ? 'border-slate-800' : 'border-slate-200'}`}>
        <StageTimeline currentPage={currentPage} goToPage={goToPage} darkMode={d} />
      </div>

      <main className="flex-1 max-w-7xl mx-auto w-full px-6 py-1.5">
        <AnimatePresence mode="wait">
          <motion.div
            key={currentPage}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            {imageSlide && (
              <ImageSlide
                src={imageSlide.src}
                alt={imageSlide.alt}
                title={imageSlide.title}
                subtitle={imageSlide.subtitle}
                darkMode={d}
              />
            )}

            {stage && (
              <>
                <div className="mb-2">
                  <div className="flex items-center gap-3 mb-1.5">
                    <span className="flex items-center gap-2">
                      <span className="w-0.5 h-3.5 rounded-sm" style={{ backgroundColor: accent }} aria-hidden="true" />
                      <span className={`text-xs font-semibold ${categoryText(stage.category)}`}>
                        {GROUP_LABEL[stage.category]}
                      </span>
                    </span>
                    <span className={`mono text-xs ${d ? 'text-slate-600' : 'text-slate-400'}`}>
                      {stage.id} / {stages.length}
                    </span>
                  </div>
                  <h2 className={`text-2xl font-bold tracking-tight leading-tight ${d ? 'text-slate-100' : 'text-slate-900'}`}>
                    {stage.title}
                  </h2>
                  <p className={`text-[17px] mt-0.5 ${categoryText(stage.category)}`}>{stage.subtitle}</p>
                  {stage.story && (
                    <p className={`text-[16px] mt-1 italic ${d ? 'text-slate-400' : 'text-slate-500'}`}>{stage.story}</p>
                  )}
                </div>

                {stage.flow === 'strip' && (
                  <div className="mb-1 -mx-1">
                    <JudgedFlow mode="strip" active={stage.phase} accent={accent} darkMode={d} />
                  </div>
                )}

                {stage.flow === 'full' || stage.flow === 'lanes' ? (
                  <div className="space-y-3">
                    <div className={`frame px-4 py-2 ${d ? 'bg-panel/40' : 'bg-slate-50'}`}>
                      <JudgedFlow mode={stage.flow} accent={accent} darkMode={d} />
                    </div>
                    <ExplanationPanel stage={stage} darkMode={d} columns={2} />
                  </div>
                ) : stage.layout === 'stacked' ? (
                  <div className="space-y-3">
                    {stage.image && screenshot(stage.image, true, true)}
                    {stage.comparison && <ComparisonTable comparison={stage.comparison} darkMode={d} />}
                    {stage.runs && (
                      <div className="grid grid-cols-2 gap-4">
                        {stage.runs.map((r) => <DurationTable key={r.run} durations={r} darkMode={d} />)}
                      </div>
                    )}
                    <ExplanationPanel stage={stage} darkMode={d} columns={2} />
                  </div>
                ) : stage.image || stage.runs || stage.verdict || stage.comparison ? (
                  <div className="grid grid-cols-1 lg:grid-cols-7 gap-4">
                    <div className="lg:col-span-4 space-y-4">
                      {stage.image && screenshot(stage.image, true)}
                      {stage.image2 && screenshot(stage.image2, true)}
                      {stage.verdict && <VerdictCard verdict={stage.verdict} darkMode={d} />}
                      {stage.comparison && <ComparisonTable comparison={stage.comparison} darkMode={d} />}
                      {stage.runs?.map((r) => <DurationTable key={r.run} durations={r} darkMode={d} />)}
                    </div>
                    {/* 3 of 7, not 2: the narrow column wrapped the denser
                        panels past the fold at 1080p. */}
                    <div className="lg:col-span-3">
                      <ExplanationPanel stage={stage} darkMode={d} />
                    </div>
                  </div>
                ) : (
                  <ExplanationPanel stage={stage} darkMode={d} columns={2} />
                )}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className={`border-t px-6 py-2.5 ${d ? 'border-slate-800' : 'border-slate-200'}`}>
        <div className="max-w-7xl mx-auto flex justify-between items-center">
          <button
            onClick={prevPage}
            disabled={currentPage === 0}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              currentPage === 0
                ? d ? 'text-slate-700 bg-panel cursor-not-allowed' : 'text-slate-400 bg-slate-100 cursor-not-allowed'
                : d ? 'text-slate-200 bg-panel hover:bg-slate-800 cursor-pointer border border-slate-800' : 'text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer'
            }`}
          >
            &larr; Previous
          </button>

          <span className={`mono text-xs ${d ? 'text-slate-600' : 'text-slate-400'}`}>
            {stage?.slug ?? 'architecture'}
          </span>

          <button
            onClick={nextPage}
            disabled={currentPage === totalPages - 1}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              currentPage === totalPages - 1
                ? d ? 'text-slate-700 bg-panel cursor-not-allowed' : 'text-slate-400 bg-slate-100 cursor-not-allowed'
                : nextButton
            }`}
          >
            Next &rarr;
          </button>
        </div>
      </footer>
    </div>
  );
}

export default App;
