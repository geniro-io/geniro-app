// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { boardCard } from '../__fixtures__/board-cards';
import { KNOWLEDGE_ARCHIVE_INPUT } from '../__fixtures__/knowledge-step';
import {
  openRequest,
  questionRequest,
  scheduleProposalInput,
} from '../__fixtures__/open-requests';
import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import { KnowledgeOpenContext } from '../chats/knowledge-tool-row';
import { ThreadContextReaderContext } from '../chats/thread-question-context';
import { readReplyDraft, ThreadReplyContext } from '../chats/thread-reply';
import { ThreadOpenContext } from '../chats/thread-title';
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
          onCloseItem={() => undefined}
        />
      </ThreadOpenContext.Provider>
    </CardLayoutProvider>,
  );
}

describe('a schedule card in the gallery', () => {
  it('names the thread that asks above the card', () => {
    const container = mountCard(
      <CardLayoutProvider value="gallery">
        <AttentionCardBody
          card={{
            key: 'request:t:s-1',
            at: null,
            kind: 'approval',
            request: openRequest(
              't',
              's-1',
              {
                toolName: 'propose_schedule',
                input: scheduleProposalInput('delete'),
              },
              { title: 'Move the updates to knowledge' },
            ),
          }}
          onAnswer={() => undefined}
          onCloseItem={() => undefined}
        />
      </CardLayoutProvider>,
    );

    const proposal = container.querySelector(
      '[data-slot="schedule-proposal-card"]',
    )!;
    expect(
      proposal.querySelector('[data-slot="attention-request-context"]')
        ?.textContent,
    ).toContain('Move the updates to knowledge');
    expect(proposal.textContent).toContain('Agent wants to delete a schedule');
  });
});

describe('a knowledge card in the gallery', () => {
  it('answers in its own words, opens its document, and keeps the chat’s messages unread under it', () => {
    const read = vi.fn().mockResolvedValue([]);
    const openKnowledge = vi.fn();
    const answered = vi.fn();
    const container = mountCard(
      <KnowledgeOpenContext.Provider value={openKnowledge}>
        <ThreadContextReaderContext.Provider
          value={stubThreadContextReader(read)}>
          <AttentionCardBody
            card={{
              key: 'request:t:k-1',
              at: null,
              kind: 'approval',
              request: openRequest('t', 'k-1', {
                toolName: 'knowledge_manage',
                input: KNOWLEDGE_ARCHIVE_INPUT,
              }),
            }}
            onAnswer={answered}
            onCloseItem={() => undefined}
          />
        </ThreadContextReaderContext.Provider>
      </KnowledgeOpenContext.Provider>,
    );
    const press = (label: string): void => {
      const button = [...container.querySelectorAll('button')].find(
        (candidate) => candidate.textContent === label,
      );
      act(() => button!.click());
    };
    const { knowledge } = KNOWLEDGE_ARCHIVE_INPUT;

    for (const words of [
      knowledge.documents[0].title,
      knowledge.reason,
      knowledge.replacedBy.path,
      knowledge.lost,
      knowledge.checks[0].items[0].text,
      knowledge.after,
    ]) {
      expect(container.textContent).toContain(words);
    }
    expect(read).not.toHaveBeenCalled();

    press('Show messages');
    expect(read).toHaveBeenCalledWith('t', 'k-1');
    press('Open');
    expect(openKnowledge).toHaveBeenCalledWith({ documentId: 'doc-1' });
    press('Keep');
    expect(answered.mock.calls[0]?.[1]).toBe(false);
  });
});

describe('a permission in the gallery', () => {
  it.each([
    {
      title: 'a tool',
      payload: { toolName: 'Delete `src/a.ts`', input: { path: 'src/a.ts' } },
      asks: 'Agent wants to run a toolDelete `src/a.ts`',
    },
    {
      title: 'a command',
      payload: { toolName: 'Bash', input: { command: 'rm -rf dist' } },
      asks: 'Agent wants to run a command',
    },
    {
      title: 'a call of another server',
      payload: { toolName: 'mcp__linear__create_issue', input: { team: 'A' } },
      asks: 'Agent wants to call linear · create_issue',
    },
    {
      title: 'a message to another chat',
      payload: {
        toolName: 'message_thread',
        input: { thread: 't', message: 'Stop' },
        threadTitle: 'Pelican',
        threadText: 'Stop',
      },
      asks: 'Agent wants to send a message to Pelican',
    },
    {
      title: 'a goal’s command',
      payload: {
        toolName: 'goal_check',
        input: {
          commands: [
            {
              goalId: 'g1',
              goalText: 'One charge per order',
              command: 'pnpm e2e',
              folder: '/repo',
              timeoutMinutes: 10,
            },
          ],
        },
      },
      asks: 'Agent asks Geniro to check a goal with a command',
    },
  ])('says what is asked for: $title', ({ payload, asks }) => {
    const container = mountCard(
      <CardLayoutProvider value="gallery">
        <AttentionCardBody
          card={{
            key: 'request:t:p-1',
            at: null,
            kind: 'approval',
            request: openRequest('t', 'p-1', payload, { title: 'Clean up' }),
          }}
          onAnswer={() => undefined}
          onCloseItem={() => undefined}
        />
      </CardLayoutProvider>,
    );

    const card = container.querySelector('[data-slot="transcript-card"]')!;
    expect(
      card.querySelector('[data-slot="inbox-card-title"]')?.textContent,
    ).toBe('Clean up');
    expect(
      card.querySelector('[data-slot="transcript-card-header"]')?.textContent,
    ).toBe(asks);
  });
});

describe('AttentionCardBody in the gallery', () => {
  it('heads a question with its chat and one line about it, offers Open chat, and has no fold control', () => {
    const onOpen = vi.fn();
    const container = drawGalleryQuestion(onOpen);
    const card = container.querySelector<HTMLElement>(
      '[data-slot="question-card"]',
    );
    expect(card).not.toBeNull();
    expect(
      container.querySelector('[data-slot="question-card-toggle"]'),
    ).toBeNull();
    const go = container.querySelector<HTMLButtonElement>(
      '[data-slot="attention-request-go"]',
    );
    expect(
      card!.querySelector('[data-slot="inbox-card-status"]')?.textContent,
    ).toContain('Agent asks');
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
            onCloseItem={() => undefined}
          />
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
        onCloseItem={() => undefined}
        onRetry={onRetry}
      />,
    );
  }

  it('leads with Try again, which runs the thread again through the page', async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    const container = drawFailed(onRetry);
    const retry = container.querySelector<HTMLButtonElement>(
      '[data-slot="inbox-card-retry"]',
    )!;

    expect(container.querySelector('[data-form="main"]')).toBe(retry);
    await act(async () => {
      retry.click();
      await Promise.resolve();
    });
    expect(onRetry).toHaveBeenCalledWith('f-1');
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

    it('offers Open chat, which opens its thread', () => {
      const onOpen = vi.fn();
      const card = boardCard('f-1', { status: 'failed', title: 'Flaky e2e' });
      const container = mountCard(
        <ThreadOpenContext.Provider value={onOpen}>
          <AttentionCardBody
            card={{ key: 'failed:f-1', at: null, kind: 'failed', card }}
            onAnswer={() => undefined}
            onCloseItem={() => undefined}
          />
        </ThreadOpenContext.Provider>,
      );

      act(() => slot(container, 'go')!.click());
      expect(onOpen).toHaveBeenCalledExactlyOnceWith('f-1');
      expect(slot(container, 'more')).toBeNull();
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
            onCloseItem={() => undefined}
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
              onCloseItem={() => undefined}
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
