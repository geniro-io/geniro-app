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
import { useArtifactSaver } from './artifact-save';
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
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true,
      value: { isActive: true },
    });
    await act(async () => {
      frame?.focus();
      const port: {
        onmessage?: (sent: { data: string }) => void;
        close: () => void;
      } = { close: vi.fn() };
      const event = new MessageEvent('message', {
        data: { source: 'geniro-artifact', type: 'links' },
        source: frame?.contentWindow ?? null,
      });
      Object.defineProperty(event, 'ports', { value: [port] });
      window.dispatchEvent(event);
      port.onmessage?.({ data: 'https://example.com/a' });
    });

    Reflect.deleteProperty(navigator, 'userActivation');

    expect(open).toHaveBeenCalledExactlyOnceWith(
      'https://example.com/a',
      '_blank',
      'noopener',
    );
    expect(openUrl).not.toHaveBeenCalled();
  });
});

describe('ArtifactDialog — the keyboard', () => {
  it('brings focus back to the header when Tab leaves the page', async () => {
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <ArtifactDialog artifact={ARTIFACT} open onClose={vi.fn()} />
        </ArtifactUrlContext.Provider>,
      );
    });
    act(() => document.querySelector('iframe')!.focus());

    act(() =>
      document
        .querySelector<HTMLElement>('[data-slot="artifact-page-end"]')!
        .focus(),
    );

    expect(document.activeElement).toBe(
      document.querySelector('[role="dialog"] button'),
    );
  });

  it('leaves Shift+Tab from the header to the browser, which goes on into the page', async () => {
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <ArtifactDialog artifact={ARTIFACT} open onClose={vi.fn()} />
        </ArtifactUrlContext.Provider>,
      );
    });
    const first = document.querySelector<HTMLElement>(
      '[role="dialog"] button',
    )!;
    act(() => first.focus());
    const press = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });

    act(() => void first.dispatchEvent(press));

    expect(press.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(
      document.querySelector('[data-slot="artifact-page-end"]'),
    );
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
      runId: 'run-1',
      read: () => Promise.resolve(values),
      save: (_artifactId, changes) => Promise.resolve(changes),
      subscribe: () => () => undefined,
    };
  }

  async function mountWith(
    store: ArtifactAnswersStore,
    artifact: PublishedArtifact = ARTIFACT,
  ): Promise<void> {
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <ArtifactAnswersContext.Provider value={store}>
            <ArtifactDialog artifact={artifact} open onClose={vi.fn()} />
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

  it('reads no answers while it is closed', async () => {
    const read = vi.fn(() => Promise.resolve({}));
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => PAGE_URL}>
          <ArtifactAnswersContext.Provider
            value={{ ...storeHolding({}), read }}>
            <ArtifactDialog
              artifact={ARTIFACT}
              open={false}
              onClose={vi.fn()}
            />
          </ArtifactAnswersContext.Provider>
        </ArtifactUrlContext.Provider>,
      );
    });

    expect(read).not.toHaveBeenCalled();
    await mountWith({ ...storeHolding({}), read });
    expect(read).toHaveBeenCalled();
  });

  it('counts the answers the page holds, and says the update time is not recorded', async () => {
    await mountWith(storeHolding({ choice: 'second', note: 'keep it' }));

    expect(footer()).toContain('2 answers saved on the page');
    expect(footer()).toContain('Updated time is not recorded');
  });

  it('says when the version on screen was published', async () => {
    const at = new Date();
    at.setHours(15, 12);
    await mountWith(storeHolding({}), {
      ...ARTIFACT,
      updatedAt: at.toISOString(),
    });

    expect(footer()).toContain('Updated 15:12');
    expect(footer()).not.toContain('not recorded');
  });
});

describe('ArtifactDialog — the header', () => {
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
    const menuRow = async (): Promise<HTMLButtonElement> => {
      await act(async () =>
        document.body
          .querySelector<HTMLButtonElement>(
            'button[aria-label="More for Migration plan"]',
          )!
          .click(),
      );
      return [
        ...document.body.querySelectorAll<HTMLButtonElement>(
          '[role="menuitem"]',
        ),
      ].find((each) => each.textContent === 'Save as an HTML file')!;
    };
    const save = await menuRow();
    await act(async () => save.click());
    const retry = named('Try again')!;
    expect(retry).toBeDefined();
    retry.focus();

    await act(async () => retry.click());

    expect(named('Try again')).toBe(retry);
    expect(isBusyButton(retry)).toBe(true);
    expect(retry.textContent).toBe('Try again');
    expect(document.activeElement).toBe(retry);
    expect(buildArtifactFile).toHaveBeenCalledTimes(2);
    expect(isHeldButton(await menuRow())).toBe(true);

    await act(async () => read.settle('<html></html>'));
    expect(downloadInBrowser).toHaveBeenCalledTimes(1);
    expect(named('Try again')).toBeUndefined();
  });
});
