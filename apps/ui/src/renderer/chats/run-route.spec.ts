import { describe, expect, it, vi } from 'vitest';

import { cancelRun, sendToRun } from './run-route';

const refusal = (code: string): Error =>
  new Error(
    `daemon POST /v1/chats/run-1 failed (409): {"statusCode":409,"code":"${code}","message":"no","fields":[]}`,
  );

const apisOf = (chat: () => Promise<never> | Promise<unknown>) => ({
  chats: { cancelChat: vi.fn(chat), sendChatMessage: vi.fn(chat) },
  teams: {
    cancelTeamRun: vi.fn(async () => ({ cancelled: true })),
    sendTeamRunMessage: vi.fn(async () => ({ id: 'row-1' })),
  },
});
type Apis = Parameters<typeof cancelRun>[0] & Parameters<typeof sendToRun>[0];

const MESSAGE = {
  runId: 'run-1',
  sendMessageDto: { text: 'next', clientMessageId: 'm-1' },
};

describe('the route a run is asked through', () => {
  it('stops a team run through the team cancel only', async () => {
    const apis = apisOf(async () => ({ cancelled: true }));

    await cancelRun(apis as unknown as Apis, 'run-1', true);

    expect(apis.teams.cancelTeamRun).toHaveBeenCalledWith({ runId: 'run-1' });
    expect(apis.chats.cancelChat).not.toHaveBeenCalled();
  });

  it('stops a chat through the chat cancel only', async () => {
    const apis = apisOf(async () => ({ cancelled: true }));

    await cancelRun(apis as unknown as Apis, 'run-1', false);

    expect(apis.chats.cancelChat).toHaveBeenCalledWith({ runId: 'run-1' });
    expect(apis.teams.cancelTeamRun).not.toHaveBeenCalled();
  });

  it('sends a queued message, and stops the chat, that started agents while this window was offline', async () => {
    const apis = apisOf(async () => {
      throw refusal('NOT_A_CHAT_RUN');
    });

    await expect(
      sendToRun(apis as unknown as Apis, false, MESSAGE),
    ).resolves.toEqual({ id: 'row-1' });
    await expect(
      cancelRun(apis as unknown as Apis, 'run-1', false),
    ).resolves.toEqual({ cancelled: true });

    expect(apis.teams.sendTeamRunMessage).toHaveBeenCalledExactlyOnceWith(
      MESSAGE,
    );
  });

  it('never sends again a message the chat refused for any other reason, or may have taken', async () => {
    for (const failure of [refusal('RUN_BUSY'), new Error('timed out')]) {
      const apis = apisOf(async () => {
        throw failure;
      });

      await expect(
        sendToRun(apis as unknown as Apis, false, MESSAGE),
      ).rejects.toBe(failure);
      expect(apis.teams.sendTeamRunMessage).not.toHaveBeenCalled();
    }
  });
});
