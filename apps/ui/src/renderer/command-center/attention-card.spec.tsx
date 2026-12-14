// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { boardCard } from '../__fixtures__/board-cards';
import { openRequest, questionRequest } from '../__fixtures__/open-requests';
import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import { ThreadContextReaderContext } from '../chats/thread-question-context';
import { readReplyDraft, ThreadReplyContext } from '../chats/thread-reply';
import {
  ThreadDestinationsContext,
  ThreadOpenContext,
} from '../chats/thread-title';
import { CardLayoutProvider } from '../components/transcript-card';
import { AttentionCardBody } from './attention-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { root: Root; container: HTMLElement }[] = [];

afterEach(() => {
  localStorage.clear();
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function mountCard(node: React.ReactElement): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  act(() => root.render(node));
  return container;
}

function drawGalleryQuestion(onOpen: (runId: string) => void): HTMLElement {
  return mountCard(
    <CardLayoutProvider value="gallery">
      <ThreadOpenContext.Provider value={onOpen}>
        <ThreadDestinationsContext.Provider
          value={{ openChat: null, popOut: null, goToPage: () => undefined }}>
          <AttentionCardBody
            card={{
              key: 'request:q:q-1',
              at: null,
              kind: 'question',
              request: questionRequest('q', 'q-1', {
                title: 'Fix the login redirect',
              }),
            }}
            onAnswer={() => undefined}
          />
        </ThreadDestinationsContext.Provider>
      </ThreadOpenContext.Provider>
    </CardLayoutProvider>,
  );
}

describe('AttentionCardBody in the gallery', () => {
  it('heads a question with the Inbox status line and its title: Open chat, and no fold control', () => {
    const onOpen = vi.fn();
    const container = drawGalleryQuestion(onOpen);
    const card = container.querySelector<HTMLElement>(
      '[data-slot="question-card"]',
    );
    expect(card).not.toBeNull();
    expect(
      container.querySelector('[data-slot="question-card-toggle"]'),
    ).toBeNull();
    const go = card!.querySelector<HTMLButtonElement>(
      '[data-slot="attention-request-open-chat"]',
    );
    expect(
      card!.querySelector('[data-slot="inbox-card-status"]')?.textContent,
    ).toContain('Question');
    expect(
      card!.querySelector('[data-slot="inbox-card-title"]')?.textContent,
    ).toBe('Fix the login redirect');
    expect(go).not.toBeNull();
    expect(card!.textContent).toContain('Fix the login redirect');
    go!.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('draws the question’s pages once, under the Inbox status line and above the thread’s messages, each opening its page', async () => {
    const plan = 'План — привязать карточку к идущему треду';
    const questions = [
      {
        question: 'Approve the plan?',
        header: 'Plan',
        options: [{ label: 'Yes' }, { label: 'No' }],
      },
    ];
    const reader = stubThreadContextReader(vi.fn().mockResolvedValue([]), {
      artifacts: () =>
        Promise.resolve([
          {
            artifactId: 'plan-page',
            version: 1,
            title: plan,
            summary: null,
            key: 'k',
          },
          {
            artifactId: 'notes-page',
            version: 1,
            title: 'Notes',
            summary: null,
            key: 'k2',
          },
        ]),
    });
    const container = mountCard(
      <CardLayoutProvider value="gallery">
        <ThreadContextReaderContext.Provider value={reader}>
          <ThreadDestinationsContext.Provider
            value={{ openChat: null, popOut: null, goToPage: () => undefined }}>
            <AttentionCardBody
              card={{
                key: 'request:q:q-1',
                at: null,
                kind: 'question',
                request: openRequest('q', 'q-1', {
                  toolName: 'ask_user_question',
                  input: { questions },
                  questions,
                  attachments: [
                    {
                      kind: 'artifact',
                      artifactId: 'plan-page',
                      title: plan,
                      version: 1,
                    },
                    {
                      kind: 'artifact',
                      artifactId: 'notes-page',
                      title: 'Notes',
                      version: 1,
                    },
                  ],
                }),
              }}
              onAnswer={() => undefined}
            />
          </ThreadDestinationsContext.Provider>
        </ThreadContextReaderContext.Provider>
      </CardLayoutProvider>,
    );
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(
      container.querySelector('[data-slot="question-pages-head-link"]'),
    ).toBeNull();
    const status = container.querySelector('[data-slot="inbox-card-status"]')!;
    const context = container.querySelector(
      '[data-slot="thread-question-context"]',
    )!;
    const pages = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-slot="question-attachment"]',
      ),
    ];
    expect(
      pages.map((page) => page.querySelector('button')?.textContent),
    ).toEqual([`${plan}v1`, 'Notesv1']);
    expect(
      status.compareDocumentPosition(pages[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      pages[1]!.compareDocumentPosition(context) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(document.querySelector('iframe')).toBeNull();
    act(() => pages[0]!.querySelector('button')!.click());
    expect(document.querySelector('iframe')).not.toBeNull();
  });

  it('draws no action slot when no New popup window can open', () => {
    const container = drawGalleryQuestion(vi.fn());
    expect(
      container.querySelector('[data-slot="inbox-card-status"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-slot="inbox-card-action"]'),
    ).toBeNull();
  });
});

describe('AttentionCardBody — a failed thread', () => {
  function drawFailed(
    onRetry: ((runId: string) => Promise<void>) | undefined,
    teamId: string | null = null,
  ): HTMLElement {
    const card = boardCard('f-1', { status: 'failed', title: 'Flaky e2e' });
    const failed = { ...card, run: { ...card.run, teamId } };
    return mountCard(
      <AttentionCardBody
        card={{ key: 'failed:f-1', at: null, kind: 'failed', card: failed }}
        onAnswer={() => undefined}
        onRetry={onRetry}
      />,
    );
  }

  it('offers Retry first, which runs the thread again through the page', async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    const container = drawFailed(onRetry);
    const retry = container.querySelector<HTMLButtonElement>(
      '[data-slot="inbox-card-retry"]',
    )!;

    expect(
      container.querySelector('[data-slot="inbox-card-primary"]')
        ?.firstElementChild,
    ).toBe(retry);
    await act(async () => {
      retry.click();
      await Promise.resolve();
    });
    expect(onRetry).toHaveBeenCalledWith('f-1');
  });

  it('shows its Failed word once, as the title row chip', () => {
    const container = drawFailed(undefined);
    expect(container.textContent.split('Failed').length - 1).toBe(1);
  });

  it('offers no Retry on a team run, which has no one conversation to run again', () => {
    const container = drawFailed(
      vi.fn(() => Promise.resolve()),
      'team-1',
    );

    expect(
      container.querySelector('[data-slot="inbox-card-retry"]'),
    ).toBeNull();
  });

  describe('where it can reach its thread', () => {
    const slot = (container: HTMLElement, name: string) =>
      container.querySelector<HTMLButtonElement>(
        `[data-slot="inbox-card-${name}"]`,
      );

    it('offers Open chat and Go to thread, and New popup on the status line, when destinations are provided, each reaching its own place', async () => {
      const onOpen = vi.fn();
      const openChat = vi.fn();
      const popOut = vi.fn();
      const goToPage = vi.fn();
      const card = boardCard('f-1', { status: 'failed', title: 'Flaky e2e' });
      const container = mountCard(
        <ThreadOpenContext.Provider value={onOpen}>
          <ThreadDestinationsContext.Provider
            value={{ openChat, popOut, goToPage }}>
            <AttentionCardBody
              card={{ key: 'failed:f-1', at: null, kind: 'failed', card }}
              onAnswer={() => undefined}
            />
          </ThreadDestinationsContext.Provider>
        </ThreadOpenContext.Provider>,
      );

      act(() => slot(container, 'open-chat')!.click());
      expect(openChat).toHaveBeenCalledWith('f-1');
      expect(onOpen).not.toHaveBeenCalled();
      expect(popOut).not.toHaveBeenCalled();
      expect(goToPage).not.toHaveBeenCalled();
      expect(slot(container, 'more')).toBeNull();

      act(() => slot(container, 'new-popup')!.click());
      expect(popOut).toHaveBeenCalledWith('f-1');
      expect(goToPage).not.toHaveBeenCalled();

      act(() => slot(container, 'go')!.click());
      expect(goToPage).toHaveBeenCalledWith('f-1');
    });

    it('opens the thread in place from Open chat on a phone, where there is no window', () => {
      const onOpen = vi.fn();
      const card = boardCard('f-1', { status: 'failed', title: 'Flaky e2e' });
      const container = mountCard(
        <ThreadOpenContext.Provider value={onOpen}>
          <ThreadDestinationsContext.Provider
            value={{ openChat: null, popOut: null, goToPage: () => undefined }}>
            <AttentionCardBody
              card={{ key: 'failed:f-1', at: null, kind: 'failed', card }}
              onAnswer={() => undefined}
            />
          </ThreadDestinationsContext.Provider>
        </ThreadOpenContext.Provider>,
      );

      act(() => slot(container, 'open-chat')!.click());
      expect(onOpen).toHaveBeenCalledExactlyOnceWith('f-1');
    });

    it('offers only Go to thread, opening in place, without destinations', () => {
      const onOpen = vi.fn();
      const card = boardCard('f-1', { status: 'failed' });
      const container = mountCard(
        <ThreadOpenContext.Provider value={onOpen}>
          <AttentionCardBody
            card={{ key: 'failed:f-1', at: null, kind: 'failed', card }}
            onAnswer={() => undefined}
          />
        </ThreadOpenContext.Provider>,
      );

      expect(slot(container, 'open-chat')).toBeNull();
      expect(slot(container, 'more')).toBeNull();
      act(() => slot(container, 'go')!.click());
      expect(onOpen).toHaveBeenCalledWith('f-1');
    });

    it('sends what is typed in Reply to its thread and clears the draft', async () => {
      const send = vi.fn(() => Promise.resolve());
      const card = boardCard('f-1', { status: 'failed', title: 'Flaky e2e' });
      const container = mountCard(
        <ThreadReplyContext.Provider
          value={{ send, upload: () => Promise.resolve('') }}>
          <AttentionCardBody
            card={{ key: 'failed:f-1', at: null, kind: 'failed', card }}
            onAnswer={() => undefined}
          />
        </ThreadReplyContext.Provider>,
      );

      act(() => slot(container, 'reply')!.click());
      const field = container.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Reply to Flaky e2e"]',
      )!;
      act(() => {
        Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          'value',
        )!.set!.call(field, 'Try the retry flag');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(readReplyDraft('f-1')).toBe('Try the retry flag');

      await act(async () => {
        container
          .querySelector<HTMLButtonElement>('[aria-label="Send to Flaky e2e"]')!
          .click();
        await Promise.resolve();
      });

      expect(send).toHaveBeenCalledExactlyOnceWith('f-1', {
        text: 'Try the retry flag',
        clientMessageId: expect.any(String),
      });
      expect(readReplyDraft('f-1')).toBe('');
    });

    it('offers Reply only where the page can write to threads', () => {
      const card = boardCard('f-1', { status: 'failed' });
      const draw = (
        sender: React.ComponentProps<
          typeof ThreadReplyContext.Provider
        >['value'],
      ) =>
        mountCard(
          <ThreadReplyContext.Provider value={sender}>
            <AttentionCardBody
              card={{ key: 'failed:f-1', at: null, kind: 'failed', card }}
              onAnswer={() => undefined}
            />
          </ThreadReplyContext.Provider>,
        );

      expect(slot(draw(null), 'reply')).toBeNull();
      expect(
        slot(
          draw({
            send: () => Promise.resolve(),
            upload: () => Promise.resolve(''),
          }),
          'reply',
        ),
      ).not.toBeNull();
    });
  });
});
