import { describe, expect, it, vi } from 'vitest';

import { cancelRun } from './cancel-run';

const apisOf = () => ({
  chats: { cancelChat: vi.fn(async () => ({ cancelled: true })) },
  teams: { cancelTeamRun: vi.fn(async () => ({ cancelled: true })) },
});

describe('cancelRun', () => {
  it('stops a team run through the team cancel only', async () => {
    const apis = apisOf();

    await cancelRun(apis, 'run-1', true);

    expect(apis.teams.cancelTeamRun).toHaveBeenCalledWith({ runId: 'run-1' });
    expect(apis.chats.cancelChat).not.toHaveBeenCalled();
  });

  it('stops a chat through the chat cancel only', async () => {
    const apis = apisOf();

    await cancelRun(apis, 'run-1', false);

    expect(apis.chats.cancelChat).toHaveBeenCalledWith({ runId: 'run-1' });
    expect(apis.teams.cancelTeamRun).not.toHaveBeenCalled();
  });
});
