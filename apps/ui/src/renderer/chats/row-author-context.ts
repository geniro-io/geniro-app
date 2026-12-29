import { createContext } from 'react';

/** Who a one-line event names after its label, where no frame around it does; null where one does. */
export const RowAuthorContext = createContext<string | null>(null);
