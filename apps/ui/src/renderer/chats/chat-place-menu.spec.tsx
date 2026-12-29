import { describe, expect, it, vi } from 'vitest';

import {
  type ChatPlace,
  chatPlaceItems,
  runChatPlaceItem,
} from './chat-place-menu';

const place = (over: Partial<ChatPlace> = {}): ChatPlace => ({
  runId: 'r1',
  archived: false,
  pinned: false,
  color: null,
  groupId: 'g1',
  groups: [
    { id: 'g1', name: 'Release', color: 'teal' },
    { id: 'g2', name: 'Bugs', color: 'blue' },
  ],
  onSetPinned: vi.fn(),
  onMove: vi.fn(),
  onSetColor: vi.fn(),
  onSetGroup: vi.fn(),
  onMoveToNewGroup: vi.fn(),
  ...over,
});

const labels = (chat: ChatPlace): string[] =>
  chatPlaceItems(chat).map((item) => item.label);

describe('where a chat stands in the list', () => {
  it('offers only what the chat may change', () => {
    expect(labels(place())).toEqual([
      'Pin to top of group',
      'Change colour',
      'Move to group',
    ]);
    expect(labels(place({ pinned: true, canMoveDown: true }))).toEqual([
      'Unpin',
      'Move up',
      'Move down',
      'Change colour',
      'Move to group',
    ]);
    expect(labels(place({ archived: true }))).toEqual(['Change colour']);
  });

  it('does what each row says, and nothing for the group it is already in', () => {
    const chat = place({ pinned: true, canMoveDown: true });
    const groupRow = (label: string): string =>
      chatPlaceItems(chat)
        .find((item) => item.label === 'Move to group')!
        .submenu!.flatMap((group) => group.items)
        .find((item) => item.label === label)!.value;

    expect(runChatPlaceItem(chat, 'pin')).toBe(true);
    expect(chat.onSetPinned).toHaveBeenCalledWith('r1', false);
    runChatPlaceItem(chat, 'move-down');
    expect(chat.onMove).toHaveBeenCalledWith('r1', 1);
    runChatPlaceItem(chat, groupRow('Release'));
    expect(chat.onSetGroup).not.toHaveBeenCalled();
    runChatPlaceItem(chat, groupRow('Bugs'));
    expect(chat.onSetGroup).toHaveBeenLastCalledWith('r1', 'g2');
    runChatPlaceItem(chat, groupRow('No group'));
    expect(chat.onSetGroup).toHaveBeenLastCalledWith('r1', null);
    runChatPlaceItem(chat, groupRow('New group…'));
    expect(chat.onMoveToNewGroup).toHaveBeenCalledWith('r1');
    expect(runChatPlaceItem(chat, 'rename')).toBe(false);
  });
});
