import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS } from '../shared/contracts';
import {
  APP_SETTINGS_FIELDS,
  appSettingsSnapshotOf,
  refusedRemoteSettingsKeys,
} from './app-settings';
import { appSettingsPatchSchema } from './ipc-schemas';

describe('app settings snapshot', () => {
  it('carries the agent-facing fields and none of the machine ones', () => {
    const { settings } = appSettingsSnapshotOf(DEFAULT_SETTINGS);

    expect(Object.keys(settings).sort()).toEqual(
      [...APP_SETTINGS_FIELDS].sort(),
    );
    expect(settings).not.toHaveProperty('cliPaths');
    expect(settings).not.toHaveProperty('daemonInspect');
    expect(settings).not.toHaveProperty('sharing');
  });

  it('changes its revision when a carried field changes, and not for one it does not carry', () => {
    const base = appSettingsSnapshotOf(DEFAULT_SETTINGS).revision;

    expect(
      appSettingsSnapshotOf({ ...DEFAULT_SETTINGS, theme: 'dark' }).revision,
    ).not.toBe(base);
    expect(
      appSettingsSnapshotOf({
        ...DEFAULT_SETTINGS,
        cliPaths: { claude: '/usr/local/bin/claude' },
      }).revision,
    ).toBe(base);
  });

  it('gives the same revision for the same values whatever the key order', () => {
    const reordered = Object.fromEntries(
      Object.entries(DEFAULT_SETTINGS).reverse(),
    ) as typeof DEFAULT_SETTINGS;

    expect(appSettingsSnapshotOf(reordered).revision).toBe(
      appSettingsSnapshotOf(DEFAULT_SETTINGS).revision,
    );
  });
});

describe('app settings patch', () => {
  it('accepts a whitelisted field and refuses one outside the whitelist', () => {
    expect(appSettingsPatchSchema.safeParse({ theme: 'dark' }).success).toBe(
      true,
    );
    expect(appSettingsPatchSchema.safeParse({ cliPaths: {} }).success).toBe(
      false,
    );
    expect(
      appSettingsPatchSchema.safeParse({
        semanticSearch: DEFAULT_SETTINGS.semanticSearch,
      }).success,
    ).toBe(true);
  });
});

describe('remote refusal of a card change', () => {
  it('names the patched keys the phone may not set', () => {
    expect(
      refusedRemoteSettingsKeys({
        lessons: { mode: 'off' },
        suggestedReplies: { enabled: false },
        theme: 'dark',
      }),
    ).toEqual(['lessons', 'suggestedReplies']);
    expect(refusedRemoteSettingsKeys({ theme: 'dark' })).toEqual([]);
  });
});
