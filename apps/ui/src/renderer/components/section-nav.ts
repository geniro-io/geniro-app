import type { LucideIcon } from 'lucide-react';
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

/** A page a phone draws as several tabs of its section: parts a wide window reaches another way. */
export interface PageParts {
  view: AppView;
  parts: readonly {
    id: string;
    label: string;
    icon: LucideIcon;
    waits: boolean;
  }[];
  /** The part on screen, while the page is. */
  current: string;
  onSelect: (id: string) => void;
}

export const PagePartsContext = createContext<PageParts | null>(null);
