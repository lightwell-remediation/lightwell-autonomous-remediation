import type { Category } from '../types';

/** Page 0 has no category of its own. */
export type Group = 'intro' | Category;

/**
 * The four narrative colours from docs/demo-narrative.md, plus slate for the
 * opening slide. These hex values feed the SVG diagram, so they live here
 * rather than only as Tailwind classes.
 *
 * Rose (#f43f5e) is deliberately absent: it means "a failing test" and nothing
 * on this page may borrow it.
 */
export const GROUP_COLOR: Record<Group, string> = {
  intro: '#94a3b8',
  problem: '#fbbf24',
  future: '#22d3ee',
  now: '#34d399',
  next: '#94a3b8',
};

/** Act names. The timeline header and each page's kicker both read from here,
 *  so a page always names the act the timeline shows it under. */
export const GROUP_LABEL: Record<Group, string> = {
  intro: 'Architecture',
  problem: 'The problem',
  future: 'Two agents, one judge',
  now: 'What runs today',
  next: 'Next',
};
