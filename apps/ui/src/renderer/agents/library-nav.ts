import { createContext } from 'react';

/** What the Teams tab of the Agents section takes from the shell. */
export interface LibraryNav {
  showAgents: () => void;
}

export const LibraryNavContext = createContext<LibraryNav>({
  showAgents: () => undefined,
});
