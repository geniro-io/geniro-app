import { describe, expect, it } from 'vitest';

import { MEMORY_SETTINGS } from './catalog/memory';
import { settingPath } from './settings-nav';

describe('settingPath', () => {
  it('names the section and the tab a row stands on', () => {
    expect(settingPath(MEMORY_SETTINGS.agentNotes)).toBe('Memory › Settings');
  });

  it('names only the section for an entry that is the tab itself', () => {
    expect(settingPath(MEMORY_SETTINGS.waitingForReview)).toBe('Memory');
  });
});
