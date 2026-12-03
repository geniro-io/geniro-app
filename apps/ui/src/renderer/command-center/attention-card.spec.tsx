// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { boardCard } from '../__fixtures__/board-cards';
import { questionRequest } from '../__fixtures__/open-requests';
import { ThreadOpenContext } from '../chats/thread-title';
import { CardLayoutProvider } from '../components/transcript-card';
import { AttentionCardBody } from './attention-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { root: Root; container: HTMLElement }[] = [];

afterEach(() => {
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
        />
      </ThreadOpenContext.Provider>
    </CardLayoutProvider>,
  );
}

describe('AttentionCardBody in the gallery', () => {
  it('heads a question with the chat card’s own thread block: Open chat, the thread and its messages, and no fold control', () => {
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
      card!.querySelector(
        '[data-slot="attention-request-context"] [data-slot="attention-request-head"]',
      ),
    ).not.toBeNull();
    expect(go).not.toBeNull();
    expect(card!.textContent).toContain('Fix the login redirect');
    go!.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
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
      '[data-slot="attention-failed-retry"]',
    )!;
    const footer = retry.parentElement!;

    expect(footer.firstElementChild).toBe(retry);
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
      container.querySelector('[data-slot="attention-failed-retry"]'),
    ).toBeNull();
  });
});
