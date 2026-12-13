// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type DockCard, PinnedRequests } from './pinned-requests';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const question: DockCard = {
  id: 'pinned-height-question',
  kind: 'request',
  payload: { questions: [{ question: 'Which colour should the header be?' }] },
};

function classesOfRegion(): string[] {
  act(() => {
    root.render(
      <PinnedRequests
        requests={[question]}
        renderCard={() => <div>card</div>}
        askerOf={() => null}
      />,
    );
  });
  return container
    .querySelector<HTMLElement>('[data-slot="pinned-request"]')!
    .className.split(' ');
}

describe('PinnedRequests height', () => {
  it('is not capped at a share of the chat, so a long card may take all of it', () => {
    expect(
      classesOfRegion().filter((name) => /(^|:)max-h-/.test(name)),
    ).toEqual([]);
  });

  it('shrinks to what the chat has left, so the composer under it stays on screen', () => {
    expect(classesOfRegion()).toEqual(
      expect.arrayContaining(['min-h-0', 'shrink']),
    );
  });

  it('is sized by its cards, so a short card is not stretched', () => {
    expect(
      classesOfRegion().filter((name) =>
        /(^|:)(grow|flex-1|h-|min-h-\[|basis-)/.test(name),
      ),
    ).toEqual([]);
  });
});
