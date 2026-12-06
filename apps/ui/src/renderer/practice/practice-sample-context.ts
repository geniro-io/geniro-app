import { createContext } from 'react';

/** What the practice made, by id, so the app can tag each one "Sample". */
export interface PracticeSampleItems {
  runIds: ReadonlySet<string>;
  projectId: string | null;
  teamSlug: string | null;
}

export const PracticeSampleContext = createContext<PracticeSampleItems>({
  runIds: new Set(),
  projectId: null,
  teamSlug: null,
});
