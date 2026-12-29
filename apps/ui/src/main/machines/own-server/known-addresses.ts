import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';

import { hostAndPort, parseSshAddress } from '../../../shared/machines';
import { neutralEnv } from '../../probe-env';
import { resolveBinary } from '../../resolve-binary';
import { ed25519Line } from './ssh-entry';

const execFileAsync = promisify(execFile);

const TIMEOUT_MS = 5_000;
/** Names of one server this Mac has met; each one tried costs the user seconds. */
const MAX_ADDRESSES = 4;

/** What the user's own `ssh` would do for this address: read out of their configuration, nothing is connected to. */
async function settingsFor(
  address: string,
): Promise<ReadonlyMap<string, string>> {
  const target = parseSshAddress(address);
  const ssh = resolveBinary('ssh');
  if (target === null || ssh === null) {
    return new Map();
  }
  const { stdout } = await execFileAsync(
    ssh,
    [
      '-G',
      ...(target.port === null ? [] : ['-p', String(target.port)]),
      '--',
      target.destination,
    ],
    { env: neutralEnv(), timeout: TIMEOUT_MS },
  );
  return new Map(
    stdout.split('\n').map((line): [string, string] => {
      const at = line.indexOf(' ');
      return [line.slice(0, at), line.slice(at + 1)];
    }),
  );
}

/** Where an address leads once the user's configuration had its say: a name of theirs becomes a host and a port. */
export async function resolvedAddress(
  address: string,
): Promise<{ host: string; port: number } | null> {
  const settings = await settingsFor(address).catch(() => null);
  const host = settings?.get('hostname');
  return host === undefined
    ? null
    : { host, port: Number(settings?.get('port') ?? 22) };
}

/**
 * The addresses under which this Mac has met the server that holds `hostKey`,
 * from the lists of known hosts the user's `ssh` reads. A server in a cloud or
 * behind a router knows an address of its own that leads nowhere from here,
 * and the Mac went there by the right one.
 */
export async function knownAddresses(
  hostKey: string,
  near: string,
): Promise<{ host: string; port: number }[]> {
  const settings = await settingsFor(near).catch(() => null);
  const files = ['userknownhostsfile', 'globalknownhostsfile'].flatMap(
    (name) => settings?.get(name)?.split(' ') ?? [],
  );
  const texts = await Promise.all(
    files.map((file) => readFile(file, 'utf8').catch(() => '')),
  );
  return addressesIn(texts.join('\n'), hostKey).slice(0, MAX_ADDRESSES);
}

/** A name kept as a hash cannot be read back, and one with a pattern is no address. */
export function addressesIn(
  knownHosts: string,
  hostKey: string,
): { host: string; port: number }[] {
  const key = ed25519Line(hostKey);
  const found = new Map<string, { host: string; port: number }>();
  for (const line of knownHosts.split('\n')) {
    const [names = '', type, blob] = line.trim().split(/\s+/);
    if (`${type} ${blob}` !== key || /^[@#|]/.test(names)) {
      continue;
    }
    for (const name of names.split(',')) {
      const [, inBrackets, port] = /^\[([^\]]+)\]:(\d+)$/.exec(name) ?? [];
      const at = { host: inBrackets ?? name, port: Number(port ?? 22) };
      const written = hostAndPort(at.host, at.port);
      if (parseSshAddress(written) !== null) {
        found.set(written, at);
      }
    }
  }
  return [...found.values()];
}
