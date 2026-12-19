import { setTimeout as pause } from 'node:timers/promises';

import type { BrowserWindow, WebContents, WebFrameMain } from 'electron';

import { artifactPreviewHash } from '../shared/artifact-preview-route';
import type { ThemeId } from '../shared/themes';
import { type ContrastScan, contrastScanScript } from './artifact-contrast';
import {
  ARTIFACT_PREVIEW_THEMES,
  type ContrastFinding,
  type PreviewShot,
  UNREADABLE_CONTRAST,
} from './browser/browser-agent-wire';

/** The width a preview draws the page at, CSS pixels: the transcript column's. */
export const ARTIFACT_PREVIEW_WIDTH = 760;
/** The tallest stretch of a page a preview pictures. */
export const ARTIFACT_PREVIEW_MAX_HEIGHT = 2400;
/** The width each picture is scaled to before it goes back to the agent. */
export const ARTIFACT_PREVIEW_PICTURE_WIDTH = 600;
/** How long one preview may take, inside the daemon's 20 s wait for the window. */
export const ARTIFACT_PREVIEW_DEADLINE_MS = 15_000;
/** The most unreadable texts one theme reports; the rest are counted. */
export const ARTIFACT_PREVIEW_FINDINGS = 40;

const POLL_MS = 100;

export class ArtifactPreviewTimeoutError extends Error {}

export interface ArtifactPreviewDeps {
  /** The daemon's loopback origin, or null while it is not serving. */
  daemonOrigin: () => string | null;
  /** A window that is never shown, loaded with the renderer at `hash`. */
  openWindow: (hash: string, theme: ThemeId) => BrowserWindow;
}

/**
 * Draw the page the daemon holds at `path` in the transcript's own frame, once
 * per theme, each in a window that is never shown, and answer each theme's
 * picture with the texts that read below {@link UNREADABLE_CONTRAST}.
 */
export async function renderArtifactPreview(
  deps: ArtifactPreviewDeps,
  path: string,
): Promise<PreviewShot[]> {
  const origin = deps.daemonOrigin();
  if (origin === null) {
    throw new Error('the daemon is not serving');
  }
  const src = `${origin}${path}`;
  const deadline = Date.now() + ARTIFACT_PREVIEW_DEADLINE_MS;
  return Promise.all(
    ARTIFACT_PREVIEW_THEMES.map((theme) => shoot(deps, src, theme, deadline)),
  );
}

async function shoot(
  deps: ArtifactPreviewDeps,
  src: string,
  theme: ThemeId,
  deadline: number,
): Promise<PreviewShot> {
  const win = deps.openWindow(artifactPreviewHash({ src, theme }), theme);
  try {
    const contents = win.webContents;
    const drawn = await untilDrawn(contents, deadline);
    const shown = Math.min(drawn.height, ARTIFACT_PREVIEW_MAX_HEIGHT);
    win.setContentSize(ARTIFACT_PREVIEW_WIDTH, shown);
    await beforeDeadline(
      contents.executeJavaScript(
        'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))',
      ),
      deadline,
    );
    const frame = pageFrame(contents, src);
    const scan =
      frame === null
        ? { findings: [], more: 0 }
        : readScan(
            await beforeDeadline(
              frame.executeJavaScript(
                contrastScanScript(
                  drawn.ground,
                  UNREADABLE_CONTRAST,
                  ARTIFACT_PREVIEW_FINDINGS,
                ),
              ),
              deadline,
            ),
          );
    const image = await beforeDeadline(
      contents.capturePage(undefined, { stayHidden: true }),
      deadline,
    );
    const picture =
      image.getSize().width > ARTIFACT_PREVIEW_PICTURE_WIDTH
        ? image.resize({
            width: ARTIFACT_PREVIEW_PICTURE_WIDTH,
            quality: 'good',
          })
        : image;
    return {
      theme,
      png: picture.toPNG().toString('base64'),
      height: shown,
      clipped: drawn.height > ARTIFACT_PREVIEW_MAX_HEIGHT,
      findings: scan.findings,
      more: scan.more,
    };
  } finally {
    if (!win.isDestroyed()) {
      win.destroy();
    }
  }
}

interface Drawn {
  height: number;
  ground: [number, number, number];
}

/** The page's settled height and the app's ground behind it, as the preview route marks them. */
async function untilDrawn(
  contents: WebContents,
  deadline: number,
): Promise<Drawn> {
  for (;;) {
    const marks: unknown = await beforeDeadline(
      contents
        .executeJavaScript(
          '[document.documentElement.dataset.previewHeight ?? null, document.documentElement.dataset.previewGround ?? null]',
        )
        .catch(() => [null, null]),
      deadline,
    );
    const drawn = readMarks(marks);
    if (drawn !== null) {
      return drawn;
    }
    if (Date.now() + POLL_MS >= deadline) {
      throw new ArtifactPreviewTimeoutError(
        'The page did not finish drawing in time.',
      );
    }
    await pause(POLL_MS);
  }
}

function readMarks(marks: unknown): Drawn | null {
  if (!Array.isArray(marks)) {
    return null;
  }
  const [height, ground] = marks as unknown[];
  const pixels = typeof height === 'string' ? Number(height) : NaN;
  if (!Number.isInteger(pixels) || pixels <= 0) {
    return null;
  }
  const channels =
    typeof ground === 'string' ? ground.split(',').map(Number) : [];
  const [r, g, b] = channels;
  return channels.length === 3 &&
    r !== undefined &&
    g !== undefined &&
    b !== undefined &&
    channels.every(
      (value) => Number.isInteger(value) && value >= 0 && value <= 255,
    )
    ? { height: pixels, ground: [r, g, b] }
    : null;
}

function pageFrame(contents: WebContents, src: string): WebFrameMain | null {
  const top = contents.mainFrame;
  return (
    top.framesInSubtree.find((frame) => frame !== top && frame.url === src) ??
    null
  );
}

/** A scan as the page answered it, every field checked: the page could have changed what the scan returns. */
export function readScan(raw: unknown): ContrastScan {
  if (typeof raw !== 'object' || raw === null) {
    return { findings: [], more: 0 };
  }
  const { findings, more } = raw as { findings?: unknown; more?: unknown };
  const read = Array.isArray(findings)
    ? findings.flatMap((entry): ContrastFinding[] => {
        if (typeof entry !== 'object' || entry === null) {
          return [];
        }
        const { text, color, ground, ratio, where } = entry as Record<
          string,
          unknown
        >;
        return typeof text === 'string' &&
          typeof color === 'string' &&
          typeof ground === 'string' &&
          typeof ratio === 'number' &&
          Number.isFinite(ratio) &&
          ratio >= 0 &&
          (where === null || typeof where === 'string')
          ? [
              {
                text: text.slice(0, 200),
                color: color.slice(0, 32),
                ground: ground.slice(0, 32),
                ratio,
                where: where === null ? null : where.slice(0, 200),
              },
            ]
          : [];
      })
    : [];
  return {
    findings: read.slice(0, ARTIFACT_PREVIEW_FINDINGS),
    more:
      Math.max(0, read.length - ARTIFACT_PREVIEW_FINDINGS) +
      (typeof more === 'number' && Number.isInteger(more) && more > 0
        ? more
        : 0),
  };
}

function beforeDeadline<T>(work: Promise<T>, deadline: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          new ArtifactPreviewTimeoutError(
            'The page did not finish drawing in time.',
          ),
        ),
      Math.max(0, deadline - Date.now()),
    );
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
