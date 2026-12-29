import { describe, expect, it, vi } from 'vitest';

import type { DaemonApis } from '../daemon-api';
import { agentsApiAt } from './agents-api-at';

type AgentsApi = DaemonApis['agents'];

function anApi() {
  const api = {
    listAgentVocabulary: vi.fn(),
    listAgentSkills: vi.fn(),
    listAgentMcpServers: vi.fn(),
    getModelPrice: vi.fn(),
  };
  return { api, client: api as unknown as AgentsApi };
}

describe('which machine says what a CLI offers', () => {
  it('asks the place the chat runs on, and this Mac for all the rest', () => {
    const { api, client } = anApi();
    const there = agentsApiAt(client, 'machine:dev');

    void there.listAgentVocabulary({ agent: 'claude' });
    void there.listAgentSkills({ agent: 'claude', cwd: '/w' });
    void there.listAgentMcpServers({ agent: 'claude' });

    const location = 'machine:dev';
    expect(api.listAgentVocabulary.mock.calls[0]![0]).toEqual({
      agent: 'claude',
      location,
    });
    expect(api.listAgentSkills.mock.calls[0]![0]).toEqual({
      agent: 'claude',
      cwd: '/w',
      location,
    });
    expect(api.listAgentMcpServers.mock.calls[0]![0]).toEqual({
      agent: 'claude',
      location,
    });
    expect(there.getModelPrice).toBe(api.getModelPrice);
    expect(agentsApiAt(client, location)).toBe(there);
  });

  it('is the client itself for a chat of this Mac', () => {
    const { client } = anApi();
    expect(agentsApiAt(client, null)).toBe(client);
  });
});
