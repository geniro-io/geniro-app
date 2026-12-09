import { createContext } from 'react';

/** Scroll the open transcript to a row by its seq; null where nothing can be scrolled to, and the press is drawn disabled. */
export const TranscriptJumpContext = createContext<
  ((seq: number) => void) | null
>(null);
