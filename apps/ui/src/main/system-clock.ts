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
    new Intl.DateTimeFormat(intlLocaleOf(systemLocale), {
      hour: 'numeric',
    }).resolvedOptions().hour12 ?? false
  );
}

const REGION_KEYWORD = /(?:^|;)rg=([a-z]{2}|\d{3})zzzz(?:;|$)/i;

// macOS names its locale the ICU way (en_US@rg=eszzzz), which Intl throws on.
function intlLocaleOf(systemLocale: string): string | undefined {
  const [name = '', keywords = ''] = systemLocale.trim().split('@');
  const region = REGION_KEYWORD.exec(keywords)?.[1];
  try {
    return new Intl.Locale(
      name.replaceAll('_', '-'),
      region ? { region } : {},
    ).toString();
  } catch {
    return undefined;
  }
}

/** {@link usesTwelveHourClock} of this Mac, as it is set now. */
export function currentTwelveHourClock(): boolean {
  return usesTwelveHourClock(
    process.platform === 'darwin' ? systemPreferences : undefined,
    app.getSystemLocale(),
  );
}
