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
  PREVIEW_WAITED_LINE_MAX,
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
/**
 * How long one window may take to draw a page. With the retry and the picture
 * of an unsettled page the daemon's `ARTIFACT_PREVIEW_REQUEST_TIMEOUT_MS` must
 * cover them all.
 */
export const ARTIFACT_PREVIEW_DEADLINE_MS = 15_000;
/** The windows one theme is tried in. TWIN: `ARTIFACT_PREVIEW_READS` in the daemon's `artifact-preview.service.ts`. */
export const ARTIFACT_PREVIEW_ATTEMPTS = 2;
/** The most unreadable texts one theme reports; the rest are counted. */
export const ARTIFACT_PREVIEW_FINDINGS = 40;

const POLL_MS = 100;
/** How long each step of picturing a page that never settled may take. */
const SALVAGE_STEP_MS = 2_000;
/** The height of the preview root's box before the page has reported one. */
const UNREPORTED_HEIGHT = 240;
const LISTED_LIBRARIES = 4;
const LISTED_COMPONENTS = 8;

/** The marks the preview root sets on its document: the settled height and the ground, then the latest height reported and how often it changed. */
const MARKS_SCRIPT =
  '[document.documentElement.dataset.previewHeight ?? null, document.documentElement.dataset.previewGround ?? null, document.documentElement.dataset.previewReported ?? null, document.documentElement.dataset.previewChanges ?? null]';

/**
 * What inside the page had not arrived: pictures, libraries and components drawn
 * with no size, and whether the block the daemon appends to a served page was
 * parsed, which an unclosed tag or comment of the page's swallows.
 */
const DIAGNOSIS_SCRIPT = `(() => {
  const libraries = [...document.querySelectorAll('script[src], link[rel~="stylesheet"][href]')]
    .map((node) => node.src || node.href)
    .filter((url) => url.startsWith('http') && performance.getEntriesByName(url).length === 0);
  const images = [...document.images].filter((image) => !image.complete).length;
  const components = [...document.querySelectorAll('*')]
    .filter((node) => node.localName.startsWith('g-') && node.getClientRects().length > 0 && (node.offsetWidth === 0 || node.offsetHeight === 0))
    .map((node) => node.localName);
  const wrapped = document.querySelector('style[data-geniro="base"]') !== null;
  return { images, libraries, components, wrapped };
})()`;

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
 * that read below {@link UNREADABLE_CONTRAST}. A page that misses its deadline
 * is drawn once more in a new window, and one that misses again is pictured as
 * far as it got, with what it was waiting for.
 */
export async function renderArtifactPreview(
  deps: ArtifactPreviewDeps,
  pages: ArtifactPreviewPages,
): Promise<PreviewShot[]> {
  const origin = deps.daemonOrigin();
  if (origin === null) {
    throw new Error('the daemon is not serving');
  }
  return Promise.all(
    ARTIFACT_PREVIEW_THEMES.map((theme) =>
      shoot(deps, `${origin}${pages[theme]}`, theme),
    ),
  );
}

async function shoot(
  deps: ArtifactPreviewDeps,
  src: string,
  theme: ThemeId,
): Promise<PreviewShot> {
  for (let attempt = 1; ; attempt += 1) {
    const win = deps.openWindow(theme);
    try {
      guardArtifactPreviewWindow(win, src, deps.daemonOrigin);
      deps.load(win, artifactPreviewHash({ src, theme }));
      return await settledShot(win, src, theme);
    } catch (error) {
      if (!(error instanceof ArtifactPreviewTimeoutError)) {
        throw error;
      }
      if (attempt >= ARTIFACT_PREVIEW_ATTEMPTS) {
        return await unsettledShot(win, src, theme);
      }
    } finally {
      if (!win.isDestroyed()) {
        win.destroy();
      }
    }
  }
}

async function settledShot(
  win: BrowserWindow,
  src: string,
  theme: ThemeId,
): Promise<PreviewShot> {
  const deadline = Date.now() + ARTIFACT_PREVIEW_DEADLINE_MS;
  const contents = win.webContents;
  const drawn = await untilDrawn(contents, deadline);
  const shown = Math.min(drawn.height, ARTIFACT_PREVIEW_MAX_HEIGHT);
  await resize(win, shown, deadline);
  const frame = pageFrame(contents, src);
  if (frame === null) {
    throw new Error("the page's frame is not in the preview window");
  }
  const scan = await contrastScan(frame, drawn.ground, deadline);
  return {
    theme,
    png: await capture(contents, deadline),
    height: shown,
    clipped: drawn.height > ARTIFACT_PREVIEW_MAX_HEIGHT,
    findings: scan.findings,
    more: scan.more,
    unscored: scan.unscored,
  };
}

/** The page as it stands after its last window ran out of time, with what it was waiting for. */
async function unsettledShot(
  win: BrowserWindow,
  src: string,
  theme: ThemeId,
): Promise<PreviewShot> {
  const step = (): number => Date.now() + SALVAGE_STEP_MS;
  const contents = win.webContents;
  const progress = await beforeDeadline(
    contents.executeJavaScript(MARKS_SCRIPT),
    step(),
  ).then(readProgress, () => null);
  const frame = pageFrame(contents, src);
  const inside =
    frame === null
      ? null
      : await beforeDeadline(
          frame.executeJavaScript(DIAGNOSIS_SCRIPT),
          step(),
        ).then(readDiagnosis, () => null);
  const waitedFor = waitingLines(progress, frame !== null, inside);
  const height = progress?.reported ?? UNREPORTED_HEIGHT;
  const shown = Math.min(height, ARTIFACT_PREVIEW_MAX_HEIGHT);
  await resize(win, shown, step()).catch(() => undefined);
  const ground = progress?.ground ?? null;
  const themed = typeof progress?.reported === 'number';
  const scan =
    frame === null || inside === null || ground === null || !themed
      ? null
      : await contrastScan(frame, ground, step()).catch(() => null);
  let png: string;
  try {
    png = await capture(contents, step());
  } catch {
    throw new ArtifactPreviewTimeoutError(
      `The page did not finish drawing in time, and what it had drawn could not be pictured either. ${waitedFor.join(' ')}`,
    );
  }
  return {
    theme,
    png,
    height: shown,
    clipped: height > ARTIFACT_PREVIEW_MAX_HEIGHT,
    findings: scan?.findings ?? [],
    more: scan?.more ?? 0,
    unscored: scan?.unscored ?? { count: 0, examples: [] },
    unsettled: { waitedFor, scanned: scan !== null },
  };
}

async function resize(
  win: BrowserWindow,
  height: number,
  deadline: number,
): Promise<void> {
  win.setContentSize(ARTIFACT_PREVIEW_WIDTH, height);
  await beforeDeadline(
    win.webContents.executeJavaScript(
      'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))',
    ),
    deadline,
  );
}

async function contrastScan(
  frame: WebFrameMain,
  ground: Ground,
  deadline: number,
): Promise<ContrastScan> {
  return readScan(
    await beforeDeadline(
      frame.executeJavaScript(
        contrastScanScript(
          ground,
          UNREADABLE_CONTRAST,
          ARTIFACT_PREVIEW_FINDINGS,
        ),
      ),
      deadline,
    ),
  );
}

async function capture(
  contents: WebContents,
  deadline: number,
): Promise<string> {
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
  return picture.toPNG().toString('base64');
}

type Ground = [number, number, number];

interface Drawn {
  height: number;
  ground: Ground;
}

interface Progress {
  drawn: boolean;
  /** The latest height the page reported, or null when it reported none. */
  reported: number | null;
  changes: number;
  ground: Ground | null;
}

/** The page's settled height and the app's ground behind it, as the preview route marks them. */
async function untilDrawn(
  contents: WebContents,
  deadline: number,
): Promise<Drawn> {
  for (;;) {
    const marks: unknown = await beforeDeadline(
      contents.executeJavaScript(MARKS_SCRIPT).catch(() => null),
      deadline,
    );
    const drawn = readDrawn(marks);
    if (drawn !== null) {
      return drawn;
    }
    if (Date.now() + POLL_MS >= deadline) {
      throw new ArtifactPreviewTimeoutError(
        'The page did not finish drawing in time.',
      );
    }
    await new Promise<void>((done) => {
      setTimeout(done, POLL_MS);
    });
  }
}

function readPixels(mark: unknown): number | null {
  const pixels = typeof mark === 'string' ? Number(mark) : NaN;
  return Number.isInteger(pixels) && pixels > 0 ? pixels : null;
}

function readGround(mark: unknown): Ground | null {
  const channels = typeof mark === 'string' ? mark.split(',').map(Number) : [];
  const [r, g, b] = channels;
  return channels.length === 3 &&
    r !== undefined &&
    g !== undefined &&
    b !== undefined &&
    channels.every(
      (value) => Number.isInteger(value) && value >= 0 && value <= 255,
    )
    ? [r, g, b]
    : null;
}

function readDrawn(marks: unknown): Drawn | null {
  const { drawn, reported, ground } = readProgress(marks);
  return drawn && reported !== null && ground !== null
    ? { height: reported, ground }
    : null;
}

function readProgress(marks: unknown): Progress {
  const [height, ground, latest, changes] = Array.isArray(marks)
    ? (marks as unknown[])
    : [];
  const settled = readPixels(height);
  return {
    drawn: settled !== null,
    reported: settled ?? readPixels(latest),
    changes: readPixels(changes) ?? 0,
    ground: readGround(ground),
  };
}

interface Diagnosis {
  images: number;
  libraries: string[];
  components: string[];
  wrapped: boolean;
}

/** What the page's frame reported as missing, every field checked: the page could have changed what the script returns. */
function readDiagnosis(raw: unknown): Diagnosis {
  const { images, libraries, components, wrapped } = (
    typeof raw === 'object' && raw !== null ? raw : {}
  ) as {
    images?: unknown;
    libraries?: unknown;
    components?: unknown;
    wrapped?: unknown;
  };
  const names = (list: unknown, max: number): string[] =>
    Array.isArray(list)
      ? [...new Set(list.filter((entry) => typeof entry === 'string'))].map(
          (entry) => entry.slice(0, max),
        )
      : [];
  return {
    images: typeof images === 'number' && images > 0 ? Math.floor(images) : 0,
    libraries: names(libraries, 120).slice(0, LISTED_LIBRARIES),
    components: names(components, 40).slice(0, LISTED_COMPONENTS),
    wrapped: wrapped !== false,
  };
}

/** Why a page never settled, one sentence each, for the agent that wrote it. */
function waitingLines(
  progress: Progress | null,
  framed: boolean,
  inside: Diagnosis | null,
): string[] {
  if (!framed && (progress === null || progress.reported === null)) {
    return [
      "The page's frame never loaded in Geniro's preview window, so the page is not what failed. Preview it again.",
    ];
  }
  const lines: string[] = [];
  if (!framed) {
    lines.push("Geniro could not find the page's frame in its preview window.");
  } else if (inside === null) {
    lines.push(
      "The page's frame did not answer: a script in the page may be looping, or the Mac is too busy.",
    );
  } else {
    if (inside.libraries.length > 0) {
      lines.push(
        `These libraries had not loaded: ${inside.libraries.join(', ')}.`,
      );
    } else if (!inside.wrapped) {
      lines.push(
        "Geniro's height script at the end of the page did not run: the page's markup swallowed it, such as with an unclosed tag or comment.",
      );
    }
    if (inside.images > 0) {
      lines.push(
        `${inside.images} ${inside.images === 1 ? 'picture was' : 'pictures were'} still loading.`,
      );
    }
    if (inside.components.length > 0) {
      lines.push(
        `These components had no size: ${inside.components.join(', ')}.`,
      );
    }
  }
  if (progress?.drawn) {
    lines.push(
      'The page had finished drawing, but taking its picture ran out of time, so the Mac was too busy.',
    );
  } else if (progress !== null && progress.reported !== null) {
    lines.push(
      progress.changes > 1
        ? `The page's height was still changing (${progress.changes} changes, last ${progress.reported} px).`
        : `The page's height, ${progress.reported} px, had not held still long enough.`,
    );
  }
  if (lines.length === 0) {
    lines.push(
      "The page never reported its height and nothing in it was still loading, so the page is not what failed: Geniro's window or the Mac was too busy. Preview it again.",
    );
  }
  return lines.map((line) => line.slice(0, PREVIEW_WAITED_LINE_MAX));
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
