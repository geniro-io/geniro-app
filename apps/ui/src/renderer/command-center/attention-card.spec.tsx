// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { questionRequest } from '../__fixtures__/open-requests';
import { ThreadOpenContext } from '../chats/thread-title';
import { CardLayoutProvider } from '../components/transcript-card';
import { AttentionCardBody } from './attention-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function drawGalleryQuestion(onOpen: (runId: string) => void): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() =>
    root.render(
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
    ),
  );
  return container;
}

describe('AttentionCardBody in the gallery', () => {
  it('draws a question with no fold control, its thread title and Go to thread in the card header', () => {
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
      '[data-slot="attention-request-go"]',
    );
    expect(go).not.toBeNull();
    expect(card!.textContent).toContain('Fix the login redirect');
    go!.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
