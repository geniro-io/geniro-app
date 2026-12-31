import { randomUUID } from 'node:crypto';

import { Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { BaseException } from '@packages/common';

import { mintToken } from '../../../auth/mint-token';
import { safeEqual } from '../../../auth/safe-equal';
import {
  ARTIFACT_PREVIEW_ATTEMPTS,
  ARTIFACT_PREVIEW_THEMES,
  type PreviewShot,
} from '../../browser/browser.types';
import { BrowserBridgeService } from '../../browser/services/browser-bridge.service';
import { registerSecret } from '../../diagnostics/utils/redact';
import {
  HomeAsks,
  type PreviewDrawing,
} from '../../machines/services/home-asks.service';
import {
  type HostArtifact,
  type HostToolFailure,
  MAX_ARTIFACT_HTML_BYTES,
} from '../chat.types';
import { MAX_ARTIFACT_PAGE_IMAGE_BYTES } from '../utils/artifact-image-policy';
import {
  type ArtifactPreviewPage,
  ArtifactStoreService,
} from './artifact-store.service';

/** How long a preview page stays servable if its window never asks for it. */
export const ARTIFACT_PREVIEW_TTL_MS = 60_000;

/**
 * The largest page a Mac draws for a chat on a server: what a publish allows,
 * its pictures inside as the page carries them, and the page's own runtime.
 */
export const MAX_PREVIEW_PAGE_BYTES =
  2 * MAX_ARTIFACT_HTML_BYTES +
  Math.ceil(MAX_ARTIFACT_PAGE_IMAGE_BYTES / 3) * 4;

/** The path a preview page is served at, under its one-time key. TWIN: `ARTIFACT_PREVIEW_PATH` in `apps/ui/src/main/browser/browser-agent-wire.ts`. */
export function artifactPreviewPath(previewId: string, key: string): string {
  return `/v1/artifacts/preview/${previewId}?key=${key}`;
}

export type ArtifactPreviewOutcome =
  | {
      status: 'previewed';
      page: Omit<ArtifactPreviewPage, 'html'>;
      shots: PreviewShot[];
    }
  | { status: 'rejected'; reason: string; failure?: HostToolFailure }
  | { status: 'unavailable'; reason: string; failure?: HostToolFailure };

interface HeldPreview {
  html: string;
  key: string;
  expiry: ReturnType<typeof setTimeout>;
}

type PreviewTheme = (typeof ARTIFACT_PREVIEW_THEMES)[number];

/** One picture per theme, light first, or null when the window's answer lacks one or repeats one. */
function shotPerTheme(shots: PreviewShot[]): PreviewShot[] | null {
  const ordered = ARTIFACT_PREVIEW_THEMES.map((theme) =>
    shots.filter((shot) => shot.theme === theme),
  );
  return shots.length === ARTIFACT_PREVIEW_THEMES.length &&
    ordered.every((found) => found.length === 1)
    ? ordered.flat()
    : null;
}

/**
 * `show_artifact` with `preview`: the page a publish would serve, drawn by the
 * Mac's window in the frame a reader sees, in each theme, and handed back as
 * pictures with the texts that read badly. Nothing is stored and no row is
 * written: the page lives in memory under one key per window a theme may be drawn
 * in, each good for a single read and only while the preview is being drawn.
 * A server has no window: a chat of a Mac has that Mac draw the finished page.
 */
@Injectable()
export class ArtifactPreviewService implements OnModuleInit {
  private readonly held = new Map<string, HeldPreview>();

  constructor(
    private readonly store: ArtifactStoreService,
    private readonly bridge: BrowserBridgeService,
    @Optional() private readonly home?: HomeAsks,
  ) {}

  onModuleInit(): void {
    this.home?.answers('previewPage', (runId, { html }) =>
      this.drawSent(runId, html),
    );
  }

  /** A page a server sent: taken as text alone, and only as large as a publish allows. */
  private drawSent(runId: string, html: string): Promise<PreviewDrawing> {
    return Buffer.byteLength(html, 'utf8') > MAX_PREVIEW_PAGE_BYTES
      ? Promise.resolve({
          status: 'unavailable',
          reason: 'the page is too large to draw for a preview',
        })
      : this.draw(runId, 'preview', html);
  }

  async preview(
    runId: string,
    memberName: string,
    artifact: HostArtifact,
    signal?: AbortSignal,
  ): Promise<ArtifactPreviewOutcome> {
    const prepared = await this.store.preview(runId, artifact);
    if (!prepared.ok) {
      return {
        status: 'rejected',
        reason: prepared.reason,
        ...(prepared.failure === undefined
          ? {}
          : { failure: prepared.failure }),
      };
    }
    const { html, ...page } = prepared.preview;
    const drawing =
      this.home?.isAway(runId) === true
        ? await this.askMac(this.home, runId, html, signal)
        : await this.draw(runId, memberName, html, signal);
    return drawing.status === 'drawn'
      ? { status: 'previewed', page, shots: drawing.shots }
      : drawing;
  }

  private async askMac(
    home: HomeAsks,
    runId: string,
    html: string,
    signal?: AbortSignal,
  ): Promise<PreviewDrawing> {
    const given = home
      .ask(runId, { kind: 'previewPage', html })
      .catch((error: unknown): PreviewDrawing => {
        if (!(error instanceof BaseException)) {
          throw error;
        }
        return { status: 'unavailable', reason: error.message };
      });
    if (signal === undefined) {
      return given;
    }
    return Promise.race([
      given,
      new Promise<PreviewDrawing>((resolve) => {
        const stopped = (): void =>
          resolve({ status: 'unavailable', reason: 'the preview was stopped' });
        if (signal.aborted) {
          stopped();
        }
        signal.addEventListener('abort', stopped, { once: true });
      }),
    ]);
  }

  /** The page drawn by this computer's window, one picture per theme. */
  private async draw(
    runId: string,
    memberName: string,
    html: string,
    signal?: AbortSignal,
  ): Promise<PreviewDrawing> {
    const held = ARTIFACT_PREVIEW_THEMES.map((theme) => ({
      theme,
      windows: Array.from({ length: ARTIFACT_PREVIEW_ATTEMPTS }, () =>
        this.hold(html),
      ),
    }));
    try {
      const outcome = await this.bridge.request(
        {
          runId,
          memberName,
          op: {
            kind: 'artifactPreview',
            pages: Object.fromEntries(
              held.map(({ theme, windows }) => [
                theme,
                windows.map((one) => one.path),
              ]),
            ) as Record<PreviewTheme, string[]>,
          },
          allowedHosts: [],
        },
        signal,
      );
      if (outcome.status === 'failed') {
        return {
          status: 'unavailable',
          reason: outcome.reason,
          ...(outcome.failure === undefined
            ? {}
            : { failure: outcome.failure }),
        };
      }
      const shots = shotPerTheme(outcome.shots ?? []);
      if (shots === null) {
        return {
          status: 'unavailable',
          reason:
            "Geniro's window did not answer with one picture of the page in each theme",
          failure: 'internal',
        };
      }
      return { status: 'drawn', shots };
    } finally {
      for (const { windows } of held) {
        for (const { previewId } of windows) {
          this.release(previewId);
        }
      }
    }
  }

  /** The held page, once: the first read with the right key takes it; any other read, before or after, is the one null. */
  page(previewId: string, key: string): string | null {
    const held = this.held.get(previewId);
    if (held === undefined || !safeEqual(held.key, key)) {
      return null;
    }
    this.release(previewId);
    return held.html;
  }

  private hold(html: string): { previewId: string; path: string } {
    const previewId = randomUUID();
    const key = mintToken();
    registerSecret(key, 'artifact preview key');
    const expiry = setTimeout(
      () => this.held.delete(previewId),
      ARTIFACT_PREVIEW_TTL_MS,
    );
    expiry.unref();
    this.held.set(previewId, { html, key, expiry });
    return { previewId, path: artifactPreviewPath(previewId, key) };
  }

  private release(previewId: string): void {
    const held = this.held.get(previewId);
    if (held !== undefined) {
      clearTimeout(held.expiry);
      this.held.delete(previewId);
    }
  }
}
