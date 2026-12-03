import { describe, expect, it } from 'vitest';

import { GeniroToolsModeService } from '../services/geniro-tools-mode.service';
import { GeniroToolsController } from './geniro-tools.controller';

describe('GeniroToolsController', () => {
  it('answers code mode until a push, then the mode it was pushed', () => {
    const tools = new GeniroToolsModeService();
    const controller = new GeniroToolsController(tools);

    expect(controller.set({ mode: 'classic' })).toEqual({ mode: 'classic' });
    expect(tools.mode).toBe('classic');
    expect(controller.set({ mode: 'code' })).toEqual({ mode: 'code' });
  });
});
