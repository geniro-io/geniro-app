import { describe, expect, it } from 'vitest';

import { deleteProjectConsequences } from './delete-project-card.adapter';

describe('deleteProjectConsequences', () => {
  it('lists the project’s own chats as deleted and every other chat as kept', () => {
    const consequences = deleteProjectConsequences({
      cards: 0,
      instructions: 0,
      chats: 2,
      ownChats: 1,
      folder: '/w/shop',
    });

    expect(consequences).toContainEqual({
      kind: 'deleted',
      label: '1 Edit by chatting chat',
    });
    expect(consequences).toContainEqual({
      kind: 'kept',
      label: '2 chats',
      detail: '— stay, no longer linked to the project',
    });
  });
});
