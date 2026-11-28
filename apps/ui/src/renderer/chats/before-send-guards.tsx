import { createContext, useContext, useEffect } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';

type Guard = () => Promise<unknown>;

/**
 * What a page holds unsaved for a system chat it does not draw — the team
 * builder for its builder chat, a project page for its project chat — written
 * before every turn the Chats screen starts in that chat, so the agent reads
 * what the user is looking at and a queued message never leaves before the
 * page has read back the agent's last edit.
 */
export interface BeforeSendGuards {
  register: (subject: string, guard: Guard) => () => void;
  run: (subject: string | null) => Promise<void>;
}

export function createBeforeSendGuards(): BeforeSendGuards {
  const guards = new Map<string, Set<Guard>>();
  return {
    register(subject, guard) {
      const set = guards.get(subject) ?? new Set<Guard>();
      set.add(guard);
      guards.set(subject, set);
      return () => {
        set.delete(guard);
        if (set.size === 0) {
          guards.delete(subject);
        }
      };
    },
    async run(subject) {
      if (subject === null) {
        return;
      }
      await Promise.all(
        [...(guards.get(subject) ?? [])].map((guard) => guard()),
      );
    },
  };
}

const NO_GUARDS = createBeforeSendGuards();

export const BeforeSendGuardsContext =
  createContext<BeforeSendGuards>(NO_GUARDS);

export function useBeforeSendGuards(): BeforeSendGuards {
  return useContext(BeforeSendGuardsContext);
}

/** Register `guard` for `subject` while mounted; null registers nothing. */
export function useBeforeSendGuard(subject: string | null, guard: Guard): void {
  const guards = useBeforeSendGuards();
  const stable = useLatestCallback(() => guard(), []);
  useEffect(
    () => (subject === null ? undefined : guards.register(subject, stable)),
    [guards, subject, stable],
  );
}
