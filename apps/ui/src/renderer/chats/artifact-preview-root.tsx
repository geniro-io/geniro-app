import { type ComponentType, useEffect, useState } from 'react';

import {
  ARTIFACT_PREVIEW_MAX_HEIGHT,
  type ArtifactPreviewRoute,
} from '../../shared/artifact-preview-route';
import { ARTIFACT_FRAME_BORDER_PX, ArtifactFrame } from './artifact-frame';
import {
  ArtifactUrlContext,
  type PublishedArtifact,
} from './published-artifact';

/** How long the page's height must hold still before the window reads it as drawn. */
export const PREVIEW_SETTLE_MS = 700;

const PREVIEW_ARTIFACT: PublishedArtifact = {
  artifactId: 'preview',
  version: 1,
  title: 'Preview',
  summary: null,
  key: '',
};

/** The app's ground behind the frame as `r,g,b`, read through a canvas so any colour syntax reads. */
function groundOf(element: HTMLElement): string | null {
  const paint = document
    .createElement('canvas')
    .getContext('2d', { willReadFrequently: true });
  if (paint === null) {
    return null;
  }
  paint.fillStyle = getComputedStyle(element).backgroundColor;
  paint.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = paint.getImageData(0, 0, 1, 1).data;
  return `${r},${g},${b}`;
}

function markGround(): void {
  const host = document.querySelector<HTMLElement>(
    '[data-slot="artifact-preview"]',
  );
  const ground = host === null ? null : groundOf(host);
  if (ground !== null) {
    document.documentElement.dataset.previewGround = ground;
  }
}

/**
 * The window `show_artifact` previews a page in: the transcript's own
 * {@link ArtifactFrame} on the transcript's ground, in one theme, as tall as the
 * page, though it grows no further once it covers the stretch a preview pictures.
 * Once the page's height has held still it marks the document with that height
 * and the ground, which Electron main waits on before it reads the frame.
 * Until then it marks the latest reported height and how often it changed, which
 * main reads off a page that never held still.
 */
export function ArtifactPreviewRoot({
  src,
}: ArtifactPreviewRoute): React.JSX.Element {
  const [height, setHeight] = useState<number | null>(null);
  const [frameHeight, setFrameHeight] = useState<number | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      const data: unknown = event.data;
      if (typeof data !== 'object' || data === null) {
        return;
      }
      const message = data as {
        source?: unknown;
        type?: unknown;
        height?: unknown;
      };
      if (
        message.source === 'geniro-artifact' &&
        message.type === 'height' &&
        typeof message.height === 'number' &&
        message.height > 0
      ) {
        const root = document.documentElement;
        const framed = Math.ceil(message.height) + ARTIFACT_FRAME_BORDER_PX;
        const reported = String(framed);
        const before = root.dataset.previewReported;
        if (before !== undefined && before !== reported) {
          root.dataset.previewChanges = String(
            Number(root.dataset.previewChanges ?? 0) + 1,
          );
        }
        root.dataset.previewReported = reported;
        setHeight(framed);
        setFrameHeight((current) =>
          current !== null &&
          current >= ARTIFACT_PREVIEW_MAX_HEIGHT &&
          framed > current
            ? current
            : framed,
        );
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(markGround, []);

  useEffect(() => {
    if (height === null) {
      return undefined;
    }
    const settled = setTimeout(() => {
      markGround();
      document.documentElement.dataset.previewHeight = String(height);
    }, PREVIEW_SETTLE_MS);
    return () => clearTimeout(settled);
  }, [height]);

  return (
    <ArtifactUrlContext.Provider value={() => src}>
      <div
        data-slot="artifact-preview"
        className="bg-background"
        style={{ height: frameHeight ?? 240 }}>
        <ArtifactFrame artifact={PREVIEW_ARTIFACT} fill className="h-full" />
      </div>
    </ArtifactUrlContext.Provider>
  );
}

export function artifactPreviewApp(route: ArtifactPreviewRoute): ComponentType {
  return function ArtifactPreviewApp() {
    return <ArtifactPreviewRoot {...route} />;
  };
}
