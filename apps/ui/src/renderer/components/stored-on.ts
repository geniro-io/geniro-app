import { createContext, useContext } from 'react';

/** The machine that holds what is drawn here, while it does not answer; null otherwise. */
export const SilentMachineContext = createContext<string | null>(null);

/** What stands where a file kept on a silent machine would be. */
export function useStoredOn(): string | null {
  const name = useContext(SilentMachineContext);
  return name === null ? null : `Stored on ${name}`;
}
