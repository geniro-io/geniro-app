import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * TWIN: `SYSTEM_LOCALE_ENV` in `apps/ui/src/main/daemon-supervisor.ts`, set to
 * Electron's `app.getSystemLocale()`. `GENIRO_`-prefixed, so no child inherits it.
 */
export const SYSTEM_LOCALE_ENV = 'GENIRO_SYSTEM_LOCALE';

const ON_MAC = process.platform === 'darwin';

/** One that is always there: a Linux server seldom has any but its own. */
export const FALLBACK_UTF8_LOCALE = ON_MAC ? 'en_US.UTF-8' : 'C.UTF-8';

export const SYSTEM_LOCALE_DIR = ON_MAC
  ? '/usr/share/locale'
  : '/usr/lib/locale';

const LOCALE_ENV_KEYS = ['LC_ALL', 'LC_CTYPE', 'LANG'] as const;

const UTF8_LOCALE_NAME = /^[A-Za-z]{2,3}_[A-Z]{2}\.UTF-8$/;

let resolved: {
  systemLocale: string | undefined;
  localeDir: string;
  name: string;
} | null = null;

/**
 * The UTF-8 locale named by a BCP 47 tag, when `localeDir` holds it, else
 * {@link FALLBACK_UTF8_LOCALE}: libc runs a locale it cannot find as C, so
 * `en-AE` must not become `en_AE.UTF-8`.
 */
export function utf8LocaleOf(
  systemLocale: string | undefined,
  localeDir: string,
): string {
  const name = utf8LocaleNameOf(systemLocale);
  // Linux names the folder `de_DE.utf8`.
  const kept =
    name !== null &&
    [name, name.replace('.UTF-8', '.utf8')].some((folder) =>
      existsSync(join(localeDir, folder, 'LC_CTYPE')),
    );
  return kept ? name : FALLBACK_UTF8_LOCALE;
}

function utf8LocaleNameOf(tag: string | undefined): string | null {
  const trimmed = tag?.trim();
  if (!trimmed) {
    return null;
  }
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(trimmed.replaceAll('_', '-'));
  } catch {
    return null;
  }
  if (locale.region === undefined) {
    return null;
  }
  const name = `${locale.language}_${locale.region}.UTF-8`;
  return UTF8_LOCALE_NAME.test(name) ? name : null;
}

function childUtf8Locale(localeDir: string): string {
  const systemLocale = process.env[SYSTEM_LOCALE_ENV];
  if (
    resolved === null ||
    resolved.systemLocale !== systemLocale ||
    resolved.localeDir !== localeDir
  ) {
    resolved = {
      systemLocale,
      localeDir,
      name: utf8LocaleOf(systemLocale, localeDir),
    };
  }
  return resolved.name;
}

/** `env` with a UTF-8 `LANG` when none of `LC_ALL`, `LC_CTYPE`, `LANG` is set. */
export function withUtf8Locale(
  env: NodeJS.ProcessEnv,
  localeDir = SYSTEM_LOCALE_DIR,
): NodeJS.ProcessEnv {
  if (LOCALE_ENV_KEYS.some((key) => env[key])) {
    return env;
  }
  return { ...env, LANG: childUtf8Locale(localeDir) };
}
