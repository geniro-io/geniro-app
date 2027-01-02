import type { ProcessRegistry } from '../../agents/services/process-registry';
import {
  type ManagedCommandResult,
  runManagedCommand,
} from '../../agents/utils/managed-command';
import { STORED_LOGINS_ONLY } from '../../code-accounts/services/code-tools.service';

/**
 * `gh` and `glab` renew a login while they answer, and one killed in the
 * middle loses it. Longer than `gh` takes by its own limits: a minute for its
 * lock, two for GitHub, one for each of its three turns at the Keychain.
 */
const TIMEOUT_MS = 10 * 60_000;

export type HostCliAnswer = Pick<
  ManagedCommandResult,
  'code' | 'stdout' | 'stderr' | 'spawnError'
>;

export interface HostCliOptions {
  signal?: AbortSignal;
  onOutput?: (line: string) => void;
  env?: Record<string, string>;
  /** For a command that waits for a person. */
  timeoutMs?: number;
  /** Out of reach of the Keychain, where `gh` keeps the login of this Mac whatever folder it is told to use. */
  withoutKeychain?: true;
}

/** Runs the CLI of a host of the code; a secret goes in by `stdin` alone. */
export type HostCliRunner = (
  args: string[],
  stdin?: string,
  options?: HostCliOptions,
) => Promise<HostCliAnswer>;

const NO_KEYCHAIN =
  '(version 1)(allow default)(deny process-exec (literal "/usr/bin/security"))';

export function hostCliRunner(
  name: string,
  program: () => string,
  processes: ProcessRegistry,
): HostCliRunner {
  return (
    args,
    stdin,
    { withoutKeychain, env, timeoutMs = TIMEOUT_MS, ...options } = {},
  ) => {
    const line = [program(), ...args];
    const [command = '', ...rest] =
      withoutKeychain && process.platform === 'darwin'
        ? ['/usr/bin/sandbox-exec', '-p', NO_KEYCHAIN, ...line]
        : line;
    return runManagedCommand({
      ...options,
      label: `machine-login:${name}`,
      command,
      args: rest,
      ...(stdin === undefined ? {} : { stdin }),
      env: {
        ...STORED_LOGINS_ONLY,
        GH_PROMPT_DISABLED: '1',
        GH_NO_UPDATE_NOTIFIER: '1',
        GLAB_CHECK_UPDATE: 'false',
        ...env,
      },
      timeoutMs,
      endGroupOnExit: true,
      processes,
    });
  };
}
