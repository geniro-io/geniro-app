import { execFile } from 'node:child_process';
import type { NetworkInterfaceInfo } from 'node:os';

/** The shape `os.networkInterfaces()` returns — injected so a spec needs no real machine. */
export type NetworkInterfaces = NodeJS.Dict<NetworkInterfaceInfo[]>;

const LINK_LOCAL_IPV4 = /^169\.254\./;

/** Non-internal, non-link-local IPv4 addresses across every interface. */
export function lanAddresses(interfaces: NetworkInterfaces): string[] {
  const addresses: string[] = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) {
      continue;
    }
    for (const entry of entries) {
      if (entry.family !== 'IPv4') {
        continue;
      }
      if (entry.internal) {
        continue;
      }
      if (LINK_LOCAL_IPV4.test(entry.address)) {
        continue;
      }
      addresses.push(entry.address);
    }
  }
  return addresses;
}

const SCUTIL_TIMEOUT_MS = 2_000;

/** The name macOS publishes over Bonjour, without `.local`; null when it cannot be read. */
export function readBonjourName(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      '/usr/sbin/scutil',
      ['--get', 'LocalHostName'],
      { encoding: 'utf8', timeout: SCUTIL_TIMEOUT_MS },
      (err, stdout) => {
        const name = err ? '' : stdout.trim();
        resolve(name === '' ? null : name);
      },
    );
  });
}

/**
 * The `<name>.local` macOS already publishes over Bonjour with no help from
 * this app — nothing here registers or advertises anything, it only spells the
 * address out.
 *
 * `hostname` is that name only while it ends in `.local`: a router can hand the
 * Mac one of its own (`mac.lan`, `macbook.fritz.box`), and then the published
 * name is `bonjourName`, or at worst the hostname's first label.
 */
export function hostLocalName(
  hostname: string,
  bonjourName: string | null = null,
): string | null {
  const trimmed = hostname.trim().toLowerCase();
  if (trimmed.endsWith('.local')) {
    return trimmed === '.local' ? null : trimmed;
  }
  const base =
    bonjourName?.trim().toLowerCase() || (trimmed.split('.')[0] ?? '');
  return base === '' || base === 'localhost' ? null : `${base}.local`;
}

export interface RemoteLinks {
  /** `http://<name>.local:<port>` — the primary link. */
  hostUrl: string | null;
  /** `http://<lan-ipv4>:<port>` — the fallback, for a network where `.local` does not resolve. */
  addressUrl: string | null;
}

export interface BuildRemoteLinksInput {
  hostname: string;
  /** The name `scutil` answers, see {@link readBonjourName}. */
  bonjourName?: string | null;
  interfaces: NetworkInterfaces;
}

/** The two URLs Settings shows. Both `null` when nothing can be built. */
export function buildRemoteLinks(
  port: number,
  { hostname, bonjourName, interfaces }: BuildRemoteLinksInput,
): RemoteLinks {
  const name = hostLocalName(hostname, bonjourName);
  const hostUrl = name ? `http://${name}:${port}` : null;

  // The FIRST reachable address, not every one — Settings shows one fallback
  // link, not a list, and the earliest-enumerated interface is ordinarily
  // the one macOS itself prefers for outbound traffic.
  const [address] = lanAddresses(interfaces);
  const addressUrl = address ? `http://${address}:${port}` : null;

  return { hostUrl, addressUrl };
}
