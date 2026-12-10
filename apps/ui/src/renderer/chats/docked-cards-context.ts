import { createContext } from 'react';

/**
 * The ids of the card rows the dock above the composer draws right now. A row
 * in the feed whose card is docked draws a note in its slot instead of a
 * second live copy of the card.
 */
export const DockedCardsContext = createContext<ReadonlySet<string>>(new Set());
