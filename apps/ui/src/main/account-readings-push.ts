import { accountLogins, isLoginUnreadable } from '../shared/cli-sign-ins';
import type { CliDetection, CliKind, DaemonHandle } from '../shared/contracts';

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

const EXCHANGE_TIMEOUT_MS = 3_000;

const DETECTED: Record<
  AccountLogin,
  { loggedIn: boolean | null; unreadable: boolean } | null
> = {
  'signed-in': { loggedIn: true, unreadable: false },
  'signed-out': { loggedIn: false, unreadable: false },
  unreadable: { loggedIn: null, unreadable: true },
  unknown: null,
};

/** `detections` with each account's login as the daemon knows it; one it knows nothing of keeps what its CLI said. */
export function withKnownLogins(
  detections: readonly CliDetection[],
  known: AccountReadings['accounts'],
): CliDetection[] {
  const loginOfAccount = new Map(
    known.map(({ agent, configDir, login }) => [
      JSON.stringify([agent, configDir]),
      DETECTED[login],
    ]),
  );
  return detections.map((detection) => {
    const read = accountLogins(detection).map(({ configDir, loggedIn }) => ({
      configDir,
      ...(loginOfAccount.get(JSON.stringify([detection.kind, configDir])) ?? {
        loggedIn,
        unreadable: isLoginUnreadable(detection, configDir),
      }),
    }));
    const own = read.find(({ configDir }) => configDir === null);
    if (own === undefined) {
      return detection;
    }
    const {
      loginUnreadable: _own,
      unreadableProfiles: _named,
      ...rest
    } = detection;
    const refused = read.flatMap(({ configDir, unreadable }) =>
      configDir !== null && unreadable ? [configDir] : [],
    );
    return {
      ...rest,
      loggedIn: own.loggedIn,
      ...(own.unreadable ? { loginUnreadable: true } : {}),
      ...(detection.profileLogins === undefined
        ? {}
        : {
            profileLogins: Object.fromEntries(
              read.flatMap(({ configDir, loggedIn }) =>
                configDir === null ? [] : [[configDir, loggedIn]],
              ),
            ),
          }),
      ...(refused.length > 0 ? { unreadableProfiles: refused } : {}),
    };
  });
}

/**
 * Hands the daemon a reading of the CLIs' logins and answers it as the daemon
 * knows those accounts then (`PUT /v1/auth/accounts/readings`), so a newer
 * refusal or sign-in reads the same in Settings, onboarding and teams as in a
 * chat. Without a daemon that answers, the reading stands as it was taken.
 *
 * TWIN PARSER: `AccountReadingsSchema` and `KnownAccountsSchema` in
 * `apps/daemon/src/v1/auth/auth.types.ts`.
 */
export async function shareAccountReadings(
  handle: DaemonHandle | null,
  { detections, at }: { detections: CliDetection[]; at: number },
  report: (message: string) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<CliDetection[]> {
  if (handle === null) {
    return detections;
  }
  try {
    const response = await fetchImpl(
      `http://${handle.host}:${handle.port}/v1/auth/accounts/readings`,
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${handle.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(accountReadingsOf(detections, at)),
        signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      throw new Error(`it answered ${response.status}`);
    }
    const { accounts } = (await response.json()) as Pick<
      AccountReadings,
      'accounts'
    >;
    return withKnownLogins(detections, accounts);
  } catch (error) {
    report(
      `the daemon did not take the agents' sign-in reading: ${error instanceof Error ? error.message : String(error)}`,
    );
    return detections;
  }
}
