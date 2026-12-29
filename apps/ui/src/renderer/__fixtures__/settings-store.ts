import {
  applySettingsDeepPatch,
  DEFAULT_SETTINGS,
  type GeniroApi,
  type Settings,
} from '../../shared/contracts';

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

type SettingsChannels = Pick<
  GeniroApi,
  | 'applySettingsChange'
  | 'getSettings'
  | 'onSettingsChanged'
  | 'patchSettings'
  | 'updateSettings'
>;

/**
 * settings.json as main keeps it for every window and device: each write is
 * announced, and `applySettingsChange` refuses a key that moved.
 */
export function createSettingsStore(initial: Partial<Settings> = {}): {
  get: () => Settings;
  /** A write from another device; `announced: false` is one this page never hears of. */
  elsewhere: (
    patch: Partial<Settings>,
    options?: { announced?: boolean },
  ) => void;
  channels: SettingsChannels;
} {
  let stored: Settings = { ...DEFAULT_SETTINGS, ...initial };
  const listeners = new Set<() => void>();
  const write = (patch: Partial<Settings>, announced = true): Settings => {
    stored = { ...stored, ...patch };
    if (announced) {
      for (const listener of [...listeners]) {
        listener();
      }
    }
    return stored;
  };
  return {
    get: () => stored,
    elsewhere: (patch, { announced = true } = {}) => {
      write(patch, announced);
    },
    channels: {
      getSettings: () => Promise.resolve(stored),
      updateSettings: (patch) => Promise.resolve(write(patch)),
      patchSettings: (patch) =>
        Promise.resolve(write(applySettingsDeepPatch(stored, patch))),
      applySettingsChange: ({ patch, expected }) => {
        const keys = Object.keys(patch) as (keyof Settings)[];
        if (!keys.every((key) => same(stored[key], expected[key]))) {
          return Promise.resolve({
            ok: false as const,
            reason: 'changed' as const,
            message: 'moved',
          });
        }
        write(patch);
        return Promise.resolve({ ok: true as const, revision: 'r' });
      },
      onSettingsChanged: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  };
}
