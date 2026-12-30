import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

import type { RemoteDevice } from '../../shared/remote';
import {
  DEVICE_MAX_PUBLIC_SIGN_INS,
  DEVICE_USED_EVERY_MS,
} from './remote.types';

/**
 * Options-as-test-seams: the caller (main, over `app.getPath('userData')`)
 * decides the path, so a spec needs no Electron. `now` is likewise
 * injectable — every timestamp this module writes goes through it.
 */
export interface DeviceRegistryOptions {
  filePath: string;
  now?: () => string;
}

export interface AddDeviceInput {
  /** The raw session token, as `Pairing.mintSessionToken()` produced it. Never stored. */
  token: string;
  label: string;
  /** The address it signs in on; left out, the first home address it is used on. */
  address?: SignInAddress;
}

/** Where a request came to: one of this Mac's home addresses, or the public link open now. */
export interface SignInAddress {
  host: string;
  home: boolean;
}

/** One browser's session on one address. */
interface SignIn {
  /** Its row in the file: the id its device had until it joined another. */
  id: string;
  /**
   * The session token's hash, never the token. The file sits in userData
   * beside `daemon.json`, and a readable token is a standing key to the whole
   * daemon; a hash cannot be replayed.
   */
  tokenHash: string;
  /** The one address it works on; null for one made before addresses were kept, until its first use. */
  host: string | null;
  /** Whether that address is this Mac's own on its network, not a public link. */
  home: boolean;
  createdAt: string;
  lastSeenAt: string;
}

interface DeviceRecord {
  id: string;
  label: string;
  pairedAt: string;
  signIns: SignIn[];
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isIsoTimestamp(value: unknown): value is string {
  return isNonEmptyString(value) && !Number.isNaN(Date.parse(value));
}

function latest(times: readonly string[]): string {
  return times.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
}

/** One row of the file: a sign-in, and the device it belongs to. */
interface SignInRow {
  device: string;
  label: string;
  pairedAt: string;
  signIn: SignIn;
}

/**
 * One row salvaged from the on-disk record, or null. Mirrors
 * `settings.ts`'s `salvageList`: a field that fails its shape check costs
 * only this row, never the whole file. A row an older version wrote names
 * neither a device nor an address: it is a device of its own.
 */
function parseRow(candidate: unknown): SignInRow | null {
  if (typeof candidate !== 'object' || candidate === null) {
    return null;
  }
  const record = candidate as Record<string, unknown>;
  const { id, tokenHash, label, pairedAt, lastSeenAt } = record;
  const { device = id, host = null, createdAt = pairedAt } = record;
  if (!isNonEmptyString(id) || !isNonEmptyString(device)) {
    return null;
  }
  if (!isNonEmptyString(tokenHash) || !SHA256_HEX.test(tokenHash)) {
    return null;
  }
  if (typeof label !== 'string') {
    return null;
  }
  if (host !== null && !isNonEmptyString(host)) {
    return null;
  }
  if (
    !isIsoTimestamp(pairedAt) ||
    !isIsoTimestamp(createdAt) ||
    !isIsoTimestamp(lastSeenAt)
  ) {
    return null;
  }
  const home = host === null || record.home === true;
  return {
    device,
    label,
    pairedAt,
    signIn: { id, tokenHash, host, home, createdAt, lastSeenAt },
  };
}

/**
 * An unreadable or malformed file reads as EMPTY — the safe direction, since
 * the only thing this file authorises is admitting a device onto the LAN
 * gateway. Ids are de-duplicated (first occurrence wins), the same guard
 * `salvageList` applies to the other hand-written settings lists.
 */
function readDevicesFile(filePath: string): DeviceRecord[] {
  if (!existsSync(filePath)) {
    return [];
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) {
    return [];
  }
  const devices = new Map<string, DeviceRecord>();
  const seen = new Set<string>();
  for (const candidate of raw) {
    const row = parseRow(candidate);
    if (!row || seen.has(row.signIn.id)) {
      continue;
    }
    seen.add(row.signIn.id);
    const { device: id, label, pairedAt, signIn } = row;
    const device = devices.get(id);
    if (device === undefined) {
      devices.set(id, { id, label, pairedAt, signIns: [signIn] });
    } else {
      device.signIns.push(signIn);
    }
  }
  return [...devices.values()];
}

/**
 * Atomic write at 0600. The mode is set at CREATION of the temp file, never
 * via a later chmod — a write-then-chmod leaves a window where the file
 * (holding token hashes) is world-readable.
 *
 * One row a sign-in, each a whole device to a version from before a device
 * held several: such a version, put back, reads every row, lets every phone in
 * and keeps the rows when it writes, dropping only the keys it does not know.
 */
function writeDevicesFile(filePath: string, devices: DeviceRecord[]): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  const rows = devices.flatMap(({ id: device, label, pairedAt, signIns }) =>
    signIns.map((signIn) => ({ ...signIn, label, pairedAt, device })),
  );
  writeFileSync(tmp, JSON.stringify(rows, null, 2), { mode: 0o600 });
  renameSync(tmp, filePath);
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function toDevice({
  id,
  label,
  pairedAt,
  signIns,
}: DeviceRecord): RemoteDevice {
  return {
    id,
    label,
    pairedAt,
    lastSeenAt: latest(signIns.map((signIn) => signIn.lastSeenAt)),
  };
}

/** When the device last paired: its place in the list, which using it never moves. */
function lastSignedInAt({ signIns }: DeviceRecord): number {
  return Date.parse(latest(signIns.map((signIn) => signIn.createdAt)));
}

/**
 * The paired devices, persisted at `<userData>/remote-devices.json`. A device
 * holds one sign-in per address and browser it paired on; no sign-in and no
 * hash ever leaves this class.
 */
export class DeviceRegistry {
  private readonly filePath: string;
  private readonly now: () => string;

  constructor(options: DeviceRegistryOptions) {
    this.filePath = options.filePath;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  add(input: AddDeviceInput): RemoteDevice {
    const devices = readDevicesFile(this.filePath);
    const timestamp = this.now();
    const id = randomUUID();
    const device: DeviceRecord = {
      id,
      label: input.label.trim(),
      pairedAt: timestamp,
      signIns: [
        {
          id,
          tokenHash: hashToken(input.token),
          host: input.address?.host ?? null,
          home: input.address?.home ?? true,
          createdAt: timestamp,
          lastSeenAt: timestamp,
        },
      ],
    };
    devices.unshift(device);
    writeDevicesFile(this.filePath, devices);
    return toDevice(device);
  }

  /** The device that paired last first. */
  list(): RemoteDevice[] {
    return readDevicesFile(this.filePath)
      .sort((a, b) => lastSignedInAt(b) - lastSignedInAt(a))
      .map(toDevice);
  }

  /** Marks the device, and the sign-in it came by, as used now; written at most once in {@link DEVICE_USED_EVERY_MS}. */
  touch(token: string): void {
    const now = this.now();
    this.updateSignIn(token, (signIn) =>
      Math.abs(Date.parse(now) - Date.parse(signIn.lastSeenAt)) <
      DEVICE_USED_EVERY_MS
        ? signIn
        : { ...signIn, lastSeenAt: now },
    );
  }

  /** Removes the devices in one write, so a failure removes none; returns whether any was there. */
  revoke(ids: readonly string[]): boolean {
    const devices = readDevicesFile(this.filePath);
    const next = devices.filter((device) => !ids.includes(device.id));
    if (next.length === devices.length) {
      return false;
    }
    writeDevicesFile(this.filePath, next);
    return true;
  }

  /**
   * The device this token signs in on this address, or null. A sign-in made
   * before addresses were kept is bound to the first home address it is used
   * on, and never to a public one: the link it may have been made on is closed.
   */
  signedIn(token: string, address: SignInAddress): RemoteDevice | null {
    const hash = hashToken(token);
    const device = readDevicesFile(this.filePath).find(({ signIns }) =>
      signIns.some((signIn) => signIn.tokenHash === hash),
    );
    const signIn = device?.signIns.find((entry) => entry.tokenHash === hash);
    if (device === undefined || signIn === undefined) {
      return null;
    }
    if (signIn.host === null && address.home) {
      this.updateSignIn(token, (entry) => ({ ...entry, host: address.host }));
      return toDevice(device);
    }
    return signIn.host === address.host ? toDevice(device) : null;
  }

  /**
   * Moves this one sign-in to another device, and drops the row it leaves
   * empty; false when either is gone. Every public link is an address of its
   * own, so those are capped, the least recently used going first; a sign-in
   * at home is never dropped for them.
   */
  join(token: string, intoId: string): boolean {
    const hash = hashToken(token);
    const devices = readDevicesFile(this.filePath);
    const from = devices.find(({ signIns }) =>
      signIns.some((signIn) => signIn.tokenHash === hash),
    );
    const moved = from?.signIns.find((signIn) => signIn.tokenHash === hash);
    const into = devices.find((device) => device.id === intoId);
    if (!from || !moved || !into || from === into) {
      return false;
    }
    from.signIns = from.signIns.filter((signIn) => signIn !== moved);
    const signIns = [moved, ...into.signIns];
    const onLinks = signIns
      .filter((signIn) => !signIn.home)
      .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
    const dropped = onLinks.slice(DEVICE_MAX_PUBLIC_SIGN_INS);
    into.signIns = signIns.filter((signIn) => !dropped.includes(signIn));
    writeDevicesFile(this.filePath, devices);
    return true;
  }

  private updateSignIn(
    token: string,
    change: (signIn: SignIn) => SignIn,
  ): void {
    const hash = hashToken(token);
    const devices = readDevicesFile(this.filePath);
    for (const device of devices) {
      const index = device.signIns.findIndex(
        (signIn) => signIn.tokenHash === hash,
      );
      const current = device.signIns[index];
      if (current !== undefined) {
        const next = change(current);
        if (next !== current) {
          device.signIns[index] = next;
          writeDevicesFile(this.filePath, devices);
        }
        return;
      }
    }
  }
}
