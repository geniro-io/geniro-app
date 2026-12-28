// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { afterPopstate } from '../__tests__/after-popstate';
import { unsettled } from '../__tests__/busy-button';
import { pressRowMenuItem } from '../__tests__/row-menu';
import { sharePanelsStub } from '../__tests__/share-panels';
import { TOUCH_DEVICE_QUERY } from '../components/use-touch-device';
import type * as remoteSessionModule from '../remote/remote-session';
import { ArtifactCard } from './artifact-block';
import { ArtifactShareContext } from './artifact-share';
import {
  ArtifactUrlContext,
  type PublishedArtifact,
} from './published-artifact';
import {
  type ArtifactSharing,
  useArtifactSharing,
} from './use-artifact-sharing';

const remote = vi.hoisted(() => ({ value: false }));

vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteSessionModule>()),
  isRemoteRuntime: () => remote.value,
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
});

let framed = false;

async function render(
  artifact: PublishedArtifact = ARTIFACT,
  latest = true,
): Promise<void> {
  await act(async () => {
    root.render(
      <ArtifactUrlContext.Provider
        // Mirrors `artifactPageUrl`'s own contract, including the raw flag —
        // a provider that ignored the option would let a test assert `raw=1`
        // against a string the test itself wrote. The real builder is pinned
        // in `published-artifact.spec.ts`.
        value={(a, options) =>
          `http://127.0.0.1:1/a?v=${a.version}${options?.raw === true ? '&raw=1' : ''}`
        }>
        <ArtifactCard
          artifact={artifact}
          latest={latest}
          labelledFullScreen={framed}
        />
      </ArtifactUrlContext.Provider>,
    );
  });
}

/** The card's own frame; the dialog's is portalled onto the document. */
const inlineFrame = (): HTMLIFrameElement | null =>
  container.querySelector('iframe');

const button = (label: RegExp): HTMLButtonElement => {
  const found = [...container.querySelectorAll('button')].find((b) =>
    label.test(b.getAttribute('aria-label') ?? b.textContent ?? ''),
  );
  if (!found) {
    throw new Error(`no button matching ${String(label)}`);
  }
  return found;
};

/**
 * The save path stubbed at both of its ends — the fetch that reads the page,
 * and the preload channel that would open a native panel.
 */
function stubSaving(html = '<html><head></head><body>p</body></html>'): {
  saveArtifact: ReturnType<typeof vi.fn>;
  fetched: string[];
} {
  const fetched: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      fetched.push(url);
      return Promise.resolve({
        ok: true,
        status: 200,
        text: () => Promise.resolve(html),
      });
    }),
  );
  const saveArtifact = vi.fn(() =>
    Promise.resolve({ saved: false, path: null }),
  );
  vi.stubGlobal('geniro', { saveArtifact });
  return { saveArtifact, fetched };
}

afterEach(() => {
  vi.unstubAllGlobals();
  remote.value = false;
});

describe('ArtifactCard — saving the page as a file', () => {
  it('fetches the RAW document and hands it to the save channel', async () => {
    // The wrapper is a postMessage handshake with an embedder, so a file the
    // user sends to somebody must not carry it.
    const { saveArtifact, fetched } = stubSaving();
    await render();

    await act(async () => {
      button(/Save .* as an HTML file/).click();
    });

    expect(fetched[0]).toContain('raw=1');
    expect(saveArtifact).toHaveBeenCalledTimes(1);
    const sent = saveArtifact.mock.calls[0]![0] as {
      suggestedName: string;
      html: string;
    };
    expect(sent.suggestedName).toBe('Migration-plan');
    expect(sent.html).toContain('<body>p</body>');
  });

  it('says so when the page could not be read', async () => {
    // A refusal written to disk under the plan's own name would be a file
    // containing the words "not found".
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 404,
          text: () => Promise.resolve('no'),
        }),
      ),
    );
    vi.stubGlobal('geniro', { saveArtifact: vi.fn() });
    await render();

    await act(async () => {
      button(/Save .* as an HTML file/).click();
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(
      /404/,
    );
  });

  it('in a paired browser, downloads the file from the full-screen header and never asks the Mac', async () => {
    remote.value = true;
    const { saveArtifact, fetched } = stubSaving();
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return 'blob:page';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clicked: { href: string; download: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ href: this.href, download: this.download });
    });
    await render();
    await act(async () => {
      button(/^Open Migration plan full screen$/).click();
    });

    await pressRowMenuItem(
      document.body.querySelector<HTMLButtonElement>(
        '[role="dialog"] button[aria-label="More for Migration plan"]',
      )!,
      'Save as an HTML file',
    );

    expect(fetched[0]).toContain('raw=1');
    expect(clicked).toEqual([
      { href: 'blob:page', download: 'Migration-plan.html' },
    ]);
    expect(await blobs[0]!.text()).toContain('<body>p</body>');
    expect(saveArtifact).not.toHaveBeenCalled();
  });

  it('draws NO save control when the page cannot be addressed', async () => {
    // Same rule the frame follows: without a URL builder there is nothing to
    // fetch, so a button here would be a press that does nothing.
    await act(async () => {
      root.render(<ArtifactCard artifact={ARTIFACT} latest />);
    });

    expect(
      [...container.querySelectorAll('button')].some((b) =>
        /Save/.test(b.getAttribute('aria-label') ?? ''),
      ),
    ).toBe(false);
  });
});

describe('ArtifactCard', () => {
  beforeEach(() => {
    framed = true;
  });
  afterEach(() => {
    framed = false;
  });

  it('starts FOLDED when a later version has superseded it', async () => {
    // Every publish keeps its card, so a plan revised ten times would hold ten
    // live documents at once if each opened itself.
    await render(ARTIFACT, false);
    expect(inlineFrame()).toBeNull();
  });

  it('puts its controls on the FRAME while the card is open', async () => {
    // REPORTED as "i wanna move icons for open and download artifact to
    // border, now they have a lot of margin from bottom" — on the heading they
    // sat a summary line and two margins above the page they act on. Pinned as
    // "do the buttons share a box with the iframe", which is what being on the
    // frame's corner MEANS; jsdom computes no layout, so the position itself
    // is unobservable here and the containment is the fact that decides it.
    await render();
    const frame = inlineFrame();
    expect(frame).not.toBeNull();

    expect(
      button(/Save .* as an HTML file/)
        .closest('div')
        ?.contains(frame),
    ).toBe(true);
    const fullScreenControls = [...container.querySelectorAll('button')].filter(
      (b) => /full screen/i.test(b.getAttribute('aria-label') ?? ''),
    );
    expect(
      fullScreenControls.some((b) => b.closest('div')?.contains(frame)),
    ).toBe(true);
  });
});

describe('ArtifactCard — the full-screen header', () => {
  it('draws one share control in the popup, the card’s own action and no second one', async () => {
    const sharing = {
      shareOf: () => null,
      ...sharePanelsStub(),
    } as unknown as ArtifactSharing;
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => 'http://127.0.0.1:1/a'}>
          <ArtifactShareContext.Provider value={sharing}>
            <ArtifactCard artifact={ARTIFACT} latest />
          </ArtifactShareContext.Provider>
        </ArtifactUrlContext.Provider>,
      );
    });
    await act(async () => {
      button(/^Open Migration plan full screen$/).click();
    });
    const shares = [
      ...document.body.querySelectorAll<HTMLButtonElement>(
        '[role="dialog"] button',
      ),
    ].filter((control) =>
      /as a link$/.test(control.getAttribute('aria-label') ?? ''),
    );
    expect(shares).toHaveLength(1);
  });
});

describe('ArtifactCard — on a touch screen', () => {
  beforeEach(() => {
    framed = true;
  });
  afterEach(() => {
    framed = false;
  });

  function stubTouch(touch: boolean): void {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: touch && query === TOUCH_DEVICE_QUERY,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    );
  }
  async function reportHeight(height: number): Promise<void> {
    const target = inlineFrame();
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { source: 'geniro-artifact', type: 'height', height },
          source: target!.contentWindow,
        }),
      );
    });
  }
  const openFullScreen = (): HTMLButtonElement | undefined =>
    [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Open full screen',
    );

  it('clips a long page under a fade with an Open full screen button that opens it', async () => {
    stubTouch(true);
    await render();
    await reportHeight(2400);

    expect(inlineFrame()?.style.height).toBe('520px');
    expect(inlineFrame()?.getAttribute('scrolling')).toBe('no');
    expect(
      container
        .querySelector('[data-slot="artifact-frame-clip"]')
        ?.getAttribute('data-cut-off'),
    ).toBe('true');
    expect(document.querySelectorAll('iframe')).toHaveLength(1);

    await act(async () => {
      openFullScreen()!.click();
    });

    expect(document.querySelectorAll('iframe')).toHaveLength(2);
  });

  it.each([
    [300, '302px', 'false'],
    [518, '520px', 'false'],
    [2400, '520px', 'true'],
  ])(
    'makes room for its border around a %i px page',
    async (reported, height, cutOff) => {
      stubTouch(true);
      await render();
      await reportHeight(reported);

      expect(inlineFrame()?.style.height).toBe(height);
      expect(
        container
          .querySelector('[data-slot="artifact-frame-clip"]')
          ?.getAttribute('data-cut-off'),
      ).toBe(cutOff);
    },
  );
});

describe('ArtifactCard — preview', () => {
  it('draws the page as a thumbnail, with no live frame in the transcript', async () => {
    await render();
    expect(
      container.querySelector('[data-slot="artifact-preview"]'),
    ).not.toBeNull();
    expect(inlineFrame()).toBeNull();
  });

  it('on a paired phone offers save in the menu, which the browser downloads, beside the rest', async () => {
    remote.value = true;
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(max-width: 639px)',
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    );
    await act(async () => {
      root.render(
        <ArtifactUrlContext.Provider value={() => 'http://127.0.0.1:1/a'}>
          <ArtifactCard artifact={ARTIFACT} />
        </ArtifactUrlContext.Provider>,
      );
    });
    await act(async () => {
      button(/^More for Migration plan$/).click();
    });

    const items = [...document.body.querySelectorAll('[role="option"]')].map(
      (item) => item.textContent,
    );
    expect(items).toEqual([
      'Open full screen',
      'Save as an HTML file',
      'Hide preview',
    ]);
  });
});

describe('ArtifactCard — the phone menu’s Save while a save is on its way', () => {
  const saveRow = (): HTMLButtonElement | undefined =>
    [
      ...document.body.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ].find((item) => item.textContent?.includes('Save as an HTML file'));

  async function openMenu(): Promise<void> {
    await act(async () => {
      button(/^More for Migration plan$/).click();
    });
  }

  it('holds the row, showing why in its icon and not in words that would widen the menu, so a second press cannot start a second save, and offers it again once the file is written', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(max-width: 639px)',
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    );
    const { fetched } = stubSaving();
    const panel = unsettled<{ saved: boolean; path: string | null }>();
    const saveArtifact = vi.fn(() => panel.promise);
    vi.stubGlobal('geniro', { saveArtifact });
    await render();

    await openMenu();
    expect(saveRow()!.querySelector('[data-slot="spinner"]')).toBeNull();
    await act(async () => {
      saveRow()!.click();
    });
    expect(saveArtifact).toHaveBeenCalledTimes(1);

    await openMenu();
    expect(saveRow()!.disabled).toBe(true);
    expect(saveRow()!.title).toBe('Saving…');
    expect(saveRow()!.textContent).toBe('Save as an HTML file');
    expect(
      saveRow()!.querySelector('[data-slot="spinner"]')?.className,
    ).toContain('size-[14px]');
    expect(saveRow()!.querySelector('[data-slot="menu-item-hint"]')).toBeNull();
    await act(async () => {
      saveRow()!.click();
    });
    expect(fetched).toHaveLength(1);
    expect(saveArtifact).toHaveBeenCalledTimes(1);

    await act(async () => {
      panel.settle({ saved: true, path: '/tmp/Migration-plan.html' });
    });
    expect(saveRow()!.disabled).toBe(false);
    expect(saveRow()!.title).toBe('');
    expect(saveRow()!.querySelector('[data-slot="spinner"]')).toBeNull();
    await act(async () => {
      saveRow()!.click();
    });
    expect(saveArtifact).toHaveBeenCalledTimes(2);
  });
});

describe('ArtifactCard — one share panel for the card and its full-screen dialog', () => {
  it('holds the card’s Share while a create started from the dialog is on its way, and uploads once', async () => {
    const upload = unsettled<{ share: unknown; url: string }>();
    const shareArtifact = vi.fn(() => upload.promise);
    const api = {
      listShares: vi.fn(() =>
        Promise.resolve({
          shares: [],
          configReceivedAt: '2026-10-15T00:00:00Z',
        }),
      ),
      shareArtifact,
      readShareLink: vi.fn(),
      revokeShare: vi.fn(),
    } as unknown as Parameters<typeof useArtifactSharing>[0];
    function Sharing(): React.JSX.Element {
      const sharing = useArtifactSharing(api, 'run-1', 1, null);
      return (
        <ArtifactUrlContext.Provider value={() => 'http://127.0.0.1:1/a'}>
          <ArtifactShareContext.Provider value={sharing}>
            <ArtifactCard artifact={ARTIFACT} />
          </ArtifactShareContext.Provider>
        </ArtifactUrlContext.Provider>
      );
    }
    const createLink = (): HTMLButtonElement | undefined =>
      [...document.body.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Create link',
      );
    await act(async () => root.render(<Sharing />));
    await act(async () => {
      button(/^Open Migration plan full screen$/).click();
    });
    const dialogShare = document.body.querySelector<HTMLButtonElement>(
      '[role="dialog"] button[aria-haspopup="dialog"]',
    )!;
    await act(async () => dialogShare.click());
    await act(async () => createLink()!.click());
    expect(shareArtifact).toHaveBeenCalledTimes(1);
    await act(async () => dialogShare.click());
    await afterPopstate(
      () =>
        document.body
          .querySelector<HTMLButtonElement>(
            '[role="dialog"] button[aria-label="Back"]',
          )!
          .click(),
      'Back',
    );
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!
        .click();
    });

    expect(createLink()?.getAttribute('aria-busy')).toBe('true');
    await act(async () => createLink()!.click());
    expect(shareArtifact).toHaveBeenCalledTimes(1);
  });
});
