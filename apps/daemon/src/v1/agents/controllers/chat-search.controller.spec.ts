import { describe, expect, it, vi } from 'vitest';

import type { ChatService } from '../services/chat.service';
import type { GlobalChatSearchService } from '../services/global-chat-search.service';
import { ChatSearchController } from './chat-search.controller';

describe('ChatSearchController', () => {
  it('says which thread is the command center manager’s, so a hit in it opens there', async () => {
    const search = {
      search: vi.fn(() =>
        Promise.resolve({
          hits: [{ runId: 'chat' }, { runId: 'manager' }, { runId: 'chat' }],
          partialReason: null,
        }),
      ),
    } as unknown as GlobalChatSearchService;
    const chats = {
      runWiresOf: (ids: readonly string[]) =>
        Promise.resolve(ids.map((id) => ({ id }))),
      findCommandCenterChat: () => Promise.resolve({ id: 'manager' }),
    } as unknown as ChatService;

    const page = await new ChatSearchController(search, chats).searchAllChats({
      query: 'billing',
      limit: 30,
      includeArchived: true,
    });

    expect(page.runs).toEqual([
      { id: 'chat', commandCenter: false },
      { id: 'manager', commandCenter: true },
    ]);
  });
});
