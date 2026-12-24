import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  BrowserOutcome,
  BrowserRequest,
  PreviewShot,
} from '../../browser/browser.types';
import type { BrowserBridgeService } from '../../browser/services/browser-bridge.service';
import { MAX_ARTIFACT_HTML_BYTES } from '../chat.types';
import {
  ARTIFACT_PREVIEW_TTL_MS,
  ArtifactPreviewService,
} from './artifact-preview.service';
import { ArtifactStoreService } from './artifact-store.service';

const RUN = '11111111-2222-4333-8444-555555555555';
const PAGE =
  '<!doctype html><html lang="en"><body><g-section><h2>Totals</h2><p>Ready</p></g-section></body></html>';
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('preview'),
]);

function shot(theme: 'light' | 'dark'): PreviewShot {
  return {
    theme,
    png: theme === 'light' ? 'bGlnaHQ=' : 'ZGFyaw==',
    height: 320,
    clipped: false,
    findings:
      theme === 'dark'
        ? [
            {
              text: 'Quarterly totals',
              color: '#ededed',
              ground: '#ffffff',
              ratio: 1.17,
              where: '<p> in <g-custom>',
            },
          ]
        : [],
    more: 0,
    unscored: { count: 0, examples: [] },
  };
}

interface Held {
  id: string;
  key: string;
}

interface HeldPages {
  light: Held;
  dark: Held;
  /** Every window's address, both themes. */
  windows: Held[];
}

function heldOf(path: string): Held {
  const match = /^\/v1\/artifacts\/preview\/([^?]+)\?key=([0-9a-f]{64})$/.exec(
    path,
  );
  if (match === null) {
    throw new Error(`not a preview path: ${path}`);
  }
  return { id: match[1] ?? '', key: match[2] ?? '' };
}

describe('ArtifactPreviewService', () => {
  let root: string;
  let store: ArtifactStoreService;
  let pages: HeldPages[];
  let answer: (pages: HeldPages) => BrowserOutcome;
  let requests: number;
  let previews: ArtifactPreviewService;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'geniro-artifact-preview-'));
    store = new ArtifactStoreService({ root: join(root, 'store') });
    pages = [];
    requests = 0;
    answer = () => ({
      status: 'done',
      text: '',
      shots: [shot('dark'), shot('light')],
    });
    const bridge = {
      request: (request: Omit<BrowserRequest, 'id'>) => {
        requests += 1;
        if (request.op.kind !== 'artifactPreview') {
          throw new Error(`unexpected op ${request.op.kind}`);
        }
        const windows = {
          light: request.op.pages.light.map(heldOf),
          dark: request.op.pages.dark.map(heldOf),
        };
        const [light] = windows.light;
        const [dark] = windows.dark;
        if (light === undefined || dark === undefined) {
          throw new Error('a theme was given no address');
        }
        const held = {
          light,
          dark,
          windows: [...windows.light, ...windows.dark],
        };
        pages.push(held);
        return Promise.resolve(answer(held));
      },
    } as unknown as BrowserBridgeService;
    previews = new ArtifactPreviewService(store, bridge);
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it('draws the page a publish would serve, one picture per theme, and writes nothing for it', async () => {
    let served: (string | null)[] = [];
    answer = (held) => {
      served = [
        previews.page(held.light.id, held.light.key),
        previews.page(held.dark.id, held.dark.key),
      ];
      return { status: 'done', text: '', shots: [shot('dark'), shot('light')] };
    };

    const outcome = await previews.preview(RUN, 'lead', {
      id: 'totals',
      title: 'Totals',
      html: PAGE,
    });

    expect(outcome).toEqual({
      status: 'previewed',
      page: expect.objectContaining({ artifactId: 'totals', title: 'Totals' }),
      shots: [shot('light'), shot('dark')],
    });
    for (const page of served) {
      expect(page).toContain('<h2>Totals</h2>');
      expect(page).toContain('data-geniro="house"');
    }
    expect(readdirSync(root)).toEqual([]);
  });

  it('gives each window a theme may be drawn in a key of its own, good for one read', async () => {
    let first: (string | null)[] = [];
    let again: (string | null)[] = [];
    let crossed: string | null = null;
    answer = (held) => {
      crossed = previews.page(held.dark.id, held.light.key);
      first = held.windows.map(({ id, key }) => previews.page(id, key));
      again = held.windows.map(({ id, key }) => previews.page(id, key));
      return { status: 'done', text: '', shots: [shot('light'), shot('dark')] };
    };

    await previews.preview(RUN, 'lead', { title: 'Totals', html: PAGE });

    expect(crossed).toBeNull();
    expect(first).toHaveLength(4);
    for (const page of first) {
      expect(page).toContain('<h2>Totals</h2>');
    }
    expect(again).toEqual([null, null, null, null]);
    expect(new Set(pages[0]?.windows.map(({ key }) => key)).size).toBe(4);
  });

  it('refuses a wrong key without spending the right one', async () => {
    let reads: (string | null)[] = [];
    answer = (held) => {
      reads = [
        previews.page(held.light.id, '0'.repeat(64)),
        previews.page(held.light.id, held.light.key),
      ];
      return { status: 'done', text: '', shots: [shot('light'), shot('dark')] };
    };

    await previews.preview(RUN, 'lead', { title: 'Totals', html: PAGE });

    expect(reads[0]).toBeNull();
    expect(reads[1]).toContain('<h2>Totals</h2>');
  });

  it('serves nothing once the window has answered', async () => {
    await previews.preview(RUN, 'lead', { title: 'Totals', html: PAGE });

    const held = pages[0];
    expect(held).toBeDefined();
    expect(
      previews.page(held?.light.id ?? '', held?.light.key ?? ''),
    ).toBeNull();
    expect(previews.page(held?.dark.id ?? '', held?.dark.key ?? '')).toBeNull();
  });

  it.each([
    { why: 'one picture', shots: [shot('dark')] },
    { why: 'two pictures of one theme', shots: [shot('dark'), shot('dark')] },
    {
      why: 'a third picture',
      shots: [shot('light'), shot('dark'), shot('dark')],
    },
  ])(
    'calls an answer with $why incomplete, not a preview',
    async ({ shots }) => {
      answer = () => ({ status: 'done', text: '', shots });

      const outcome = await previews.preview(RUN, 'lead', {
        title: 'Totals',
        html: PAGE,
      });

      expect(outcome).toEqual({
        status: 'unavailable',
        reason:
          "Geniro's window did not answer with one picture of the page in each theme",
        failure: 'internal',
      });
    },
  );

  it('inlines a local picture without copying it into the artifacts folder', async () => {
    const picture = join(root, 'shot.png');
    writeFileSync(picture, PNG);
    let served: string | null = null;
    answer = (held) => {
      served = previews.page(held.light.id, held.light.key);
      return { status: 'done', text: '', shots: [shot('light'), shot('dark')] };
    };

    await previews.preview(RUN, 'lead', {
      title: 'Shots',
      html: `<g-figure><img src="${picture}" alt="after"></g-figure>`,
    });

    expect(served).toContain(`data:image/png;base64,${PNG.toString('base64')}`);
    expect(readdirSync(root)).toEqual(['shot.png']);
  });

  it('previews edits against the latest version without publishing a new one', async () => {
    const published = await store.publish(RUN, {
      id: 'totals',
      title: 'Totals',
      html: PAGE,
    });
    expect(published.ok).toBe(true);
    let served: string | null = null;
    answer = (held) => {
      served = previews.page(held.dark.id, held.dark.key);
      return { status: 'done', text: '', shots: [shot('light'), shot('dark')] };
    };

    const outcome = await previews.preview(RUN, 'lead', {
      id: 'totals',
      title: 'Totals',
      patch: {
        baseVersion: 1,
        edits: [
          { oldString: 'Ready', newString: 'Shipped', replaceAll: false },
        ],
      },
    });

    expect(outcome.status).toBe('previewed');
    expect(served).toContain('<p>Shipped</p>');
    expect(store.latest(RUN, 'totals')?.version).toBe(1);
    expect(readdirSync(join(root, 'store', RUN, 'totals')).sort()).toEqual([
      'meta.json',
      'v1.html',
    ]);
  });

  it('refuses what a publish would refuse, without asking the window', async () => {
    const outcome = await previews.preview(RUN, 'lead', {
      title: 'Huge',
      html: 'x'.repeat(MAX_ARTIFACT_HTML_BYTES + 1),
    });

    expect(outcome).toMatchObject({ status: 'rejected' });
    expect(requests).toBe(0);
  });

  it('says why when no window could draw it', async () => {
    answer = () => ({
      status: 'failed',
      reason: 'No Geniro window on the Mac is connected to the daemon',
    });

    const outcome = await previews.preview(RUN, 'lead', {
      title: 'Totals',
      html: PAGE,
    });

    expect(outcome).toEqual({
      status: 'unavailable',
      reason: 'No Geniro window on the Mac is connected to the daemon',
    });
  });

  it('lets a page the window never asked for go after its time', async () => {
    vi.useFakeTimers();
    let held: Held | null = null;
    let release: (outcome: BrowserOutcome) => void = () => undefined;
    const bridge = {
      request: (request: Omit<BrowserRequest, 'id'>) => {
        if (request.op.kind === 'artifactPreview') {
          held = heldOf(request.op.pages.light[0] ?? '');
        }
        return new Promise<BrowserOutcome>((resolve) => {
          release = resolve;
        });
      },
    } as unknown as BrowserBridgeService;
    const slow = new ArtifactPreviewService(store, bridge);

    const pending = slow.preview(RUN, 'lead', { title: 'Totals', html: PAGE });
    await vi.waitFor(() => expect(held).not.toBeNull());
    const { id, key } = held ?? { id: '', key: '' };
    await vi.advanceTimersByTimeAsync(ARTIFACT_PREVIEW_TTL_MS);
    expect(slow.page(id, key)).toBeNull();
    release({ status: 'failed', reason: 'gone' });
    await pending;
  });
});
