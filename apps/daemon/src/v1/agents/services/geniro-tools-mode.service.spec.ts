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

  it('offers no bridges until a push turns one on', () => {
    const service = new GeniroToolsModeService();

    expect(service.bridges).toEqual({ files: false });

    service.set('code', { files: true });
    expect(service.bridges).toEqual({ files: true });

    service.set('code');
    expect(service.bridges).toEqual({ files: false });
  });

  it('offers no bridges in classic mode, whatever was pushed', () => {
    const service = new GeniroToolsModeService();

    service.set('classic', { files: true });

    expect(service.bridges).toEqual({ files: false });
  });
});
