import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { mintToken } from '../../../auth/mint-token';
import { safeEqual } from '../../../auth/safe-equal';
import {
  ARTIFACT_PREVIEW_THEMES,
  type PreviewShot,
} from '../../browser/browser.types';
import { BrowserBridgeService } from '../../browser/services/browser-bridge.service';
import { registerSecret } from '../../diagnostics/utils/redact';
import type { HostArtifact, HostToolFailure } from '../chat.types';
import {
  type ArtifactPreviewPage,
  ArtifactStoreService,
} from './artifact-store.service';

/** How long a preview page stays servable if its window never asks for it. */
export const ARTIFACT_PREVIEW_TTL_MS = 60_000;

/** The reads one key serves: one for each window a theme may be drawn in. TWIN: `ARTIFACT_PREVIEW_ATTEMPTS` in `apps/ui/src/main/artifact-preview.ts`. */
const ARTIFACT_PREVIEW_READS = 2;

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
  reads: number;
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
 * written: the page lives in memory under one key per theme, each good for one
 * read per window that theme may be drawn in, and only while the window draws.
 */
@Injectable()
export class ArtifactPreviewService {
  private readonly held = new Map<string, HeldPreview>();

  constructor(
    private readonly store: ArtifactStoreService,
    private readonly bridge: BrowserBridgeService,
  ) {}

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
    const held = ARTIFACT_PREVIEW_THEMES.map((theme) => ({
      theme,
      ...this.hold(html),
    }));
    try {
      const outcome = await this.bridge.request(
        {
          runId,
          memberName,
          op: {
            kind: 'artifactPreview',
            pages: Object.fromEntries(
              held.map(({ theme, path }) => [theme, path]),
            ) as Record<PreviewTheme, string>,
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
      return { status: 'previewed', page, shots };
    } finally {
      for (const { previewId } of held) {
        this.release(previewId);
      }
    }
  }

  /** The held page, for as many reads as windows it may be drawn in; a wrong key spends none. */
  page(previewId: string, key: string): string | null {
    const held = this.held.get(previewId);
    if (held === undefined || !safeEqual(held.key, key)) {
      return null;
    }
    held.reads -= 1;
    if (held.reads === 0) {
      this.release(previewId);
    }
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
    this.held.set(previewId, {
      html,
      key,
      reads: ARTIFACT_PREVIEW_READS,
      expiry,
    });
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
