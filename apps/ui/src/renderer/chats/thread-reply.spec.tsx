// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { describeDaemonError } from '../daemon-api';
import type * as remoteSessionModule from '../remote/remote-session';
import {
  type ThreadArchived,
  ThreadArchivedContext,
} from './thread-done-context';
import { ThreadEventCard } from './thread-event-card';
import {
  readReplyDraft,
  ThreadReplyContext,
  type ThreadReplySender,
} from './thread-reply';

const remote = vi.hoisted(() => ({ value: false }));

vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteSessionModule>()),
  isRemoteRuntime: () => remote.value,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const DRAFTS_KEY = 'geniro.threadReplyDrafts';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  remote.value = false;
  delete (window as { geniro?: unknown }).geniro;
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
});

function fakeSender(
  send: ThreadReplySender['send'] = () => Promise.resolve(),
): ThreadReplySender & {
  send: ReturnType<typeof vi.fn>;
  upload: ReturnType<typeof vi.fn>;
} {
  return {
    send: vi.fn(send),
    upload: vi.fn(() => Promise.resolve('/tmp/upload')),
  };
}

function card(
  sender: ThreadReplySender | null,
  archived: ThreadArchived | null = null,
): React.ReactElement {
  return (
    <ThreadArchivedContext.Provider value={archived}>
      <ThreadReplyContext.Provider value={sender}>
        <ThreadEventCard kind="done" runId="r-otter" title="Otter" />
      </ThreadReplyContext.Provider>
    </ThreadArchivedContext.Provider>
  );
}

const slot = (name: string): HTMLElement | null =>
  container.querySelector<HTMLElement>(`[data-slot="${name}"]`);

const field = (): HTMLTextAreaElement | null =>
  container.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Reply to Otter"]',
  );

const flush = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });

function type(text: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(field(), text);
    field()!.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function key(init: KeyboardEventInit): void {
  act(() => {
    field()!.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  });
}

const openReply = (): void => act(() => slot('thread-event-reply')!.click());

describe('Reply on a finished thread card', () => {
  it('opens the message box on press and closes it on the next', () => {
    act(() => root.render(card(fakeSender())));
    expect(slot('thread-event-reply-box')).toBeNull();

    openReply();
    expect(slot('thread-event-reply-box')).not.toBeNull();
    expect(field()).not.toBeNull();
    expect(
      container.querySelector('[aria-label="Send to Otter"]'),
    ).not.toBeNull();

    openReply();
    expect(slot('thread-event-reply-box')).toBeNull();
  });

  it('keeps the typed text as the thread draft on this device', () => {
    act(() => root.render(card(fakeSender())));
    openReply();
    type('Which cache?');

    expect(readReplyDraft('r-otter')).toBe('Which cache?');
    expect(localStorage.getItem(DRAFTS_KEY)).toContain('Which cache?');
    expect(readReplyDraft('r-other')).toBe('');
  });

  it('shows the box open with the draft when the card is mounted again', () => {
    act(() => root.render(card(fakeSender())));
    openReply();
    type('Which cache?');

    act(() => root.unmount());
    root = createRoot(container);
    act(() => root.render(card(fakeSender())));

    expect(slot('thread-event-reply-box')).not.toBeNull();
    expect(field()?.value).toBe('Which cache?');
  });

  it('leaves the box closed on a thread with no draft', () => {
    act(() => root.render(card(fakeSender())));
    expect(slot('thread-event-reply-box')).toBeNull();
  });

  it('sends the text with a message id to its thread on Enter, then clears the draft and says it was sent', async () => {
    const sender = fakeSender();
    act(() => root.render(card(sender)));
    openReply();
    type('Use Redis');

    key({ key: 'Enter' });
    await flush();

    expect(sender.send).toHaveBeenCalledExactlyOnceWith('r-otter', {
      text: 'Use Redis',
      clientMessageId: expect.any(String),
    });
    expect(readReplyDraft('r-otter')).toBe('');
    expect(localStorage.getItem(DRAFTS_KEY) ?? '').not.toContain('r-otter');
    expect(slot('thread-event-reply-box')).toBeNull();
    expect(slot('thread-event-reply-sent')).not.toBeNull();
  });

  it('sends on the send button as it does on Enter', async () => {
    const sender = fakeSender();
    act(() => root.render(card(sender)));
    openReply();
    type('Use Redis');

    act(() =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="Send to Otter"]')!
        .click(),
    );
    await flush();

    expect(sender.send).toHaveBeenCalledExactlyOnceWith('r-otter', {
      text: 'Use Redis',
      clientMessageId: expect.any(String),
    });
  });

  it('does not send on Shift+Enter, nor with nothing typed', () => {
    const sender = fakeSender();
    act(() => root.render(card(sender)));
    openReply();

    key({ key: 'Enter' });
    type('Use Redis');
    key({ key: 'Enter', shiftKey: true });

    expect(sender.send).not.toHaveBeenCalled();
    expect(readReplyDraft('r-otter')).toBe('Use Redis');
  });

  it('shows why a refused send failed and keeps the draft and the box', async () => {
    const failure = new Error('the daemon is away');
    const sender = fakeSender(() => Promise.reject(failure));
    act(() => root.render(card(sender)));
    openReply();
    type('Use Redis');

    key({ key: 'Enter' });
    await flush();

    expect(slot('thread-event-reply-error')?.textContent).toBe(
      describeDaemonError(failure),
    );
    expect(readReplyDraft('r-otter')).toBe('Use Redis');
    expect(field()?.value).toBe('Use Redis');
    expect(slot('thread-event-reply-sent')).toBeNull();
  });

  it('offers no Reply where the view cannot write to the thread', () => {
    act(() => root.render(card(null)));
    expect(slot('thread-event-reply')).toBeNull();
    expect(slot('thread-event-reply-box')).toBeNull();
  });

  it('offers no Reply on an archived Done card', () => {
    act(() =>
      root.render(
        card(
          fakeSender(),
          new Map([
            ['r-otter', { archivedAt: '2026-11-20T10:00:00Z', title: 'Otter' }],
          ]),
        ),
      ),
    );
    expect(slot('thread-event-archived')).not.toBeNull();
    expect(slot('thread-event-reply')).toBeNull();
  });

  describe('a send that outlives the card', () => {
    function deferred(): {
      promise: Promise<void>;
      resolve: () => void;
      reject: (err: Error) => void;
    } {
      let resolve!: () => void;
      let reject!: (err: Error) => void;
      const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    function unmountCard(): void {
      act(() => root.unmount());
      root = createRoot(container);
    }

    it('clears the stored draft when it lands after the card is gone, with nothing thrown or logged', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      const pending = deferred();
      const sender = fakeSender(() => pending.promise);
      act(() => root.render(card(sender)));
      openReply();
      type('Use Redis');
      key({ key: 'Enter' });
      expect(sender.send).toHaveBeenCalledTimes(1);

      unmountCard();
      expect(readReplyDraft('r-otter')).toBe('Use Redis');
      pending.resolve();
      await flush();

      expect(readReplyDraft('r-otter')).toBe('');
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
    });

    it('keeps the stored draft when it is refused after the card is gone, with nothing thrown or logged', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      const pending = deferred();
      const sender = fakeSender(() => pending.promise);
      act(() => root.render(card(sender)));
      openReply();
      type('Use Redis');
      key({ key: 'Enter' });

      unmountCard();
      pending.reject(new Error('the daemon is away'));
      await flush();

      expect(readReplyDraft('r-otter')).toBe('Use Redis');
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
    });

    const sendButton = (): HTMLButtonElement =>
      container.querySelector<HTMLButtonElement>(
        '[aria-label="Send to Otter"]',
      )!;

    it('keeps text typed while the send was on its way, in the store and in the field', async () => {
      const pending = deferred();
      const sender = fakeSender(() => pending.promise);
      act(() => root.render(card(sender)));
      openReply();
      type('A');
      key({ key: 'Enter' });
      type('AB');

      pending.resolve();
      await flush();

      expect(readReplyDraft('r-otter')).toBe('AB');
      expect(field()?.value).toBe('AB');
    });

    it('keeps text typed while the send was on its way after the card is gone', async () => {
      const pending = deferred();
      const sender = fakeSender(() => pending.promise);
      act(() => root.render(card(sender)));
      openReply();
      type('A');
      key({ key: 'Enter' });
      type('AB');

      unmountCard();
      pending.resolve();
      await flush();
      act(() => root.render(card(sender)));

      expect(readReplyDraft('r-otter')).toBe('AB');
      expect(field()?.value).toBe('AB');
    });

    it('shows a reopened box the send still pending, then empties it when the send lands', async () => {
      const pending = deferred();
      const sender = fakeSender(() => pending.promise);
      act(() => root.render(card(sender)));
      openReply();
      type('A');
      key({ key: 'Enter' });

      unmountCard();
      act(() => root.render(card(sender)));
      expect(field()?.value).toBe('A');
      expect(sendButton().disabled).toBe(true);

      pending.resolve();
      await flush();

      expect(field()?.value).toBe('');
      expect(readReplyDraft('r-otter')).toBe('');
      expect(sendButton().disabled).toBe(true);
    });

    it('refuses a second send of a pending reply, in the same card and in a reopened one', async () => {
      const pending = deferred();
      const sender = fakeSender(() => pending.promise);
      act(() => root.render(card(sender)));
      openReply();
      type('A');
      key({ key: 'Enter' });
      key({ key: 'Enter' });
      expect(sender.send).toHaveBeenCalledTimes(1);

      unmountCard();
      act(() => root.render(card(sender)));
      key({ key: 'Enter' });
      expect(sender.send).toHaveBeenCalledTimes(1);

      pending.resolve();
      await flush();
      expect(sender.send).toHaveBeenCalledTimes(1);
    });

    it('lets the same thread send again once the pending send has failed', async () => {
      const pending = deferred();
      const sender = fakeSender(() => pending.promise);
      act(() => root.render(card(sender)));
      openReply();
      type('A');
      key({ key: 'Enter' });

      pending.reject(new Error('the daemon is away'));
      await flush();
      sender.send.mockResolvedValueOnce(undefined);
      key({ key: 'Enter' });
      await flush();

      expect(sender.send).toHaveBeenCalledTimes(2);
    });
  });

  describe('two cards of one thread', () => {
    it('shows what is typed in one in the other', () => {
      const sender = fakeSender();
      act(() =>
        root.render(
          <>
            {card(sender)}
            {card(sender)}
          </>,
        ),
      );
      act(() =>
        container
          .querySelectorAll<HTMLElement>('[data-slot="thread-event-reply"]')
          .forEach((button) => button.click()),
      );
      const fields = container.querySelectorAll<HTMLTextAreaElement>(
        'textarea[aria-label="Reply to Otter"]',
      );
      expect(fields).toHaveLength(2);

      act(() => {
        Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          'value',
        )!.set!.call(fields[0], 'Which cache?');
        fields[0]!.dispatchEvent(new Event('input', { bubbles: true }));
      });

      expect(fields[1]!.value).toBe('Which cache?');
      expect(readReplyDraft('r-otter')).toBe('Which cache?');
    });
  });

  describe('the paperclip', () => {
    const attachInput = (): HTMLInputElement =>
      container.querySelector<HTMLInputElement>(
        '[data-slot="composer-attach-input"]',
      )!;

    const pick = (...files: File[]): void =>
      act(() => {
        Object.defineProperty(attachInput(), 'files', {
          configurable: true,
          value: files,
        });
        attachInput().dispatchEvent(new Event('change', { bubbles: true }));
      });

    const sendNow = async (): Promise<void> => {
      key({ key: 'Enter' });
      await flush();
    };

    function stubFilePath(path: string | null): void {
      window.geniro = {
        filePath: vi.fn(() => path),
      } as unknown as typeof window.geniro;
    }

    const notes = (): File =>
      new File(['notes'], 'notes.txt', { type: 'text/plain' });

    it('puts the path of a picked file on this Mac into the text that is sent', async () => {
      stubFilePath('/Users/me/notes.txt');
      const sender = fakeSender();
      act(() => root.render(card(sender)));
      openReply();

      pick(notes());
      await flush();
      expect(field()?.value).toBe('/Users/me/notes.txt');
      await sendNow();

      expect(sender.upload).not.toHaveBeenCalled();
      expect(sender.send).toHaveBeenCalledExactlyOnceWith('r-otter', {
        text: '/Users/me/notes.txt',
        clientMessageId: expect.any(String),
      });
    });

    it('uploads a picked file on a remote runtime and sends the path of the copy', async () => {
      remote.value = true;
      const sender = fakeSender();
      sender.upload.mockResolvedValue('/data/uploads/u-1/notes.txt');
      const file = notes();
      act(() => root.render(card(sender)));
      openReply();
      type('See');

      pick(file);
      await flush();
      await sendNow();

      expect(sender.upload).toHaveBeenCalledExactlyOnceWith(file);
      expect(sender.send).toHaveBeenCalledExactlyOnceWith('r-otter', {
        text: 'See\n/data/uploads/u-1/notes.txt',
        clientMessageId: expect.any(String),
      });
    });

    it('sends a picked image as image bytes, not as a path', async () => {
      stubFilePath('/Users/me/shot.png');
      const sender = fakeSender();
      act(() => root.render(card(sender)));
      openReply();

      pick(new File(['png'], 'shot.png', { type: 'image/png' }));
      await vi.waitFor(() =>
        expect(
          container.querySelector('[aria-label="Send to Otter"]'),
        ).toHaveProperty('disabled', false),
      );
      await act(async () => {
        container
          .querySelector<HTMLButtonElement>('[aria-label="Send to Otter"]')!
          .click();
      });
      await flush();

      expect(sender.send).toHaveBeenCalledExactlyOnceWith('r-otter', {
        text: '',
        clientMessageId: expect.any(String),
        images: [{ mediaType: 'image/png', data: btoa('png') }],
      });
    });
  });
});
