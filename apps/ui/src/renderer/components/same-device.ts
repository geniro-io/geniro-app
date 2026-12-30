import type { RemoteDevice } from '../../shared/remote';
import { formatAgo, formatDayAndClock } from '../chats/relative-time';

export function usedLine(device: RemoteDevice): string {
  return `Used ${formatAgo(device.lastSeenAt)}`;
}

export function pairedLine(device: RemoteDevice): string {
  return `Paired ${formatDayAndClock(device.pairedAt)}`;
}

/**
 * The devices a person can tell from each other by what is shown of them. Those
 * that read the same are left out: a wrong pick joins two devices for good,
 * while a new entry can be removed.
 */
export function distinctDevices(
  devices: readonly RemoteDevice[],
): RemoteDevice[] {
  const text = (device: RemoteDevice): string =>
    `${usedLine(device)} ${pairedLine(device)}`;
  return devices.filter(
    (device) =>
      !devices.some(
        (other) => other.id !== device.id && text(other) === text(device),
      ),
  );
}
