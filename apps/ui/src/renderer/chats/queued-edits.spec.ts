// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import {
  closeEditors,
  closeEditorsOfGone,
  dropQueuedEdits,
  editorOf,
  openEditor,
} from './queued-edits';
import { forgetThread } from './thread-ui-memory';

const wordsAfterReload = (owner: string, id: string): string | undefined => {
  dropQueuedEdits();
  return editorOf(owner, id)?.get();
};

const edit = (owner: string, id: string, text: string) => {
  openEditor(owner, { id, text: 'as queued' });
  const words = editorOf(owner, id)!;
  words.set(text);
  return words;
};

beforeEach(() => {
  localStorage.clear();
  dropQueuedEdits();
});

describe('the words typed over a queued message', () => {
  it('goes with its message once that left the queue, and the others stay', () => {
    edit('r1', 'sent', 'sent, reworded');
    edit('r1', 'waiting', 'waiting, reworded');

    closeEditorsOfGone(
      'r1',
      [{ id: 'sent' }, { id: 'waiting' }],
      [{ id: 'waiting' }],
    );

    expect(wordsAfterReload('r1', 'sent')).toBeUndefined();
    expect(wordsAfterReload('r1', 'waiting')).toBe('waiting, reworded');
  });

  it('is not brought back by what is dictated into an editor already closed', () => {
    const words = edit('r1', 'a', 'reworded');
    closeEditors('r1', ['a']);
    words.set('reworded, and spoken');

    expect(wordsAfterReload('r1', 'a')).toBeUndefined();
  });

  it('goes with a deleted thread, its calls included, and no other', () => {
    edit('r1', 'a', 'in the chat');
    edit('r1:call', 'b', 'to a callee');
    edit('r10', 'c', 'another thread');

    forgetThread('r1');

    expect(editorOf('r1', 'a')).toBeNull();
    expect(wordsAfterReload('r1', 'a')).toBeUndefined();
    expect(wordsAfterReload('r1:call', 'b')).toBeUndefined();
    expect(wordsAfterReload('r10', 'c')).toBe('another thread');
  });
});
