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
import { DEVICE_MAX_SIGN_INS } from './remote.types';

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
  host?: string;
}

/** Where a request came to: one of this Mac's home addresses, or the public link open now. */
export interface SignInAddress {
  host: string;
  home: boolean;
}

/** One browser's session on one address. */
interface SignIn {
  /**
   * The session token's hash, never the token. The file sits in userData
   * beside `daemon.json`, and a readable token is a standing key to the whole
   * daemon; a hash cannot be replayed.
   */
  tokenHash: string;
  /** The one address it works on; null for one made before addresses were kept, until its first use. */
  host: string | null;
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

function parseSignIn(candidate: unknown): SignIn | null {
  if (typeof candidate !== 'object' || candidate === null) {
    return null;
  }
  const { tokenHash, host, createdAt, lastSeenAt } = candidate as Record<
    string,
    unknown
  >;
  if (!isNonEmptyString(tokenHash) || !SHA256_HEX.test(tokenHash)) {
    return null;
  }
  if (host !== null && !isNonEmptyString(host)) {
    return null;
  }
  if (!isIsoTimestamp(createdAt) || !isIsoTimestamp(lastSeenAt)) {
    return null;
  }
  return { tokenHash, host, createdAt, lastSeenAt };
}

/**
 * One entry salvaged from the on-disk record, or null. Mirrors
 * `settings.ts`'s `salvageList`: a field that fails its shape check costs
 * only this entry, never the whole file. An entry written before a device held
 * several sign-ins carries its one session on itself.
 */
function parseDevice(candidate: unknown): DeviceRecord | null {
  if (typeof candidate !== 'object' || candidate === null) {
    return null;
  }
  const record = candidate as Record<string, unknown>;
  const { id, label, pairedAt } = record;
  if (!isNonEmptyString(id)) {
    return null;
  }
  if (typeof label !== 'string') {
    return null;
  }
  if (!isIsoTimestamp(pairedAt)) {
    return null;
  }
  const signIns = (
    Array.isArray(record.signIns)
      ? record.signIns
      : [{ ...record, host: null, createdAt: pairedAt }]
  ).flatMap((entry: unknown) => parseSignIn(entry) ?? []);
  return signIns.length === 0 ? null : { id, label, pairedAt, signIns };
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
  const salvaged: DeviceRecord[] = [];
  const seen = new Set<string>();
  for (const candidate of raw) {
    const device = parseDevice(candidate);
    if (!device || seen.has(device.id)) {
      continue;
    }
    seen.add(device.id);
    salvaged.push(device);
  }
  return salvaged;
}

/**
 * Atomic write at 0600. The mode is set at CREATION of the temp file, never
 * via a later chmod — a write-then-chmod leaves a window where the file
 * (holding token hashes) is world-readable.
 */
function writeDevicesFile(filePath: string, devices: DeviceRecord[]): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  writeFileSync(tmp, JSON.stringify(devices, null, 2), { mode: 0o600 });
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
    const device: DeviceRecord = {
      id: randomUUID(),
      label: input.label.trim(),
      pairedAt: timestamp,
      signIns: [
        {
          tokenHash: hashToken(input.token),
          host: input.host ?? null,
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

  /** Marks the device, and the sign-in it came by, as used now. */
  touch(token: string): void {
    this.updateSignIn(token, (signIn) => ({
      ...signIn,
      lastSeenAt: this.now(),
    }));
  }

  /** Returns whether a device was actually removed. */
  revoke(id: string): boolean {
    const devices = readDevicesFile(this.filePath);
    const next = devices.filter((device) => device.id !== id);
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

  /** Hands every sign-in of one device to another and drops its row; false when either is gone. */
  join(id: string, intoId: string): boolean {
    const devices = readDevicesFile(this.filePath);
    const from = devices.find((device) => device.id === id);
    const into = devices.find((device) => device.id === intoId);
    if (from === undefined || into === undefined || from === into) {
      return false;
    }
    into.signIns = [...from.signIns, ...into.signIns]
      .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))
      .slice(0, DEVICE_MAX_SIGN_INS);
    writeDevicesFile(
      this.filePath,
      devices.filter((device) => device !== from),
    );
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
        device.signIns[index] = change(current);
        writeDevicesFile(this.filePath, devices);
        return;
      }
    }
  }
}
