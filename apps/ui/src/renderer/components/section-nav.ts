import { createContext } from 'react';

import type { AppView, NavCounts, NavDetails } from './nav-rail';

/** What a page's section tabs take from the shell. */
export interface SectionNav {
  onNavigate: (view: AppView) => void;
  counts: NavCounts;
  details: NavDetails;
}

export const SectionNavContext = createContext<SectionNav>({
  onNavigate: () => undefined,
  counts: {},
  details: {},
});
