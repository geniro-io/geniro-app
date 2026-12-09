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

  it('offers reading, commands and edits until a push says otherwise, as settings default to', () => {
    const service = new GeniroToolsModeService();

    expect(service.bridges).toEqual({ files: true, shell: true, edits: true });

    service.set('code', { files: true, shell: false, edits: false });
    expect(service.bridges).toEqual({
      files: true,
      shell: false,
      edits: false,
    });

    service.set('code');
    expect(service.bridges).toEqual({ files: true, shell: true, edits: true });
  });

  it('offers no bridge a push turned off', () => {
    const service = new GeniroToolsModeService();

    service.set('code', { files: false, shell: false });

    expect(service.bridges).toEqual({ files: false, shell: false });
  });

  it('offers the shell bridge on its own switch', () => {
    const service = new GeniroToolsModeService();

    service.set('code', { files: false, shell: true });

    expect(service.bridges).toEqual({ files: false, shell: true });
  });

  it('offers no bridges in classic mode, whatever was pushed', () => {
    const service = new GeniroToolsModeService();

    service.set('classic', { files: true, shell: true });

    expect(service.bridges).toEqual({ files: false, shell: false });
  });
});
