import { useMemo, useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import type { ShellRun } from './shell-activity';

/** The open command with the status the live list gives it now: killed once the user stopped it, completed once it left the list by itself, still running while a Stop is out. */
export function settledShell(
  shell: ShellRun | null,
  liveIds: ReadonlySet<string>,
  stoppedIds: ReadonlySet<string>,
  stoppingIds: ReadonlySet<string> = new Set(),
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
  return liveIds.has(shell.id) ? shell : { ...shell, status: 'completed' };
}

function withId(held: ReadonlySet<string>, id: string): ReadonlySet<string> {
  return new Set(held).add(id);
}

function withoutId(held: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(held);
  next.delete(id);
  return next;
}

export function useOpenShell(liveIds: ReadonlySet<string>): {
  shell: ShellRun | null;
  open: (shell: ShellRun | null) => void;
  /** Runs one Stop: the command reads as stopped when `attempt` answers null, as running while it is out. */
  stop: <F>(id: string, attempt: () => Promise<F | null>) => Promise<F | null>;
} {
  const [opened, setOpened] = useState<ShellRun | null>(null);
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
    () => settledShell(opened, liveIds, stoppedIds, stoppingIds),
    [opened, liveIds, stoppedIds, stoppingIds],
  );
  return { shell, open: setOpened, stop };
}
