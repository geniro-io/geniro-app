import { accountLogins, isLoginUnreadable } from '../shared/cli-sign-ins';
import type { CliDetection, CliKind } from '../shared/contracts';
import { DaemonConfigPush } from './daemon-config-push';

/** What one account's CLI said of its login; `unknown` when nobody could tell. */
export type AccountLogin =
  'signed-in' | 'signed-out' | 'unreadable' | 'unknown';

/** The body of `PUT /v1/auth/accounts/readings`. */
export interface AccountReadings {
  /** When the detection began, so the daemon can tell it from newer evidence. */
  at: number;
  accounts: {
    agent: CliKind;
    configDir: string | null;
    login: AccountLogin;
  }[];
}

/** How old a detection may be to count as the first reading of a daemon that just came up. */
export const FIRST_READING_MAX_AGE_MS = 30_000;

function loginOf(loggedIn: boolean | null, unreadable: boolean): AccountLogin {
  if (unreadable) {
    return 'unreadable';
  }
  if (loggedIn === null) {
    return 'unknown';
  }
  return loggedIn ? 'signed-in' : 'signed-out';
}

/** Every account of the CLIs a detection found, with what it said of its login. */
export function accountReadingsOf(
  detections: readonly CliDetection[],
  at: number,
): AccountReadings {
  return {
    at,
    accounts: detections.flatMap((detection) =>
      accountLogins(detection).map(({ kind, configDir, loggedIn }) => ({
        agent: kind,
        configDir,
        login: loginOf(loggedIn, isLoginUnreadable(detection, configDir)),
      })),
    ),
  };
}

/**
 * Hands the daemon each reading of the CLIs' logins
 * (`PUT /v1/auth/accounts/readings`) — see {@link DaemonConfigPush}. Main sends
 * it, not the window, so a reading a paired phone asked for counts too.
 *
 * TWIN PARSER: `AccountReadingsSchema` in `apps/daemon/src/v1/auth/auth.types.ts`.
 */
export class AccountReadingsPush extends DaemonConfigPush<AccountReadings> {
  constructor(
    report: (message: string) => void,
    fetchImpl: typeof fetch = fetch,
  ) {
    super(
      {
        path: '/v1/auth/accounts/readings',
        what: "the agents' sign-in reading",
        untilSaved: 'the daemon keeps what it knew until the next reading',
      },
      report,
      fetchImpl,
    );
  }
}
