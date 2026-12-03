import { createContext } from 'react';

/**
 * Where a project page section draws what sits beside the page rather than in
 * it: the member sheet on the right. Null until the page has laid it out.
 */
export interface ProjectPageSlots {
  sheet: HTMLElement | null;
}

export const ProjectPageSlotsContext = createContext<ProjectPageSlots>({
  sheet: null,
});
