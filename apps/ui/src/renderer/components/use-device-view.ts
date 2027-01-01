import { useState } from 'react';

import { useLatestCallback } from './use-latest-callback';

/**
 * How a list is drawn on this device, kept in `localStorage` under `key`.
 * `read` makes a whole view of whatever was kept, a field that no longer reads
 * falling back to its default.
 */
export function useDeviceView<View extends object>(
  key: string,
  read: (kept: Partial<Record<keyof View, unknown>>) => View,
): [View, (change: Partial<View>) => void] {
  const [view, setView] = useState(() => read(keptUnder(key)));
  const change = useLatestCallback(
    (next: Partial<View>): void => {
      const changed = { ...view, ...next };
      setView(changed);
      localStorage.setItem(key, JSON.stringify(changed));
    },
    [view],
  );
  return [view, change];
}

function keptUnder<View extends object>(
  key: string,
): Partial<Record<keyof View, unknown>> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    localStorage.removeItem(key);
    return {};
  }
}
