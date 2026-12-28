import { createContext } from 'react';

import type { AppView, NavCounts, NavDetails } from './nav-rail';

/** What the pages of a section take from the shell. */
export interface SectionNav {
  /** Shows a page's list. */
  onNavigate: (view: AppView) => void;
  counts: NavCounts;
  details: NavDetails;
}

export const SectionNavContext = createContext<SectionNav>({
  onNavigate: () => undefined,
  counts: {},
  details: {},
});

/** Pages where something waits for the user that no count says: a dot on a phone's tab. */
export const SectionWaitsContext = createContext<
  Partial<Record<AppView, boolean>>
>({});
