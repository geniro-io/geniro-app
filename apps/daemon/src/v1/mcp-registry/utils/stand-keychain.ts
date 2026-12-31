import type { KeychainCommandRunner } from '../../agents/utils/keychain-store';

const ADD = /^add-generic-password -U -s (\S+) -a (\S+) -w (\S+)$/;
const NOT_FOUND = 44;

/** A stand's sign-ins, kept in memory: it has no login Keychain and never touches the user's. */
export function standKeychain(): KeychainCommandRunner {
  const items = new Map<string, string>();
  const valueOf = (args: readonly string[], flag: string): string =>
    args[args.indexOf(flag) + 1] ?? '';
  const result = (code: number, stdout = '') =>
    Promise.resolve({ code, stdout, stderr: '', timedOut: false });
  return ({ args, stdin }) => {
    if (args[0] === '-i') {
      for (const line of (stdin ?? '').split('\n')) {
        const [, service, account, value] = ADD.exec(line) ?? [];
        if (value !== undefined) {
          items.set(`${service}|${account}`, value);
        }
      }
      return result(0);
    }
    const key = `${valueOf(args, '-s')}|${valueOf(args, '-a')}`;
    if (args[0] === 'delete-generic-password') {
      return result(items.delete(key) ? 0 : NOT_FOUND);
    }
    const value = items.get(key);
    return value === undefined ? result(NOT_FOUND) : result(0, `${value}\n`);
  };
}
