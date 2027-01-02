import type { DaemonHandle, Settings } from '../shared/contracts';
import {
  FIRST_READING_MAX_AGE_MS,
  shareAccountReadings,
} from './account-readings-push';
import { readClis } from './cli-detect';
import { reportMainLog } from './window-diagnostics';

/** The daemon holds queued messages back until it has read who is signed in. */
export async function pushFirstAccountReading(
  handle: DaemonHandle,
  settings: Settings,
): Promise<void> {
  const report = (message: string): void => {
    void reportMainLog(handle, 'warn', message, { source: 'account-readings' });
  };
  try {
    await shareAccountReadings(
      handle,
      await readClis(settings, FIRST_READING_MAX_AGE_MS),
      report,
    );
  } catch (error) {
    report(`the agents could not be read: ${String(error)}`);
  }
}
