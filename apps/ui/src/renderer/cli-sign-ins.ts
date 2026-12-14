import type { CliDetection, CliKind } from '../shared/contracts';

export interface SignedOutAccount {
  kind: CliKind;
  /** Null for the CLI's own default account. */
  configDir: string | null;
}

export interface AccountLogin extends SignedOutAccount {
  /** What the CLI answered for it; null when that is not known. */
  loggedIn: boolean | null;
}

/** Every account of an installed CLI with its sign-in answer: its default, then each named configuration. */
export function accountLogins(detection: CliDetection): AccountLogin[] {
  if (!detection.found) {
    return [];
  }
  return [
    { kind: detection.kind, configDir: null, loggedIn: detection.loggedIn },
    ...Object.entries(detection.profileLogins ?? {}).map(
      ([configDir, loggedIn]) => ({
        kind: detection.kind,
        configDir,
        loggedIn,
      }),
    ),
  ];
}

/** Whether macOS did not give this account's saved login, so its sign-in is unknown rather than gone. */
export function isLoginUnreadable(
  detection: CliDetection | null | undefined,
  configDir: string | null,
): boolean {
  return configDir === null
    ? detection?.loginUnreadable === true
    : detection?.unreadableProfiles?.includes(configDir) === true;
}

/** Every account an installed CLI said is signed out: its default, then each named configuration. */
export function signedOutAccountRows(
  detection: CliDetection,
): SignedOutAccount[] {
  return accountLogins(detection)
    .filter(({ loggedIn }) => loggedIn === false)
    .map(({ kind, configDir }) => ({ kind, configDir }));
}

export function signedOutAccounts(detection: CliDetection): number {
  return signedOutAccountRows(detection).length;
}
