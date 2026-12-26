import { createContext } from 'react';

import type { DaemonApis } from '../daemon-api';

/** What the Teams tab of the Agents section takes from the shell. */
export interface LibraryNav {
  /** Null outside the shell: the tab then keeps the builder's own New team and Import. */
  apis: DaemonApis | null;
  showAgents: () => void;
}

export const LibraryNavContext = createContext<LibraryNav>({
  apis: null,
  showAgents: () => undefined,
});
