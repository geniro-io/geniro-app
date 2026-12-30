import { describe, expect, it } from 'vitest';

import { AgentOptionsService } from './agent-options.service';

describe('AgentOptionsService', () => {
  it('hands a turn the run’s own copy until Electron has pushed the switches', () => {
    const service = new AgentOptionsService();

    expect(
      service.forTurn('claude', { claude: { browserTools: true } }, 'run-1'),
    ).toEqual({ browserTools: true });
  });

  it('hands a turn the pushed switches, and ignores the run’s copy once pushed', () => {
    const service = new AgentOptionsService();
    service.set({ claude: { browserTools: false } });

    expect(
      service.forTurn('claude', { claude: { browserTools: true } }, 'run-1'),
    ).toEqual({ browserTools: false });
  });

  it('reads a CLI the pushed switches do not carry as undefined, never as the run’s copy', () => {
    const service = new AgentOptionsService();
    service.set({ 'cursor-agent': { maxMode: false } });

    expect(
      service.forTurn('claude', { claude: { browserTools: true } }, 'run-1'),
    ).toBeUndefined();
  });

  it('drops a switch that is not a boolean before it reaches a turn', () => {
    const service = new AgentOptionsService();
    service.set({
      claude: { browserTools: 'yes' as unknown as boolean },
    });

    expect(service.current).toEqual({});
    expect(
      service.forTurn('claude', { claude: { browserTools: true } }, 'run-1'),
    ).toBeUndefined();
  });
});
