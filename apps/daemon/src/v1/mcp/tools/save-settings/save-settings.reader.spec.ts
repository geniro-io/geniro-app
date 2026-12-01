import { describe, expect, it } from 'vitest';

import { readSaveSettingsArgs } from './save-settings.reader';

describe('readSaveSettingsArgs', () => {
  it('reads a patch over the whitelisted settings', () => {
    expect(readSaveSettingsArgs({ theme: 'dark' })).toEqual({
      ok: true,
      query: { theme: 'dark' },
    });
  });

  it('refuses an empty patch, and a field outside the whitelist', () => {
    expect(readSaveSettingsArgs({})).toMatchObject({ ok: false });
    expect(readSaveSettingsArgs({ cliPaths: {} })).toMatchObject({ ok: false });
  });
});
