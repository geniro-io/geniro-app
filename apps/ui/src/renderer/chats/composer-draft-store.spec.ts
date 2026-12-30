// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createComposerDraftStore } from './composer-draft-store';

const MANY = 40;

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const draft = (text: string) => ({ text, images: [] });

describe('unsent drafts kept past a reload', () => {
  it('keeps every one, however many threads hold one', () => {
    const { drafts, restored, sendAttempts } = createComposerDraftStore(null);
    for (let index = 0; index < MANY; index += 1) {
      drafts.set(`run-${index}`, draft(`draft ${index}`));
      restored.set(`run-${index}`, { text: 'dropped', deliveryIds: ['d'] });
      sendAttempts.next(`run-${index}`, {
        typed: 'sent',
        text: 'sent',
        sentKeys: [],
      });
    }
    const id = sendAttempts.of('run-0')!.id;

    const after = createComposerDraftStore(null);

    expect(after.drafts.get('run-0')?.text).toBe('draft 0');
    expect(after.restored.get('run-0')?.text).toBe('dropped');
    expect(after.sendAttempts.of('run-0')?.id).toBe(id);
  });

  it('keeps a send id with the box it was handed to, whatever is sent from the old one', () => {
    const { sendAttempts } = createComposerDraftStore(null);
    const press = (text: string) => ({ typed: text, text, sentKeys: [] });
    const { id } = sendAttempts.next('__new__', press('first'));
    sendAttempts.handOver('__new__', '__new__:1');
    sendAttempts.next('__new__', press('second'));
    sendAttempts.settle('__new__');

    const after = createComposerDraftStore(null);

    expect(after.sendAttempts.of('__new__:1')?.id).toBe(id);
    expect(after.sendAttempts.of('__new__')).toBeNull();
  });

  it('keeps which files were attached to a draft, and only while its text names them', () => {
    const plan = '/Users/me/plan.pdf';
    const { drafts } = createComposerDraftStore(null);
    drafts.set('new', { ...draft(`See ${plan}`), files: [plan] });
    drafts.set('other', draft(`I read ${plan} myself`));
    drafts.set('new', draft(`See ${plan} first`));

    const after = createComposerDraftStore(null);
    expect(after.drafts.get('new')?.files).toEqual([plan]);
    expect(after.drafts.get('other')?.files ?? []).toEqual([]);

    after.drafts.set('new', draft('See'));
    after.drafts.set('new', draft(`See ${plan}`));
    expect(after.drafts.get('new')?.files).toEqual([]);
  });

  it('says which box it could not save when storage is full', () => {
    const store = createComposerDraftStore(null);
    store.drafts.set('saved', draft('fits'));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    store.drafts.set('lost', draft('does not fit'));

    expect(store.unsaved('lost')).toBe(true);
    expect(store.unsaved('saved')).toBe(false);
  });
});
