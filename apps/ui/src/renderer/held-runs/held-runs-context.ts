import { createContext } from 'react';

/** The team runs a stop cut off that wait for the user to continue them (`useHeldRuns`). */
export const HeldRunIdsContext = createContext<ReadonlySet<string>>(new Set());
