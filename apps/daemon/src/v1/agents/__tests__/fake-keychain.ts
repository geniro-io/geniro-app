import type { KeychainCommandRunner } from '../utils/keychain-store';
import type { ManagedCommandResult } from '../utils/managed-command';

/** One `security` call, as the Keychain store hands it to its runner. */
export type KeychainCall = Parameters<KeychainCommandRunner>[0];

export interface FakeKeychain {
  run: KeychainCommandRunner;
  /** The values kept, by `service|account`. */
  items: Map<string, string>;
  calls: KeychainCall[];
}

export function keychainResult(
  partial: Partial<ManagedCommandResult>,
): ManagedCommandResult {
  return { code: 0, stdout: '', stderr: '', timedOut: false, ...partial };
}

function flagValue(args: readonly string[], flag: string): string {
  return args[args.indexOf(flag) + 1] ?? '';
}

/** A fake `security` over an in-memory Keychain, recording every call. */
export function fakeKeychain(): FakeKeychain {
  const items = new Map<string, string>();
  const calls: KeychainCall[] = [];
  const run: KeychainCommandRunner = (call) => {
    calls.push(call);
    const [verb] = call.args;
    if (verb === '-i') {
      const match = /-s (\S+) -a (\S+) -w (\S+)\n$/.exec(call.stdin ?? '');
      if (
        match?.[1] !== undefined &&
        match[2] !== undefined &&
        match[3] !== undefined
      ) {
        items.set(`${match[1]}|${match[2]}`, match[3]);
      }
      return Promise.resolve(keychainResult({}));
    }
    const key = `${flagValue(call.args, '-s')}|${flagValue(call.args, '-a')}`;
    if (verb === 'find-generic-password') {
      const value = items.get(key);
      return Promise.resolve(
        value === undefined
          ? keychainResult({ code: 44 })
          : keychainResult({ stdout: `${value}\n` }),
      );
    }
    if (verb === 'delete-generic-password') {
      return Promise.resolve(
        items.delete(key) ? keychainResult({}) : keychainResult({ code: 44 }),
      );
    }
    return Promise.resolve(keychainResult({ code: 1 }));
  };
  return { run, items, calls };
}
