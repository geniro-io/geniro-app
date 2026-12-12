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
  QuestionPagesHeadLink,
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
  it('draws a page inline with one labelled full-screen button beside its title', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="preview"
      />,
      readerWith([PLAN]),
    );

    const labelled = [...document.querySelectorAll('button')].filter(
      (button) => button.textContent?.trim() === 'Open full screen',
    );
    expect(labelled).toHaveLength(1);
    expect(labelled[0]?.getAttribute('aria-label')).toBe(
      'Open Plan for the cache full screen',
    );
    expect(document.querySelector('iframe')).not.toBeNull();
  });

  it('keeps the corner control out of the accessibility tree so the labelled button is the only one with its name', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="preview"
      />,
      readerWith([PLAN]),
    );

    const named = buttonsNamed('Open Plan for the cache full screen');
    expect(named).toHaveLength(2);
    expect(
      named.filter((button) => button.closest('[aria-hidden="true"]') === null),
    ).toHaveLength(1);
  });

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

  it('draws the same placeholder when the listing cannot be read', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="preview"
      />,
      readerWith('failed'),
    );

    expect(container.textContent).toContain(PAGE_UNAVAILABLE_TEXT);
    expect(document.querySelector('iframe')).toBeNull();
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

  it('draws no attachments block and no "+N more" line when the set names no page', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={{ attachments: [] }}
        variant="preview"
      />,
      readerWith([PLAN]),
      () => undefined,
    );

    expect(
      document.querySelector('[data-slot="question-attachments"]'),
    ).toBeNull();
    expect(container.textContent).toBe('');
  });
});

describe('QuestionAttachments compact variant', () => {
  it('lays the cards in a wrapping row, each as wide as its content and its title cut only by the row', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="compact"
      />,
      readerWith([PLAN]),
    );

    const row = document.querySelector<HTMLElement>(
      '[data-slot="question-attachments"]',
    );
    expect(row?.className).toContain('flex-wrap');
    expect(row?.className).not.toContain('grid');
    expect(cards()[0]?.classList.contains('w-full')).toBe(false);
    expect(cards()[0]?.className).toContain('max-w-full');
    expect(
      document.querySelector('[data-slot="artifact-compact-title"]')?.className,
    ).toContain('truncate');
  });

  it('gives a page card its hover and press tones from tokens that differ from its window ground', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="compact"
      />,
      readerWith([PLAN]),
    );

    expect(cards()[0]?.className).toContain('is-hover:bg-card');
    expect(cards()[0]?.className).toContain('is-active:bg-secondary');
    expect(cards()[0]?.className).not.toContain('is-hover:bg-accent');
  });

  it('names a page with its kind in its tooltip and its name', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="compact"
      />,
      readerWith([{ ...PLAN, kind: 'plan' }]),
    );

    expect(cards()[0]?.getAttribute('aria-label')).toBe(
      'Plan, Plan for the cache, version 2',
    );
    expect(cards()[0]?.getAttribute('title')).toBe(
      'Plan · Plan for the cache · v2',
    );
  });

  it('draws one compact card per page, named by its full title, and loads no page until it is pressed', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="compact"
      />,
      readerWith([PLAN]),
    );

    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.getAttribute('aria-label')).toBe(
      'Plan for the cache, version 2',
    );
    expect(cards()[0]?.getAttribute('title')).toBe('Plan for the cache · v2');
    expect(
      cards()[0]?.querySelector('[data-slot="artifact-compact-version"]')
        ?.textContent,
    ).toBe('v2');
    expect(document.querySelector('iframe')).toBeNull();

    act(() => cards()[0]?.click());

    expect(document.querySelector('iframe')).not.toBeNull();
  });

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

  it('draws an unavailable page in the same frame, with its title, version and note and nothing to press', async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="compact"
      />,
      readerWith([]),
    );

    expect(pages().map((page) => page.dataset.state)).toEqual(['unavailable']);
    expect(cards()).toHaveLength(0);
    expect(pages()[0]?.textContent).toContain('Plan for the cache');
    expect(
      pages()[0]?.querySelector('[data-slot="artifact-compact-version"]')
        ?.textContent,
    ).toBe('v2');
    expect(pages()[0]?.textContent).toContain(PAGE_UNAVAILABLE_TEXT);
    expect(document.querySelector('iframe')).toBeNull();
  });

  it("holds a page's place with its own title line while the listing is read, so the card keeps its width", async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={PLAN_SET}
        variant="compact"
      />,
      stubThreadContextReader(() => Promise.resolve([]), {
        artifacts: () => new Promise(() => {}),
      }),
    );

    expect(pages().map((page) => page.dataset.state)).toEqual(['loading']);
    expect(
      pages()[0]?.querySelector('[role="status"]')?.getAttribute('aria-label'),
    ).toBe('Loading Plan for the cache');
    const placeholder = pages()[0]?.querySelector(
      '[data-slot="artifact-compact-loading"]',
    );
    expect(
      placeholder?.querySelector('[data-slot="artifact-compact-title"]')
        ?.textContent,
    ).toBe('Plan for the cache');
    expect(
      placeholder?.querySelector('[data-slot="artifact-compact-version"]')
        ?.textContent,
    ).toBe(`v${PLAN_SET.attachments[0]?.version}`);
    expect(placeholder?.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(cards()).toHaveLength(0);
  });

  it("draws no page in the thread's own card when the question names none", async () => {
    await draw(
      <QuestionAttachments
        threadRunId="thread-1"
        set={{ attachments: [] }}
        variant="compact"
      />,
      readerWith([PLAN]),
    );

    expect(cards()).toHaveLength(0);
    expect(document.querySelector('iframe')).toBeNull();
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

describe('QuestionPagesHeadLink', () => {
  const TWO_PAGES: QuestionAttachmentSet = {
    attachments: [
      { ...PLAN_SET.attachments[0]! },
      { kind: 'artifact', artifactId: 'report', title: 'Report', version: 1 },
    ],
  };

  function headLink(): HTMLButtonElement | null {
    return document.querySelector<HTMLButtonElement>(
      '[data-slot="question-pages-head-link"]',
    );
  }

  function more(): HTMLButtonElement | null {
    return document.querySelector<HTMLButtonElement>(
      '[data-slot="question-pages-head-more"]',
    );
  }

  it('names the first page by its title and version, and opens it full screen on a press', async () => {
    await draw(
      <QuestionPagesHeadLink threadRunId="thread-1" set={PLAN_SET} />,
      readerWith([PLAN]),
    );

    expect(headLink()?.getAttribute('aria-label')).toBe(
      'Plan for the cache, version 2',
    );
    expect(headLink()?.dataset.state).toBe('available');
    expect(
      headLink()?.querySelector('[data-slot="question-pages-head-version"]')
        ?.textContent,
    ).toBe('v2');
    expect(more()).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();

    act(() => headLink()?.click());

    expect(document.querySelector('iframe')).not.toBeNull();
  });

  it('puts every page after the first behind +N, whose menu lists them all and opens the one picked', async () => {
    await draw(
      <QuestionPagesHeadLink threadRunId="thread-1" set={TWO_PAGES} />,
      readerWith([PLAN, REPORT]),
    );

    expect(
      document.querySelectorAll('[data-slot="question-pages-head-link"]'),
    ).toHaveLength(1);
    expect(more()?.textContent).toBe('+1');
    expect(more()?.getAttribute('aria-label')).toBe('1 more page');

    act(() => more()?.click());
    const rows = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Plan for the cache'),
      expect.stringContaining('Report'),
    ]);
    act(() => rows[1]?.click());

    expect(document.querySelector('[role="option"]')).toBeNull();
    expect(document.querySelector('iframe')?.getAttribute('src')).toContain(
      'report',
    );
  });

  it('draws a page the listing does not hold as unavailable, its note in the tooltip, opening nothing', async () => {
    await draw(
      <QuestionPagesHeadLink threadRunId="thread-1" set={PLAN_SET} />,
      readerWith([]),
    );

    expect(headLink()?.dataset.state).toBe('unavailable');
    expect(headLink()?.getAttribute('aria-disabled')).toBe('true');
    expect(headLink()?.title).toContain(PAGE_UNAVAILABLE_TEXT);

    act(() => headLink()?.click());

    expect(document.querySelector('iframe')).toBeNull();
  });

  it('draws nothing for a question with no page, or without a thread reader', async () => {
    await draw(
      <QuestionPagesHeadLink
        threadRunId="thread-1"
        set={{ attachments: [] }}
      />,
      readerWith([PLAN]),
    );
    expect(container.innerHTML).toBe('');

    await draw(
      <QuestionPagesHeadLink threadRunId="thread-1" set={PLAN_SET} />,
      null,
    );
    expect(container.innerHTML).toBe('');
  });
});
