import { setTimeout as pause } from 'node:timers/promises';

import type {
  BrowserWindow,
  IpcMainInvokeEvent,
  WebContents,
  WebFrameMain,
} from 'electron';

import { artifactPreviewHash } from '../shared/artifact-preview-route';
import type { ThemeId } from '../shared/themes';
import { type ContrastScan, contrastScanScript } from './artifact-contrast';
import { guardArtifactFrameNavigations } from './artifact-frame-navigation';
import {
  ARTIFACT_PREVIEW_THEMES,
  type ArtifactPreviewPages,
  type ContrastFinding,
  type PreviewShot,
  UNREADABLE_CONTRAST,
  type UnscoredTexts,
} from './browser/browser-agent-wire';
import { pinTopFrame } from './navigation-policy';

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
  /** A window that is never shown, not loaded yet. */
  openWindow: (theme: ThemeId) => BrowserWindow;
  /** Loads the renderer into `win` at `hash`. */
  load: (win: BrowserWindow, hash: string) => void;
}

const previewContents = new WeakSet<WebContents>();

/** Whether `contents` belongs to a preview window, which may call nothing in main. */
export function isArtifactPreviewSender(contents: WebContents): boolean {
  return previewContents.has(contents);
}

/** `handler` for an IPC channel, refusing every call a preview window makes. */
export function refusingPreviewSenders<Args extends unknown[], Result>(
  handler: (event: IpcMainInvokeEvent, ...args: Args) => Result,
): (event: IpcMainInvokeEvent, ...args: Args) => Result {
  return (event, ...args) => {
    if (isArtifactPreviewSender(event.sender)) {
      throw new Error('a page preview window may not call the app');
    }
    return handler(event, ...args);
  };
}

/**
 * Locks a preview window down before anything loads in it: its page runs an
 * agent's script with nobody watching, so nothing it does may reach past the
 * picture. The top frame stays on the renderer, the artifact frame on the one
 * page it was given (a navigation and a redirect alike), no window opens and
 * no link reaches the system browser, and every IPC call it makes is refused.
 */
export function guardArtifactPreviewWindow(
  win: BrowserWindow,
  src: string,
  daemonOrigin: () => string | null,
): void {
  const contents = win.webContents;
  previewContents.add(contents);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  pinTopFrame(contents);
  guardArtifactFrameNavigations(contents, daemonOrigin, src);
}

/**
 * Draw each theme's page the daemon holds in the transcript's own frame, each in
 * a window that is never shown, and answer each theme's picture with the texts
 * that read below {@link UNREADABLE_CONTRAST}.
 */
export async function renderArtifactPreview(
  deps: ArtifactPreviewDeps,
  pages: ArtifactPreviewPages,
): Promise<PreviewShot[]> {
  const origin = deps.daemonOrigin();
  if (origin === null) {
    throw new Error('the daemon is not serving');
  }
  const deadline = Date.now() + ARTIFACT_PREVIEW_DEADLINE_MS;
  return Promise.all(
    ARTIFACT_PREVIEW_THEMES.map((theme) =>
      shoot(deps, `${origin}${pages[theme]}`, theme, deadline),
    ),
  );
}

async function shoot(
  deps: ArtifactPreviewDeps,
  src: string,
  theme: ThemeId,
  deadline: number,
): Promise<PreviewShot> {
  const win = deps.openWindow(theme);
  try {
    guardArtifactPreviewWindow(win, src, deps.daemonOrigin);
    deps.load(win, artifactPreviewHash({ src, theme }));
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
    if (frame === null) {
      throw new Error("the page's frame is not in the preview window");
    }
    const scan = readScan(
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
      unscored: scan.unscored,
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
    return { findings: [], more: 0, unscored: { count: 0, examples: [] } };
  }
  const { findings, more, unscored } = raw as {
    findings?: unknown;
    more?: unknown;
    unscored?: unknown;
  };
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
    unscored: readUnscored(unscored),
  };
}

function readUnscored(raw: unknown): UnscoredTexts {
  if (typeof raw !== 'object' || raw === null) {
    return { count: 0, examples: [] };
  }
  const { count, examples } = raw as { count?: unknown; examples?: unknown };
  const read = Array.isArray(examples)
    ? examples.flatMap((entry): UnscoredTexts['examples'] => {
        if (typeof entry !== 'object' || entry === null) {
          return [];
        }
        const { text, why } = entry as Record<string, unknown>;
        return typeof text === 'string' && typeof why === 'string'
          ? [{ text: text.slice(0, 200), why: why.slice(0, 80) }]
          : [];
      })
    : [];
  const listed = read.slice(0, 4);
  return {
    count: Math.max(
      listed.length,
      typeof count === 'number' && Number.isInteger(count) && count > 0
        ? count
        : 0,
    ),
    examples: listed,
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
