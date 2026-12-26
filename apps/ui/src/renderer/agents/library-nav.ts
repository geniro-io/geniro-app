import { createContext } from 'react';

/** How a page inside the Agents section goes to its other tab. */
export interface LibraryNav {
  showAgents: () => void;
}

export const LibraryNavContext = createContext<LibraryNav>({
  showAgents: () => undefined,
});
