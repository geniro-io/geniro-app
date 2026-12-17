import { createContext, useContext } from 'react';

/** The open run's monitors still running, by the daemon's last read. */
export interface RunningMonitors {
  ids: ReadonlySet<string>;
  /** The newest row that read covers; a later row was written after it. */
  throughSeq: number;
}

export const RunningMonitorsContext = createContext<RunningMonitors | null>(
  null,
);

/** Whether a row of a monitor that had not ended may still say it runs. */
export function useMonitorStillRunning(
  monitorId: string,
  seq: number | undefined,
): boolean {
  const running = useContext(RunningMonitorsContext);
  return (
    running === null ||
    running.ids.has(monitorId) ||
    (running.throughSeq >= 0 && seq !== undefined && seq > running.throughSeq)
  );
}
