import { createContext } from 'react';

/** The ids of the practice's sample threads, which the chat list tags "Sample". */
export const PracticeSampleContext = createContext<ReadonlySet<string>>(
  new Set(),
);
