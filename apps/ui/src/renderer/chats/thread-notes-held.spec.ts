// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as HeldNotesModule from './thread-notes-held';

type Page = typeof HeldNotesModule;

/** One browser tab: its own session storage, the device's shared local storage. */
interface Tab {
  page: Page;
  session: [string, string][];
  leave: () => void;
}

function wearSession(session: Tab['session']): void {
  sessionStorage.clear();
  for (const [key, value] of session) {
    sessionStorage.setItem(key, value);
  }
}

const sessionNow = (): Tab['session'] =>
  Object.keys(sessionStorage).map((key) => [key, sessionStorage.getItem(key)!]);

async function openTab(session: Tab['session'] = []): Promise<Tab> {
  wearSession(session);
  vi.resetModules();
  const listen = vi.spyOn(window, 'addEventListener');
  const page = await import('./thread-notes-held');
  const leaving = listen.mock.calls.flatMap(([type, listener]) =>
    type === 'pagehide' ? [listener as () => void] : [],
  );
  listen.mockRestore();
  return {
    page,
    session: sessionNow(),
    leave: () => leaving.forEach((listener) => listener()),
  };
}

async function reload(tab: Tab): Promise<Tab> {
  wearSession(tab.session);
  tab.leave();
  return openTab(sessionNow());
}

const draft = (mine: string, theirs = 'server') => ({
  mine,
  theirs,
  refused: false,
  sent: [],
  adopted: null,
});

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('notes held by two tabs of one browser', () => {
  it('keeps a draft in one thread when the other tab writes in another', async () => {
    const [a, b] = [await openTab(), await openTab()];
    a.page.holdNotes('run-a', draft('from a'));
    b.page.holdNotes('run-b', draft('from b'));

    expect((await reload(a)).page.heldNotesOf('run-a')?.mine).toBe('from a');
  });

  it('keeps both drafts of the same thread, each tab its own through a reload', async () => {
    const [a, b] = [await openTab(), await openTab()];
    a.page.holdNotes('run', draft('from a'));
    b.page.holdNotes('run', draft('from b'));

    expect((await reload(a)).page.heldNotesOf('run')?.mine).toBe('from a');
    expect((await reload(b)).page.heldNotesOf('run')?.mine).toBe('from b');
  });

  it('gives a duplicated tab a record of its own', async () => {
    const a = await openTab();
    a.page.holdNotes('run', draft('from a'));
    const twin = await openTab(a.session);
    twin.page.holdNotes('run', draft('from the twin'));

    expect((await reload(a)).page.heldNotesOf('run')?.mine).toBe('from a');
  });

  it('hands every draft of closed tabs to a new one, one after the other', async () => {
    const [a, b] = [await openTab(), await openTab()];
    a.page.holdNotes('run', draft('from a'));
    b.page.holdNotes('run', draft('from b'));

    const { page } = await openTab();
    const found: string[] = [];
    while (page.unsavedNotesOf('run') !== null) {
      page.claimHeldNotes('run');
      const { mine } = page.heldNotesOf('run')!;
      found.push(mine);
      page.dropCopies('run', mine, 'stored');
      page.releaseHeldNotes('run');
    }
    expect(found.sort()).toEqual(['from a', 'from b']);
  });

  it('leaves the other tab its draft while a copy of it is edited, saved or let go here', async () => {
    const a = await openTab();
    a.page.holdNotes('run', draft('from a'));
    const b = await openTab();
    b.page.claimHeldNotes('run');
    b.page.patchHeldNotes('run', { mine: 'from a, edited in b' });
    b.page.dropCopies('run', 'from a, edited in b', 'stored');
    b.page.releaseHeldNotes('run');

    expect((await reload(a)).page.heldNotesOf('run')?.mine).toBe('from a');
  });

  /** Runs `act`, then tells every page what it did to the keys, as the browser tells the other tabs. */
  function heardByOthers(act: () => void): void {
    const told: [string, string | null][] = [];
    const set = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation((key, value) => void told.push([key, value]));
    const remove = vi
      .spyOn(Storage.prototype, 'removeItem')
      .mockImplementation((key) => void told.push([key, null]));
    act();
    set.mockRestore();
    remove.mockRestore();
    for (const [key, newValue] of told) {
      if (newValue === null) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, newValue);
      }
      window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
    }
  }

  it('puts back a draft another tab gave up while this one still holds it', async () => {
    const a = await openTab();
    a.page.holdNotes('run', draft('from a'));
    const b = await openTab();
    heardByOthers(() => b.page.dropCopies('run', 'from a', 'given-up'));

    expect((await reload(a)).page.heldNotesOf('run')?.mine).toBe('from a');
  });

  it('lets go of a draft another tab has had stored, and of nothing typed since', async () => {
    const a = await openTab();
    a.page.holdNotes('run', draft('from a'));
    const b = await openTab();
    heardByOthers(() => b.page.dropCopies('run', 'from a', 'stored'));
    expect(a.page.heldNotesOf('run')).toBeNull();

    a.page.holdNotes('run', draft('from a'));
    heardByOthers(() => {
      b.page.dropCopies('run', 'from a', 'stored');
      a.page.patchHeldNotes('run', { mine: 'from a, longer' });
    });
    expect((await reload(a)).page.heldNotesOf('run')?.mine).toBe(
      'from a, longer',
    );
  });

  it('forgets every tab’s draft of a deleted thread, and no other', async () => {
    const [a, b] = [await openTab(), await openTab()];
    a.page.holdNotes('run', draft('from a'));
    a.page.holdNotes('run-2', draft('kept'));
    b.page.forgetHeldNotes('run');

    const { page } = await openTab();
    expect(page.unsavedNotesOf('run')).toBeNull();
    expect(page.unsavedNotesOf('run-2')?.mine).toBe('kept');
  });
});
