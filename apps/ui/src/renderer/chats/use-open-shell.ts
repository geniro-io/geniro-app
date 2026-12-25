import { useMemo, useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import type { ShellRun } from './shell-activity';

/** The open command with the status it has now: killed once the user stopped it, how `transcript` says it went once it left the live list, only `ended` when nothing says, still running while a Stop is out. */
export function settledShell(
  shell: ShellRun | null,
  liveIds: ReadonlySet<string>,
  stoppedIds: ReadonlySet<string>,
  stoppingIds: ReadonlySet<string> = new Set(),
  transcript: readonly ShellRun[] = [],
): ShellRun | null {
  if (
    shell === null ||
    shell.status !== 'running' ||
    stoppingIds.has(shell.id)
  ) {
    return shell;
  }
  if (stoppedIds.has(shell.id)) {
    return { ...shell, status: 'killed' };
  }
  if (liveIds.has(shell.id)) {
    return shell;
  }
  const told = transcript.find(
    (one) => one.id === shell.id && one.status !== 'running',
  );
  return {
    ...shell,
    status: told?.status ?? 'ended',
    exitCode: told?.exitCode ?? null,
  };
}

const NO_SHELLS: readonly ShellRun[] = [];

function withId(held: ReadonlySet<string>, id: string): ReadonlySet<string> {
  return new Set(held).add(id);
}

function withoutId(held: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(held);
  next.delete(id);
  return next;
}

/** The command whose output is open in `threadId`; leaving the thread closes it. */
export function useOpenShell(
  threadId: string | null,
  liveIds: ReadonlySet<string>,
  transcript: readonly ShellRun[] = NO_SHELLS,
): {
  shell: ShellRun | null;
  open: (shell: ShellRun | null) => void;
  /** Runs one Stop: the command reads as stopped when `attempt` answers null, as running while it is out. */
  stop: <F>(id: string, attempt: () => Promise<F | null>) => Promise<F | null>;
} {
  const [opened, setOpened] = useState<ShellRun | null>(null);
  const [openedIn, setOpenedIn] = useState(threadId);
  if (openedIn !== threadId) {
    setOpenedIn(threadId);
    setOpened(null);
  }
  const [stoppingIds, setStoppingIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [stoppedIds, setStoppedIds] = useState<ReadonlySet<string>>(new Set());
  const stop = useLatestCallback(
    async <F>(
      id: string,
      attempt: () => Promise<F | null>,
    ): Promise<F | null> => {
      setStoppingIds((held) => withId(held, id));
      let stopped = false;
      try {
        const failure = await attempt();
        stopped = failure === null;
        return failure;
      } finally {
        setStoppingIds((held) => withoutId(held, id));
        if (stopped) {
          setStoppedIds((held) => withId(held, id));
        }
      }
    },
    [],
  );
  const shell = useMemo(
    () => settledShell(opened, liveIds, stoppedIds, stoppingIds, transcript),
    [opened, liveIds, stoppedIds, stoppingIds, transcript],
  );
  return { shell, open: setOpened, stop };
}
