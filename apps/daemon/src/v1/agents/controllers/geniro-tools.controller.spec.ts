import { describe, expect, it } from 'vitest';

import { GeniroToolsModeService } from '../services/geniro-tools-mode.service';
import { GeniroToolsController } from './geniro-tools.controller';

describe('GeniroToolsController', () => {
  it('hands the pushed mode to the service and answers what the service now holds', () => {
    const tools = new GeniroToolsModeService();
    const controller = new GeniroToolsController(tools);

    expect(controller.set({ mode: 'classic' })).toEqual({
      mode: 'classic',
      bridges: { files: false, shell: false },
    });
    expect(tools.mode).toBe('classic');
  });

  it('hands the pushed bridges to the service', () => {
    const tools = new GeniroToolsModeService();
    const controller = new GeniroToolsController(tools);

    expect(
      controller.set({ mode: 'code', bridges: { files: true, shell: true } }),
    ).toEqual({
      mode: 'code',
      bridges: { files: true, shell: true },
    });
    expect(tools.bridges).toEqual({ files: true, shell: true });
  });
});
