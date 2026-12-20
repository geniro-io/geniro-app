// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { afterPopstate } from '../__tests__/after-popstate';
import {
  isBusyButton,
  isHeldButton,
  unsettled,
} from '../__tests__/busy-button';
import { sharePanelsStub } from '../__tests__/share-panels';
import { downloadInBrowser } from '../browser-download';
import { ArtifactDialog } from './artifact-dialog';
import type * as artifactExportModule from './artifact-export';
import { buildArtifactFile } from './artifact-export';
import { type ArtifactSaver, useArtifactSaver } from './artifact-save';
import { ArtifactShareContext } from './artifact-share';
import { BrowserPaneContext } from './browser/browser-pane-context';
import {
  ArtifactAnswersContext,
  type ArtifactAnswersStore,
  ArtifactUrlContext,
  type PublishedArtifact,
} from './published-artifact';
import type { ArtifactSharing } from './use-artifact-sharing';

vi.mock('../browser-download', () => ({ downloadInBrowser: vi.fn() }));

vi.mock('./artifact-export', async (importOriginal) => ({
  ...(await importOriginal<typeof artifactExportModule>()),
  buildArtifactFile: vi.fn(),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const ARTIFACT: PublishedArtifact = {
  artifactId: 'plan',
  version: 1,
  title: 'Migration plan',
  summary: null,
  key: 'k'.repeat(64),
};

const PAGE_URL = 'http://127.0.0.1:47615/v1/artifacts/run-1/plan?key=kkk&v=1';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  history.replaceState(null, '');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('ArtifactDialog — a link the full-screen page opens', () => {
  it('goes to the system browser even while the chat browser pane is open', async () => {
    const openUrl = vi.fn();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <BrowserPaneContext.Provider
            value={{ openPane: vi.fn(), openUrl, isOpen: () => true }}>
            <ArtifactDialog artifact={ARTIFACT} open onClose={vi.fn()} />
          </BrowserPaneContext.Provider>
        </ArtifactUrlContext.Provider>,
      );
    });

    const frame = document.querySelector('iframe');
    expect(frame).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            source: 'geniro-artifact',
            type: 'link',
            href: 'https://example.com/a',
          },
          source: frame?.contentWindow ?? null,
        }),
      );
    });

    expect(open).toHaveBeenCalledExactlyOnceWith(
      'https://example.com/a',
      '_blank',
      'noopener',
    );
    expect(openUrl).not.toHaveBeenCalled();
  });
});

describe('ArtifactDialog — a picture the page shows, then the page', () => {
  const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';

  const pictureShown = (): boolean =>
    document.querySelector(`img[src="${PICTURE}"]`) !== null;

  const focusFrame = (): void => {
    act(() => {
      document.querySelector('iframe')?.focus();
    });
  };

  const postFromFrame = async (
    data: Record<string, unknown>,
  ): Promise<void> => {
    const frame = document.querySelector('iframe');
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { source: 'geniro-artifact', ...data },
          source: frame?.contentWindow ?? null,
        }),
      );
    });
  };

  it('closes the picture on the first Escape, and the page on the second', async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <ArtifactDialog artifact={ARTIFACT} open onClose={onClose} />
        </ArtifactUrlContext.Provider>,
      );
    });

    focusFrame();
    await postFromFrame({ type: 'picture', src: PICTURE, alt: 'Before' });
    expect(pictureShown()).toBe(true);

    await afterPopstate(
      () =>
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        ),
      'the picture’s Escape',
    );
    expect(pictureShown()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).not.toBeNull();

    focusFrame();
    await afterPopstate(
      () =>
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { source: 'geniro-artifact', type: 'escape' },
            source: document.querySelector('iframe')?.contentWindow ?? null,
          }),
        ),
      'the page’s Escape',
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ArtifactDialog — the footer', () => {
  function storeHolding(values: Record<string, unknown>): ArtifactAnswersStore {
    return {
      read: () => Promise.resolve(values),
      save: (_artifactId, changes) => Promise.resolve(changes),
      subscribe: () => () => undefined,
    };
  }

  async function mountWith(store: ArtifactAnswersStore): Promise<void> {
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <ArtifactAnswersContext.Provider value={store}>
            <ArtifactDialog artifact={ARTIFACT} open onClose={vi.fn()} />
          </ArtifactAnswersContext.Provider>
        </ArtifactUrlContext.Provider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
  }

  function footer(): string {
    return (
      document.querySelector('[data-slot="artifact-footer"]')?.textContent ?? ''
    );
  }

  it('counts the answers the page holds, and says the update time is not recorded', async () => {
    await mountWith(storeHolding({ choice: 'second', note: 'keep it' }));

    expect(footer()).toContain('2 answers saved on the page');
    expect(footer()).toContain('Updated time is not recorded');
  });

  it('says no answers are saved when the page holds none', async () => {
    await mountWith(storeHolding({}));

    expect(footer()).toContain('No answers saved on the page');
  });

  it('gives each footer note a one-line short form for a phone', async () => {
    await mountWith(storeHolding({}));

    const short = Array.from(
      document.querySelectorAll('[data-slot="artifact-footer"] .sm\\:hidden'),
      (node) => node.textContent,
    );
    expect(short).toEqual(['No answers saved', 'Update time not recorded']);
  });
});

describe('ArtifactDialog — the header', () => {
  it('draws Share and Save in the corner ✕’s box and glyph size', async () => {
    const saver: ArtifactSaver = {
      canSave: true,
      save: vi.fn(),
      savingFrom: null,
      failure: null,
      dismiss: vi.fn(),
    };
    const sharing = {
      shareOf: () => null,
      ...sharePanelsStub(),
    } as unknown as ArtifactSharing;
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <ArtifactShareContext.Provider value={sharing}>
            <ArtifactDialog
              artifact={ARTIFACT}
              open
              onClose={vi.fn()}
              saver={saver}
            />
          </ArtifactShareContext.Provider>
        </ArtifactUrlContext.Provider>,
      );
    });
    const classesOf = (label: RegExp): string[] =>
      (
        [...document.body.querySelectorAll('[role="dialog"] button')].find(
          (b) => label.test(b.getAttribute('aria-label') ?? ''),
        )?.className ?? ''
      ).split(' ');

    for (const label of [/^Share /, /^Save /, /^Close$/]) {
      expect(classesOf(label)).toEqual(
        expect.arrayContaining(['size-[44px]', '[&>svg]:size-[20px]']),
      );
    }
    // Nothing narrower takes the box back on a phone, and the ✕'s glyph is sized on itself.
    expect(classesOf(/^Save /)).not.toContain('max-sm:size-touch');
    expect(classesOf(/^Share /)).not.toContain('max-sm:size-touch');
    expect(
      document.body
        .querySelector('[role="dialog"] button[aria-label="Close"] svg')
        ?.getAttribute('class'),
    ).toContain('size-[20px]');
  });

  it('spins on Try again, keeping its label, while a failed save is being tried again', async () => {
    const saver: ArtifactSaver = {
      canSave: true,
      save: vi.fn(),
      savingFrom: 'retry',
      failure: {
        message: 'Couldn’t save the page.',
        detail: null,
        reason: 'the page could not be read',
        source: null,
      },
      dismiss: vi.fn(),
    };
    const sharing = {
      shareOf: () => null,
      ...sharePanelsStub(),
    } as unknown as ArtifactSharing;
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <ArtifactShareContext.Provider value={sharing}>
            <ArtifactDialog
              artifact={ARTIFACT}
              open
              onClose={vi.fn()}
              saver={saver}
            />
          </ArtifactShareContext.Provider>
        </ArtifactUrlContext.Provider>,
      );
    });
    const retry = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent === 'Try again',
    )!;

    expect(isBusyButton(retry)).toBe(true);
    await act(async () => retry.click());
    expect(saver.save).not.toHaveBeenCalled();
  });

  it('holds Try again, without spinning it, while the header Save is saving', async () => {
    const saver: ArtifactSaver = {
      canSave: true,
      save: vi.fn(),
      savingFrom: 'save',
      failure: {
        message: 'Couldn’t save the page.',
        detail: null,
        reason: 'the page could not be read',
        source: null,
      },
      dismiss: vi.fn(),
    };
    const sharing = {
      shareOf: () => null,
      ...sharePanelsStub(),
    } as unknown as ArtifactSharing;
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <ArtifactShareContext.Provider value={sharing}>
            <ArtifactDialog
              artifact={ARTIFACT}
              open
              onClose={vi.fn()}
              saver={saver}
            />
          </ArtifactShareContext.Provider>
        </ArtifactUrlContext.Provider>,
      );
    });
    const retry = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent === 'Try again',
    )!;

    expect(isHeldButton(retry)).toBe(true);
    await act(async () => retry.click());
    expect(saver.save).not.toHaveBeenCalled();
  });

  it('keeps Try again on screen as the busy button while the real saver repeats a failed save, and clears the failure once the file is read', async () => {
    const read = unsettled<string>();
    vi.mocked(buildArtifactFile)
      .mockRejectedValueOnce(new Error('the page could not be read'))
      .mockReturnValueOnce(read.promise);
    function SavingDialog(): React.JSX.Element {
      const saver = useArtifactSaver();
      return (
        <ArtifactDialog
          artifact={ARTIFACT}
          open
          onClose={vi.fn()}
          saver={saver}
        />
      );
    }
    const sharing = {
      shareOf: () => null,
      ...sharePanelsStub(),
    } as unknown as ArtifactSharing;
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <ArtifactShareContext.Provider value={sharing}>
            <SavingDialog />
          </ArtifactShareContext.Provider>
        </ArtifactUrlContext.Provider>,
      );
    });
    const named = (name: string): HTMLButtonElement | undefined =>
      [...document.body.querySelectorAll('button')].find(
        (button) => button.textContent === name,
      );
    await act(async () =>
      document.body
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Save Migration plan as an HTML file"]',
        )!
        .click(),
    );
    const retry = named('Try again')!;
    expect(retry).toBeDefined();
    retry.focus();

    await act(async () => retry.click());

    expect(named('Try again')).toBe(retry);
    expect(isBusyButton(retry)).toBe(true);
    expect(retry.textContent).toBe('Try again');
    expect(document.activeElement).toBe(retry);
    expect(buildArtifactFile).toHaveBeenCalledTimes(2);
    const headerSave = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Save Migration plan as an HTML file"]',
    )!;
    expect(headerSave.hasAttribute('aria-busy')).toBe(false);
    expect(isHeldButton(headerSave)).toBe(true);

    await act(async () => read.settle('<html></html>'));
    expect(downloadInBrowser).toHaveBeenCalledTimes(1);
    expect(named('Try again')).toBeUndefined();
  });
});
