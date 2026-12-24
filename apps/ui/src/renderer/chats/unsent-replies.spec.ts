// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as storeModule from './unsent-replies';
import type { StagedAttachment } from './use-attachments';

type Renderer = typeof storeModule;

/** One page: the modules are evaluated anew and only storage is shared. */
async function renderer(): Promise<Renderer> {
  vi.resetModules();
  return import('./unsent-replies');
}

const picture = (data: string): StagedAttachment => ({
  key: 'shot',
  mediaType: 'image/png',
  data,
  name: 'shot.png',
  preview: `data:image/png;base64,${data}`,
  owner: null,
});

const stopped = (tab: Renderer, runId: string, text: string): string => {
  const id = tab.pressUnsentReply(runId, text, []);
  tab.failUnsentReply(runId, 'stopped');
  return id;
};

/** What another tab's write looks like to this one. */
const removedByAnotherTab = (before: Record<string, string>): void => {
  for (const key of Object.keys(before)) {
    if (localStorage.getItem(key) === null) {
      window.dispatchEvent(
        new StorageEvent('storage', { key, newValue: null }),
      );
    }
  }
};

beforeEach(() => localStorage.clear());

afterEach(() => vi.restoreAllMocks());

describe('replies of two tabs', () => {
  it("keeps the first tab's unsent reply when the second sends another thread's", async () => {
    const first = await renderer();
    const second = await renderer();
    const id = stopped(first, 'alpha', 'keep A');

    second.pressUnsentReply('beta', 'send B', []);
    second.forgetUnsentReply('beta');

    expect((await renderer()).unsentReplyOf('alpha')).toMatchObject({
      clientMessageId: id,
      text: 'keep A',
      reason: 'stopped',
    });
  });

  it('keeps it when the second sends something else to the same thread', async () => {
    const first = await renderer();
    const second = await renderer();
    const id = stopped(first, 'alpha', 'keep A');

    second.pressUnsentReply('alpha', 'send B', []);
    second.forgetUnsentReply('alpha');

    expect((await renderer()).unsentReplyOf('alpha')).toMatchObject({
      clientMessageId: id,
      text: 'keep A',
    });
  });

  it('lets go of a reply the other tab sent', async () => {
    const first = await renderer();
    const id = stopped(first, 'alpha', 'keep A');
    const second = await renderer();
    const before = { ...localStorage };

    expect(second.pressUnsentReply('alpha', 'keep A', [], id)).toBe(id);
    second.forgetUnsentReply('alpha');
    removedByAnotherTab(before);

    expect(first.unsentReplyOf('alpha')).toBeNull();
    expect((await renderer()).unsentReplyOf('alpha')).toBeNull();
  });

  it('drops a reply that was rewritten in the box holding it, once the rewrite is sent', async () => {
    const first = await renderer();
    const id = stopped(first, 'alpha', 'keep A');
    const second = await renderer();

    second.pressUnsentReply('alpha', 'keep A, reworded', [], id);
    second.forgetUnsentReply('alpha');

    expect((await renderer()).unsentReplyOf('alpha')).toBeNull();
  });

  it('keeps a reply another tab still has on its way, whatever this one sends', async () => {
    const first = await renderer();
    const id = first.pressUnsentReply('alpha', 'on its way', []);
    const second = await renderer();

    second.pressUnsentReply('alpha', 'other words', [], id);
    second.forgetUnsentReply('alpha');

    expect((await renderer()).unsentReplyOf('alpha')).toMatchObject({
      clientMessageId: id,
      reason: expect.stringContaining('not been confirmed') as string,
    });
  });

  it("forgets every tab's reply of a deleted thread", async () => {
    const first = await renderer();
    stopped(first, 'alpha', 'from the first');
    const second = await renderer();
    stopped(second, 'alpha', 'from the second');

    second.forgetThreadUnsentReplies('alpha');

    expect((await renderer()).unsentReplyOf('alpha')).toBeNull();
    expect(Object.values({ ...localStorage }).join()).not.toContain('from the');
  });
});

describe('what is kept', () => {
  it('evicts no unsent reply, however many there are', async () => {
    const tab = await renderer();
    const ids = Array.from({ length: 20 }, (_, i) => `run-${i}`);
    for (const runId of ids) {
      stopped(tab, runId, runId);
    }

    tab.pressUnsentReply('one-more', 'sent', []);
    tab.forgetUnsentReply('one-more');
    stopped(tab, 'run-20', 'run-20');

    expect([...(await renderer()).unsentReasons().keys()]).toEqual([
      ...ids,
      'run-20',
    ]);
  });

  it('says that a reply could not be saved at all', async () => {
    const tab = await renderer();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    stopped(tab, 'alpha', 'no room');

    expect(tab.unsentReplyOf('alpha')).toMatchObject({
      text: 'no room',
      unsaved: 'reply',
    });
  });

  it('says that its pictures are too large to be saved', async () => {
    const tab = await renderer();
    tab.pressUnsentReply('alpha', 'big', [picture('x'.repeat(2_000_001))]);
    tab.failUnsentReply('alpha', 'stopped');

    expect(tab.unsentReplyOf('alpha')).toMatchObject({ unsaved: 'pictures' });
    expect((await renderer()).unsentReplyOf('alpha')).toMatchObject({
      pictures: [],
      picturesNotKept: 1,
    });
  });
});
