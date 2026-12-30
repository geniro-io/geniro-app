import type { RemoteDevice } from '../../shared/remote';
import { formatAgo, formatDayAndClock } from '../chats/relative-time';

/** What tells one listed device from another, written as the list on the Mac writes it: in the Mac's time zone. */
export function deviceLines(
  device: RemoteDevice,
  timeZone: string | undefined,
): { used: string; paired: string } {
  const now = Date.now();
  return {
    used: `Used ${formatAgo(device.lastSeenAt, now, timeZone)}`,
    paired: `Paired ${formatDayAndClock(device.pairedAt, now, timeZone)}`,
  };
}

/**
 * The devices a person can tell from each other by what is shown of them. Those
 * that read the same are left out: a wrong pick joins two devices for good,
 * while a new entry can be removed.
 */
export function distinctDevices(
  devices: readonly RemoteDevice[],
  timeZone: string | undefined,
): RemoteDevice[] {
  const text = (device: RemoteDevice): string =>
    Object.values(deviceLines(device, timeZone)).join(' ');
  return devices.filter(
    (device) =>
      !devices.some(
        (other) => other.id !== device.id && text(other) === text(device),
      ),
  );
}
