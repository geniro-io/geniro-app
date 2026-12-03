import { describe, expect, it } from 'vitest';

import { GeniroToolsModeService } from './geniro-tools-mode.service';

describe('GeniroToolsModeService', () => {
  it('offers code mode until Electron has pushed a mode', () => {
    const service = new GeniroToolsModeService();

    expect(service.mode).toBe('code');
  });

  it('replaces the mode with each push', () => {
    const service = new GeniroToolsModeService();

    service.set('classic');
    expect(service.mode).toBe('classic');

    service.set('code');
    expect(service.mode).toBe('code');
  });
});
