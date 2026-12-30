// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { boardCard } from '../__fixtures__/board-cards';
import { ThreadReportsContext } from '../chats/thread-done-context';
import { CardLayoutProvider } from '../components/transcript-card';
import { AttentionCardBody } from './attention-card';
import type { AttentionCard } from './use-attention-cards';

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

function draw(
  card: AttentionCard,
  reports: ReadonlyMap<string, string> | null = null,
): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  act(() =>
    root.render(
      <CardLayoutProvider value="gallery">
        <ThreadReportsContext.Provider value={reports}>
          <AttentionCardBody
            card={card}
            onAnswer={() => undefined}
            onCloseItem={() => undefined}
          />
        </ThreadReportsContext.Provider>
      </CardLayoutProvider>,
    ),
  );
  return container;
}

const whatHappened = (container: HTMLElement): string =>
  container.querySelector('[data-slot="inbox-card-what-happened"]')
    ?.textContent ?? '';

describe('InboxThreadCard with no recorded summary', () => {
  it('says why a failed thread failed, from its newest error', () => {
    const card = boardCard('f-1', {
      status: 'failed',
      title: 'Flaky e2e',
      activity: 'Run the e2e suite.',
      failure: 'The e2e run timed out on the login page.',
    });
    const container = draw({
      key: 'failed:f-1',
      at: null,
      kind: 'failed',
      card,
    });

    expect(whatHappened(container)).toContain(
      'The e2e run timed out on the login page.',
    );
  });

  it("shows a finished thread's report folded in its place, the live one over the board's", () => {
    const card = boardCard('t-1', {
      column: 'done',
      report: 'The board report.',
    });
    const finished: AttentionCard = {
      key: 'finished:t-1',
      at: null,
      kind: 'finished',
      card,
    };

    expect(whatHappened(draw(finished))).toContain('The board report.');
    expect(
      whatHappened(draw(finished, new Map([['t-1', 'The live report.']]))),
    ).toContain('The live report.');
  });

  it('marks a thread a messenger started, and no other', () => {
    const card = boardCard('t-3', { column: 'done' });
    const markOf = (shown: typeof card): Element | null =>
      draw({
        key: 'finished:t-3',
        at: null,
        kind: 'finished',
        card: shown,
      }).querySelector('[aria-label="Started from Slack"]');

    expect(markOf(card)).toBeNull();
    expect(
      markOf({ ...card, run: { ...card.run, startedFrom: 'slack' } }),
    ).not.toBeNull();
  });

  it('names the pull request the thread opened when the view does not know the thread', () => {
    const card = boardCard('t-2', { column: 'done' });
    const opened = {
      ...card,
      run: {
        ...card.run,
        pullRequests: [
          {
            opened: true,
            number: 412,
            url: 'https://github.com/acme/app/pull/412',
          },
        ],
      },
    } as typeof card;
    const container = draw({
      key: 'finished:t-2',
      at: null,
      kind: 'finished',
      card: opened,
    });

    expect(
      container.querySelector('[data-slot="inbox-card-pull-request"]')
        ?.textContent,
    ).toContain('412');
  });
});
