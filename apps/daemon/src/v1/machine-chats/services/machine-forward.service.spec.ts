import { ConflictException } from '@packages/common';
import { describe, expect, it, vi } from 'vitest';

import type { MachineActs } from '../../machines/services/machine-acts.service';
import {
  MachineAnswerLost,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import { MachineForwardService } from './machine-forward.service';

/** The user's verdict on its way to the machine, and whether what it opened here was taken back. */
async function verdict(answer: () => Promise<unknown>): Promise<boolean> {
  const takeBack = vi.fn();
  const forward = new MachineForwardService(
    { open: () => ({ id: 'dev', name: 'Dev server' }) } as never,
    { json: answer } as never,
    { machineOf: () => 'dev' } as never,
    { catchUpSoon: vi.fn() } as never,
    { runWiresOf: async () => [] } as never,
    { resume: vi.fn() } as never,
    {} as never,
    {} as never,
    { before: async () => takeBack, after: vi.fn() } as never,
    { hold: vi.fn() } as never,
  );
  await forward
    .act({
      runId: 'chat',
      method: 'POST',
      path: '/v1/chats/chat/questions/card-1/verdict',
      body: { allow: true },
      guest: false,
    })
    .catch(() => undefined);
  return takeBack.mock.calls.length > 0;
}

describe("a CLI's switch for a folder of a server", () => {
  function forwarding(json: () => Promise<unknown>) {
    const sent = vi.fn(json);
    const forward = new MachineForwardService(
      {
        require: (id: string) => ({ id, name: 'Dev server' }),
      } as never,
      { json: sent } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { forward, sent };
  }
  const toggle = {
    method: 'PUT',
    path: '/v1/agents/mcp?location=machine%3Adev',
    body: {
      agent: 'claude',
      cwd: '/srv/atlas',
      server: 'jira',
      enabled: false,
      configDir: '/Users/me/.claude-work',
    },
    guest: false,
  };

  it("is made there, without this Mac's account folder", async () => {
    const { forward, sent } = forwarding(async () => ({ servers: [] }));

    await expect(forward.writeAt('dev', toggle)).resolves.toEqual({
      servers: [],
    });

    expect(sent).toHaveBeenCalledWith(
      { id: 'dev', name: 'Dev server' },
      expect.objectContaining({
        method: 'PUT',
        path: '/v1/agents/mcp?',
        body: {
          agent: 'claude',
          cwd: '/srv/atlas',
          server: 'jira',
          enabled: false,
        },
        guest: false,
      }),
    );
  });

  it('is refused where the server refuses it', async () => {
    const { forward } = forwarding(() =>
      Promise.reject(new MachineRefusal(400, 'MCP_BAD', 'no such server')),
    );

    await expect(forward.writeAt('dev', toggle)).rejects.toMatchObject({
      errorCode: 'MCP_BAD',
    });
  });
});

describe('the settings a card puts on a chat of the machine', () => {
  it('are recorded here only once the machine said it set them', async () => {
    const cardSet = vi.fn(async () => undefined);
    const json = vi.fn(async () => ({ said: { set: true } }));
    let there!: Required<Parameters<MachineActs['use']>[0]>;
    new MachineForwardService(
      { open: () => ({ id: 'dev', name: 'Dev server' }) } as never,
      { json } as never,
      { machineOf: () => 'dev' } as never,
      { catchUpSoon: vi.fn() } as never,
      { runWiresOf: async () => [] } as never,
      { resume: async () => undefined } as never,
      { use: (given: typeof there) => (there = given) } as never,
      {} as never,
      { before: async () => () => undefined, after: vi.fn(), cardSet } as never,
      { hold: vi.fn() } as never,
    ).onModuleInit();
    const asked = {
      kind: 'cardSettings',
      settings: { approval: 'auto' },
      membersInAuto: false,
    } as const;

    json.mockRejectedValueOnce(
      new MachineRefusal(409, 'RUN_ARCHIVED', 'archived'),
    );
    await expect(there.ask('chat', asked)).rejects.toThrow('archived');
    expect(cardSet).not.toHaveBeenCalled();

    await expect(there.ask('chat', asked)).resolves.toEqual({ set: true });
    expect(cardSet).toHaveBeenCalledExactlyOnceWith('chat', asked);
  });
});

describe('an ask the machine may have done', () => {
  it.each([
    [
      'is not called refused because the way there is still closed',
      new ConflictException('MACHINE_UNREACHABLE', 'not answering'),
      'MACHINE_ANSWER_LOST',
    ],
    [
      'is answered by what the machine says of it then',
      new MachineRefusal(404, 'THREAD_NOT_FOUND', 'no thread'),
      'THREAD_NOT_FOUND',
    ],
  ])('%s', async (_, again, code) => {
    const json = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new MachineAnswerLost('Dev server'))
      .mockRejectedValueOnce(again);
    let there!: Required<Parameters<MachineActs['use']>[0]>;
    new MachineForwardService(
      { open: () => ({ id: 'dev', name: 'Dev server' }) } as never,
      { json } as never,
      { machineOf: () => 'dev' } as never,
      { catchUpSoon: vi.fn() } as never,
      { runWiresOf: async () => [] } as never,
      { resume: async () => undefined } as never,
      { use: (given: typeof there) => (there = given) } as never,
      { textFor: async (...[, , text]: string[]) => text } as never,
      { before: async () => () => undefined, after: vi.fn() } as never,
      { hold: vi.fn() } as never,
    ).onModuleInit();

    await expect(
      there.ask('chat', { kind: 'questionReturns' }),
    ).rejects.toMatchObject({ errorCode: code });
    expect(json).toHaveBeenCalledTimes(2);
  });
});

describe('what a press opened on this Mac', () => {
  it('is taken back when the machine refused the press', async () => {
    await expect(
      verdict(() =>
        Promise.reject(new MachineRefusal(409, 'QUESTION_CLOSED', 'answered')),
      ),
    ).resolves.toBe(true);
  });

  it('stays when the machine took it, or may have', async () => {
    await expect(verdict(() => Promise.resolve({}))).resolves.toBe(false);
    await expect(
      verdict(() => Promise.reject(new MachineAnswerLost('Dev server'))),
    ).resolves.toBe(false);
  });
});
