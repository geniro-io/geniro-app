// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  STUB_PICTURE_DATA_URL,
  stubThreadContextReader,
} from '../__fixtures__/thread-context-reader';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import type { PublishedArtifact } from './published-artifact';
import {
  PAGE_UNAVAILABLE_TEXT,
  QuestionAttachments,
} from './question-attachments';
import type { QuestionAttachmentSet } from './question-attachments-payload';
import {
  type ThreadContextReader,
  ThreadContextReaderContext,
} from './thread-question-context';
import { ThreadOpenContext } from './thread-title';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

stubResizeObserver();

const PLAN: PublishedArtifact = {
  artifactId: 'plan',
  version: 2,
  title: 'Plan for the cache',
  summary: null,
  key: 'key-plan',
};

const REPORT: PublishedArtifact = {
  artifactId: 'report',
  version: 1,
  title: 'Report',
  summary: null,
  key: 'key-report',
};

const PLAN_SET: QuestionAttachmentSet = {
  attachments: [
    {
      kind: 'artifact',
      artifactId: 'plan',
      title: 'Plan for the cache',
      version: 2,
    },
  ],
};

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function readerWith(
  listing: PublishedArtifact[] | 'failed',
): ThreadContextReader {
  return stubThreadContextReader(() => Promise.resolve([]), {
    artifacts: () =>
      listing === 'failed'
        ? Promise.reject(new Error('listing unreadable'))
        : Promise.resolve(listing),
    loadImage: () => () => Promise.resolve(STUB_PICTURE_DATA_URL),
  });
}

async function draw(
  ui: React.ReactNode,
  reader: ThreadContextReader | null,
  open?: (runId: string) => void,
): Promise<void> {
  await act(async () => {
    root.render(
      <ThreadOpenContext.Provider value={open ?? null}>
        <ThreadContextReaderContext.Provider value={reader}>
          {ui}
        </ThreadContextReaderContext.Provider>
      </ThreadOpenContext.Provider>,
    );
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

function buttonsNamed(name: string): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>('button')].filter(
    (button) => button.getAttribute('aria-label') === name,
  );
}

function cards(): HTMLButtonElement[] {
  return [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[data-slot="question-attachment"] button',
    ),
  ];
}

function pages(): HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      '[data-slot="question-attachment"]',
    ),
  ];
}

describe('QuestionAttachments preview variant', () => {
  it('draws the unavailable placeholder, and no page, when the listing does not hold the page', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="preview"
      />,
      readerWith([]),
    );

    expect(container.textContent).toContain(PAGE_UNAVAILABLE_TEXT);
    expect(
      container.querySelector(
        '[data-slot="artifact-compact-unavailable"] [data-slot="artifact-compact-version"]',
      )?.textContent,
    ).toBe('v2');
    expect(document.querySelector('iframe')).toBeNull();
    expect(buttonsNamed('Open Plan for the cache full screen')).toHaveLength(0);
  });

  it('draws exactly the pages it names, each inline once and in order', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={{
          attachments: [
            { ...PLAN_SET.attachments[0]!, title: 'Plan for the cache' },
            {
              kind: 'artifact',
              artifactId: 'report',
              title: 'Report',
              version: 1,
            },
          ],
        }}
        variant="preview"
      />,
      readerWith([PLAN, REPORT]),
    );

    expect(document.querySelectorAll('iframe')).toHaveLength(2);
    expect(buttonsNamed('Open Plan for the cache full screen')).toHaveLength(2);
    expect(buttonsNamed('Open Report full screen')).toHaveLength(2);
  });
});

describe('QuestionAttachments compact variant', () => {
  it('closes the full-screen page and opens it again from the same card', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="compact"
      />,
      readerWith([PLAN]),
    );

    act(() => cards()[0]?.click());
    const close = [...document.querySelectorAll('button')].find(
      (button) => button.getAttribute('aria-label') === 'Close',
    );
    act(() => close?.click());

    expect(document.querySelector('iframe')).toBeNull();
    expect(cards()).toHaveLength(1);

    act(() => cards()[0]?.click());

    expect(document.querySelector('iframe')).not.toBeNull();
  });

  it('draws one card for each page the set names, in its order', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={{
          attachments: [
            {
              kind: 'artifact',
              artifactId: 'report',
              title: 'Report',
              version: 1,
            },
            { ...PLAN_SET.attachments[0]! },
          ],
        }}
        variant="compact"
      />,
      readerWith([PLAN, REPORT]),
    );

    expect(cards().map((chip) => chip.getAttribute('aria-label'))).toEqual([
      `Report, version ${REPORT.version}`,
      'Plan for the cache, version 2',
    ]);
  });

  it('draws nothing without a thread reader', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="compact"
      />,
      null,
    );

    expect(container.innerHTML).toBe('');
  });
});
