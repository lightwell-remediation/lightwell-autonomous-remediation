import { useState, useCallback, useEffect, useRef } from 'react';
import { stages } from '../data/stages';

/** Page 0 is the architecture image slide; pages 1..n are the stages. */
export const TOTAL_PAGES = stages.length + 1;

/** v2 is presented live, so there is no per-page script and no time budget:
 *  autoplay is off until switched on, and then holds every page this long. */
export const AUTOPLAY_INTERVALS = [15, 20, 30, 45, 60];
const DEFAULT_INTERVAL = 30;

export function useStageNavigation() {
  const getInitialPage = () => {
    const match = window.location.hash.match(/^#page-(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n >= 0 && n < TOTAL_PAGES) return n;
    }
    return 0;
  };

  const [currentPage, setCurrentPage] = useState(getInitialPage);
  const [direction, setDirection] = useState(0);
  const [autoplay, setAutoplay] = useState(false);
  const [intervalSec, setIntervalSec] = useState<number>(DEFAULT_INTERVAL);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const goToPage = useCallback(
    (n: number) => {
      if (n < 0 || n >= TOTAL_PAGES || n === currentPage) return;
      setAutoplay(false);
      setDirection(n > currentPage ? 1 : -1);
      setCurrentPage(n);
      window.location.hash = `page-${n}`;
    },
    [currentPage]
  );

  const nextPage = useCallback(() => goToPage(currentPage + 1), [currentPage, goToPage]);
  const prevPage = useCallback(() => goToPage(currentPage - 1), [currentPage, goToPage]);
  const toggleAutoplay = useCallback(() => setAutoplay((p) => !p), []);

  /** Autoplay loops back to page 0 after the last page, so the page can be
   *  left running at a booth. */
  useEffect(() => {
    if (!autoplay) {
      clearTimeout(timerRef.current);
      return;
    }
    const seconds = intervalSec;
    timerRef.current = setTimeout(() => {
      setCurrentPage((prev) => {
        const next = prev < TOTAL_PAGES - 1 ? prev + 1 : 0;
        setDirection(next > prev ? 1 : -1);
        window.location.hash = `page-${next}`;
        return next;
      });
    }, seconds * 1000);
    return () => clearTimeout(timerRef.current);
  }, [autoplay, intervalSec, currentPage]);

  /** Editing #page-N in the address bar navigates. A hash-only change does not
   *  reload the document, so without this the page would silently stay put -
   *  which matters because deep links are how a single take gets re-recorded. */
  useEffect(() => {
    const onHash = () => {
      const match = window.location.hash.match(/^#page-(\d+)$/);
      if (!match) return;
      const n = parseInt(match[1], 10);
      if (n < 0 || n >= TOTAL_PAGES) return;
      setCurrentPage((prev) => {
        if (n === prev) return prev;
        setDirection(n > prev ? 1 : -1);
        return n;
      });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        nextPage();
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prevPage();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [nextPage, prevPage]);

  const currentStage = currentPage >= 1 && currentPage <= stages.length ? currentPage : null;

  return {
    currentPage, currentStage, direction,
    goToPage, nextPage, prevPage,
    totalPages: TOTAL_PAGES,
    autoplay, toggleAutoplay, intervalSec, setIntervalSec,
  };
}
