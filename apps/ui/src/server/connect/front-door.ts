import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { neutralEnv } from '../../main/probe-env';
import { resolveBinary } from '../../main/resolve-binary';
import { hostAndPort } from '../../shared/machines';
import { authorizedKeysPath } from './authorized-keys';

const execFileAsync = promisify(execFile);

export interface Door {
  host: string;
  port: number;
}

const SSH_PORT = 22;
const KEYSCAN_TIMEOUT_S = 5;

/**
 * Where whoever typed the command came in: `SSH_CONNECTION` of their session,
 * "client port server port". This computer answers at that address itself, so
 * it is also where the way in is tried. Without one, the console, it is the
 * loopback.
 */
export function doorOf(sshConnection: string): Door {
  const [, , host, port] = sshConnection.trim().split(/\s+/);
  return host === undefined || port === undefined
    ? { host: '127.0.0.1', port: SSH_PORT }
    : { host, port: Number(port) };
}

/** The address a Mac is told when nobody named one: the way this session came in, else the first one of a network. */
export function addressOf(sshConnection: string): Door {
  const door = doorOf(sshConnection);
  if (door.host !== '127.0.0.1') {
    return door;
  }
  const own = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .find(({ family, internal }) => family === 'IPv4' && !internal);
  return { host: own?.address ?? door.host, port: door.port };
}

/** The ed25519 key sshd answers with at `door`, as 32 bytes in base64url. */
export async function hostKeyAt({ host, port }: Door): Promise<string> {
  const keyscan = resolveBinary('ssh-keyscan');
  if (keyscan === null) {
    throw new Error(
      'ssh-keyscan is missing here. Install it: sudo apt install openssh-client',
    );
  }
  const { stdout } = await execFileAsync(
    keyscan,
    [
      '-T',
      String(KEYSCAN_TIMEOUT_S),
      '-t',
      'ed25519',
      '-p',
      String(port),
      '--',
      host,
    ],
    { env: neutralEnv(), timeout: 2 * KEYSCAN_TIMEOUT_S * 1_000 },
  ).catch(() => ({ stdout: '' }));
  const [, blob] = / ssh-ed25519 ([A-Za-z0-9+/=]+)/.exec(stdout) ?? [];
  if (blob === undefined) {
    throw new Error(
      `No SSH server with an ed25519 key answers at ${hostAndPort(host, port)}. If yours listens elsewhere, name it: geniro connect --address host:port`,
    );
  }
  return Buffer.from(blob, 'base64').subarray(-32).toString('base64url');
}

const CONFIG = '/etc/ssh/sshd_config';
/** What of sshd's settings can keep a key of ours out, or its tunnel shut. */
const DECIDING =
  /^\s*(?:PubkeyAuthentication|AuthorizedKeysFile|AuthorizedKeysCommand|AuthenticationMethods|AllowUsers|DenyUsers|AllowGroups|DenyGroups|AllowTcpForwarding|DisableForwarding|PermitOpen|PubkeyAcceptedAlgorithms|PubkeyAcceptedKeyTypes)\s/i;

/** What may be why sshd refused, in the user's own terms: what sshd ignores a file of keys for, and its settings that decide. */
export function whyRefused(): string[] {
  return [...openToOthers(), ...decidingSettings()];
}

/** sshd reads no keys out of a file or a folder another user could change. */
function openToOthers(): string[] {
  const keys = authorizedKeysPath();
  return [homedir(), dirname(keys), keys].flatMap((path) => {
    const mode = statSync(path, { throwIfNoEntry: false })?.mode ?? 0;
    return (mode & 0o022) === 0
      ? []
      : [
          `Others can change ${path}, so sshd ignores the keys in it: chmod go-w '${path}'`,
        ];
  });
}

function decidingSettings(): string[] {
  const more = `${CONFIG}.d`;
  let files = [CONFIG];
  try {
    files = [
      ...files,
      ...readdirSync(more)
        .filter((name) => name.endsWith('.conf'))
        .map((name) => join(more, name)),
    ];
  } catch {
    // An older sshd has no such folder.
  }
  return files.flatMap((file) => {
    try {
      return readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => DECIDING.test(line))
        .map((line) => `${file}: ${line.trim()}`);
    } catch {
      return [`${file} could not be read. Look at it as root.`];
    }
  });
}
