import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  BrowserOutcome,
  BrowserRequest,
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
const SHOT = {
  theme: 'dark' as const,
  png: 'cG5n',
  height: 320,
  clipped: false,
  findings: [
    {
      text: 'Quarterly totals',
      color: '#ededed',
      ground: '#ffffff',
      ratio: 1.17,
      where: '<p> in <g-custom>',
    },
  ],
  more: 0,
};

describe('ArtifactPreviewService', () => {
  let root: string;
  let store: ArtifactStoreService;
  let served: (string | null)[];
  let requests: Omit<BrowserRequest, 'id'>[];
  let answer: (request: Omit<BrowserRequest, 'id'>) => BrowserOutcome;
  let previews: ArtifactPreviewService;

  const pathKey = (path: string): { id: string; key: string } => {
    const match =
      /^\/v1\/artifacts\/preview\/([^?]+)\?key=([0-9a-f]{64})$/.exec(path);
    if (match === null) {
      throw new Error(`not a preview path: ${path}`);
    }
    return { id: match[1] ?? '', key: match[2] ?? '' };
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'geniro-artifact-preview-'));
    store = new ArtifactStoreService({ root: join(root, 'store') });
    served = [];
    requests = [];
    answer = () => ({ status: 'done', text: '', shots: [SHOT] });
    const bridge = {
      request: (request: Omit<BrowserRequest, 'id'>) => {
        requests.push(request);
        if (request.op.kind === 'artifactPreview') {
          const { id, key } = pathKey(request.op.path);
          served.push(previews.page(id, key));
        }
        return Promise.resolve(answer(request));
      },
    } as unknown as BrowserBridgeService;
    previews = new ArtifactPreviewService(store, bridge);
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it('draws the page a publish would serve and writes nothing for it', async () => {
    const outcome = await previews.preview(RUN, 'lead', {
      id: 'totals',
      title: 'Totals',
      html: PAGE,
    });

    expect(outcome).toEqual({
      status: 'previewed',
      page: expect.objectContaining({ artifactId: 'totals', title: 'Totals' }),
      shots: [SHOT],
    });
    expect(served).toHaveLength(1);
    expect(served[0]).toContain('<h2>Totals</h2>');
    expect(served[0]).toContain('data-geniro="house"');
    expect(readdirSync(root)).toEqual([]);
  });

  it('serves the page only under its key, and only while the window draws it', async () => {
    let held: { id: string; key: string } | null = null;
    answer = (request) => {
      if (request.op.kind === 'artifactPreview') {
        held = pathKey(request.op.path);
      }
      return { status: 'done', text: '', shots: [SHOT] };
    };

    await previews.preview(RUN, 'lead', { title: 'Totals', html: PAGE });

    const { id, key } = held ?? { id: '', key: '' };
    expect(id).not.toBe('');
    expect(previews.page(id, key)).toBeNull();
    expect(previews.page(id, 'f'.repeat(64))).toBeNull();
  });

  it('refuses a wrong key while the page is held', async () => {
    let wrongKey: string | null = 'unset';
    answer = (request) => {
      if (request.op.kind === 'artifactPreview') {
        wrongKey = previews.page(pathKey(request.op.path).id, '0'.repeat(64));
      }
      return { status: 'done', text: '', shots: [SHOT] };
    };

    await previews.preview(RUN, 'lead', { title: 'Totals', html: PAGE });

    expect(wrongKey).toBeNull();
  });

  it('inlines a local picture without copying it into the artifacts folder', async () => {
    const picture = join(root, 'shot.png');
    writeFileSync(picture, PNG);

    await previews.preview(RUN, 'lead', {
      title: 'Shots',
      html: `<g-figure><img src="${picture}" alt="after"></g-figure>`,
    });

    expect(served[0]).toContain(
      `data:image/png;base64,${PNG.toString('base64')}`,
    );
    expect(readdirSync(root)).toEqual(['shot.png']);
  });

  it('previews edits against the latest version without publishing a new one', async () => {
    const published = await store.publish(RUN, {
      id: 'totals',
      title: 'Totals',
      html: PAGE,
    });
    expect(published.ok).toBe(true);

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
    expect(served[0]).toContain('<p>Shipped</p>');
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
    expect(requests).toEqual([]);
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
    let held: { id: string; key: string } | null = null;
    let release: (outcome: BrowserOutcome) => void = () => undefined;
    const bridge = {
      request: (request: Omit<BrowserRequest, 'id'>) => {
        if (request.op.kind === 'artifactPreview') {
          held = pathKey(request.op.path);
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
    expect(slow.page(id, key)).toContain('<h2>Totals</h2>');
    await vi.advanceTimersByTimeAsync(ARTIFACT_PREVIEW_TTL_MS);
    expect(slow.page(id, key)).toBeNull();
    release({ status: 'failed', reason: 'gone' });
    await pending;
  });
});
