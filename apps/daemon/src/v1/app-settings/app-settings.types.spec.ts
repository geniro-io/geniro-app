import { describe, expect, it } from 'vitest';

import { DEFAULT_COMMIT_ATTRIBUTION } from '../agents/utils/commit-identity';
import {
  CommitAttributionSettingsSchema,
  SettingsPatchInputSchema,
} from './app-settings.types';

describe('commit marking settings', () => {
  it('takes an address template that names each member', () => {
    expect(
      CommitAttributionSettingsSchema.safeParse({
        ...DEFAULT_COMMIT_ATTRIBUTION,
        addressTemplate: 'agents+{member}@example.com',
      }).success,
    ).toBe(true);
  });

  it('refuses an address template without {member}, in the pushed copy and in a change card', () => {
    for (const addressTemplate of [
      'agents@example.com',
      '{team}@bots.example.com',
    ]) {
      expect(
        CommitAttributionSettingsSchema.safeParse({
          ...DEFAULT_COMMIT_ATTRIBUTION,
          addressTemplate,
        }).success,
      ).toBe(false);
      expect(
        SettingsPatchInputSchema.safeParse({
          commitAttribution: { addressTemplate },
        }).success,
      ).toBe(false);
    }
  });
});
