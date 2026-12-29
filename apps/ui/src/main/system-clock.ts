import { app, type SystemPreferences, systemPreferences } from 'electron';

/**
 * Whether this Mac shows a 12-hour clock: the switch in System Settings where
 * the user moved it, else what their region uses.
 */
export function usesTwelveHourClock(
  preferences: Pick<SystemPreferences, 'getUserDefault'> | undefined,
  systemLocale: string,
): boolean {
  if (preferences?.getUserDefault('AppleICUForce24HourTime', 'boolean')) {
    return false;
  }
  if (preferences?.getUserDefault('AppleICUForce12HourTime', 'boolean')) {
    return true;
  }
  return (
    new Intl.DateTimeFormat(systemLocale || undefined, {
      hour: 'numeric',
    }).resolvedOptions().hour12 ?? false
  );
}

/** {@link usesTwelveHourClock} of this Mac, as it is set now. */
export function currentTwelveHourClock(): boolean {
  return usesTwelveHourClock(
    process.platform === 'darwin' ? systemPreferences : undefined,
    app.getSystemLocale(),
  );
}
