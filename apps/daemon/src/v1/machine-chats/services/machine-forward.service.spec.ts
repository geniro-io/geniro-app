import { describe, expect, it, vi } from 'vitest';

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
    {} as never,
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
