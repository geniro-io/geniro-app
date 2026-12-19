import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { mintToken } from '../../../auth/mint-token';
import { safeEqual } from '../../../auth/safe-equal';
import type { PreviewShot } from '../../browser/browser.types';
import { BrowserBridgeService } from '../../browser/services/browser-bridge.service';
import { registerSecret } from '../../diagnostics/utils/redact';
import type { HostArtifact, HostToolFailure } from '../chat.types';
import {
  type ArtifactPreviewPage,
  ArtifactStoreService,
} from './artifact-store.service';

/** How long a preview page stays servable if the window never asks for it. */
export const ARTIFACT_PREVIEW_TTL_MS = 60_000;

/** The path the preview page is served at, under its one-time key. TWIN: `artifactPreviewPathSchema` in `apps/ui/src/main/browser/browser-agent-wire.ts`. */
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

/**
 * `show_artifact` with `preview`: the page a publish would serve, drawn by the
 * Mac's window in the frame a reader sees, in each theme, and handed back as
 * pictures with the texts that read badly. Nothing is stored and no row is
 * written: the page lives in memory under a one-time key only while the window
 * draws it.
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
    const previewId = randomUUID();
    const key = mintToken();
    registerSecret(key, 'artifact preview key');
    const expiry = setTimeout(
      () => this.held.delete(previewId),
      ARTIFACT_PREVIEW_TTL_MS,
    );
    expiry.unref();
    this.held.set(previewId, { html, key, expiry });
    try {
      const outcome = await this.bridge.request(
        {
          runId,
          memberName,
          op: {
            kind: 'artifactPreview',
            path: artifactPreviewPath(previewId, key),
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
      if (outcome.shots === undefined || outcome.shots.length === 0) {
        return {
          status: 'unavailable',
          reason: "Geniro's window answered without a picture of the page",
          failure: 'internal',
        };
      }
      return { status: 'previewed', page, shots: outcome.shots };
    } finally {
      clearTimeout(expiry);
      this.held.delete(previewId);
    }
  }

  /** The held page, or null for an unknown id or a wrong key — one null for both. */
  page(previewId: string, key: string): string | null {
    const held = this.held.get(previewId);
    return held === undefined || !safeEqual(held.key, key) ? null : held.html;
  }
}
