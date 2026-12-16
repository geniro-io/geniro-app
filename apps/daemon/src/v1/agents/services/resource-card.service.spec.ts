import { describe, expect, it, vi } from 'vitest';

import { HOST_DELETE_PROJECT_TOOL, type HostResourceCard } from '../chat.types';
import {
  type ResourceCardAdapter,
  ResourceCardService,
} from './resource-card.service';

const CARD: HostResourceCard = {
  toolName: HOST_DELETE_PROJECT_TOOL,
  plan: { projectId: 'p-1' },
  input: {
    resource: 'project',
    action: 'delete',
    name: 'Atlas',
    summary: 'Delete project Atlas',
    primary: 'Delete project',
  },
};

function adapterWith(
  write: ResourceCardAdapter['write'],
): ResourceCardAdapter<{ projectId: string }> {
  return {
    toolName: HOST_DELETE_PROJECT_TOOL,
    prepare: vi.fn(() => Promise.resolve({ ok: true as const, card: CARD })),
    write,
  };
}

describe('ResourceCardService', () => {
  it('refuses a tool no module registered, drawing no card', async () => {
    const service = new ResourceCardService();

    await expect(
      service.prepare(
        HOST_DELETE_PROJECT_TOOL,
        {},
        {
          runId: 'run-1',
          memberId: 'agent',
        },
      ),
    ).resolves.toMatchObject({ ok: false, code: 'UNAVAILABLE' });
  });

  it("prepares through the tool's adapter", async () => {
    const service = new ResourceCardService();
    const adapter = adapterWith(() => Promise.resolve({ status: 'saved' }));
    service.register(adapter);

    const prepared = await service.prepare(
      HOST_DELETE_PROJECT_TOOL,
      { projectId: 'p-1' },
      { runId: 'run-1', memberId: 'agent' },
    );

    expect(prepared).toEqual({ ok: true, card: CARD });
    expect(adapter.prepare).toHaveBeenCalledWith(
      { projectId: 'p-1' },
      { runId: 'run-1', memberId: 'agent' },
    );
  });

  it("hands the press's plan, card id and answer to the write", async () => {
    const service = new ResourceCardService();
    const write = vi.fn(() =>
      Promise.resolve({ status: 'saved' as const, id: 'p-1' }),
    );
    service.register(adapterWith(write));

    const outcome = await service.write(CARD, {
      runId: 'run-1',
      requestId: 'req-1',
      answer: 'apply',
    });

    expect(outcome).toEqual({ status: 'saved', id: 'p-1' });
    expect(write).toHaveBeenCalledWith(CARD.plan, {
      runId: 'run-1',
      requestId: 'req-1',
      answer: 'apply',
    });
  });

  it('answers a write that threw as not saved, marked internal', async () => {
    const service = new ResourceCardService();
    service.register(adapterWith(() => Promise.reject(new Error('disk full'))));

    await expect(
      service.write(CARD, { runId: 'run-1', requestId: 'req-1' }),
    ).resolves.toEqual({
      status: 'not-saved',
      reason: 'the change could not be written',
      failure: 'internal',
    });
  });
});

describe('ResourceCardService — CLI profiles on a card', () => {
  it("names a profile the way the user's settings name it", () => {
    const service = new ResourceCardService();
    service.useConfigProfiles(() => [
      {
        name: 'Work',
        configDir: '/Users/me/.claude-work',
        agentKind: 'claude',
      },
    ]);

    expect(service.profileName('/Users/me/.claude-work')).toBe('Work');
  });

  it("falls back to the folder's own name, never the path", () => {
    const service = new ResourceCardService();

    expect(service.profileName('/Users/me/.claude-work/')).toBe('.claude-work');
    expect(service.profileName('')).toBe('');
  });

  it('registers nothing for projects when no project cards are provided', () => {
    const service = new ResourceCardService();

    service.onModuleInit();

    return expect(
      service.prepare(
        HOST_DELETE_PROJECT_TOOL,
        {},
        { runId: 'r', memberId: 'a' },
      ),
    ).resolves.toMatchObject({ ok: false, code: 'UNAVAILABLE' });
  });
});
