import type {
  BrowserWindow,
  IpcMainInvokeEvent,
  NativeImage,
  Rectangle,
  WebContents,
  WebFrameMain,
} from 'electron';

import {
  artifactPreviewHash,
  PLUGIN_SAMPLE_EVENT,
  PLUGIN_SAMPLE_GLOBAL,
  pluginPictureHash,
} from '../shared/artifact-preview-route';
import type { ThemeId } from '../shared/themes';
import { type ContrastScan, contrastScanScript } from './artifact-contrast';
import { guardArtifactFrameNavigations } from './artifact-frame-navigation';
import {
  ARTIFACT_PREVIEW_THEMES,
  type ArtifactPreviewPages,
  BROWSER_SCREENSHOT_MAX_BASE64,
  type ContrastFinding,
  type PluginPicture,
  type PluginPictureInput,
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
/** The most unreadable texts one theme reports; the rest are counted. */
export const ARTIFACT_PREVIEW_FINDINGS = 40;
/** The tallest stretch of a plugin's page a picture shows. */
export const PLUGIN_PICTURE_MAX_HEIGHT = 4000;
/** How long a plugin's picture may take in all, the capture included. */
export const PLUGIN_PICTURE_DEADLINE_MS = 10_000;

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

/** The page's full height, marked by the plugin picture root once it is drawn. */
const PLUGIN_READY_SCRIPT =
  'document.documentElement.dataset.pluginPictureReady ?? null';

/**
 * What inside the page had not arrived: pictures, libraries and components drawn
 * with no size; whether the document was still loading; whether the block the
 * daemon appends to a served page is among its elements; and whether the host's
 * theme had reached it, by the mark only the daemon's wrapper sets (TWIN:
 * `ARTIFACT_THEMED_ATTRIBUTE` in the daemon's `artifact-page.ts`).
 */
export const DIAGNOSIS_SCRIPT = `(() => {
  const libraries = [...document.querySelectorAll('script[src], link[rel~="stylesheet"][href]')]
    .map((node) => node.src || node.href)
    .filter((url) => url.startsWith('http') && performance.getEntriesByName(url).length === 0);
  const images = [...document.images].filter((image) => !image.complete).length;
  const components = [...document.querySelectorAll('*')]
    .filter((node) => node.localName.startsWith('g-') && node.getClientRects().length > 0 && (node.offsetWidth === 0 || node.offsetHeight === 0))
    .map((node) => node.localName);
  const wrapped = document.querySelector('style[data-geniro="base"]') !== null;
  const loading = document.readyState === 'loading';
  const themed = document.documentElement.hasAttribute('data-geniro-themed');
  return { images, libraries, components, wrapped, loading, themed };
})()`;

export class ArtifactPreviewTimeoutError extends Error {}

export interface ArtifactPreviewDeps {
  /** The daemon's loopback origin, or null while it is not serving. */
  daemonOrigin: () => string | null;
  /** A window that is never shown, `width` CSS pixels wide, not loaded yet. */
  openWindow: (theme: ThemeId, width: number) => BrowserWindow;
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
 * far as it got, with what was observed of it. Once `signal` trips, every
 * window closes at once and no other opens.
 */
export async function renderArtifactPreview(
  deps: ArtifactPreviewDeps,
  pages: ArtifactPreviewPages,
  signal: AbortSignal,
): Promise<PreviewShot[]> {
  const origin = deps.daemonOrigin();
  if (origin === null) {
    throw new Error('the daemon is not serving');
  }
  return Promise.all(
    ARTIFACT_PREVIEW_THEMES.map((theme) =>
      shoot(
        deps,
        pages[theme].map((path) => `${origin}${path}`),
        theme,
        signal,
      ),
    ),
  );
}

/**
 * Picture a plugin's page on its sample, in a window that is never shown. The
 * page has {@link PLUGIN_PICTURE_DEADLINE_MS} for everything, and once `signal`
 * trips the window closes at once.
 */
export async function renderPluginPicture(
  deps: ArtifactPreviewDeps,
  { src: path, theme, width, sample }: PluginPictureInput,
  signal: AbortSignal,
): Promise<PluginPicture> {
  const origin = deps.daemonOrigin();
  if (origin === null) {
    throw new Error('the daemon is not serving');
  }
  const src = `${origin}${path}`;
  const limit = { deadline: Date.now() + PLUGIN_PICTURE_DEADLINE_MS, signal };
  return inHiddenWindow(
    deps,
    { src, theme, width, hash: pluginPictureHash({ src, theme, width }) },
    signal,
    async (win) => {
      const contents = win.webContents;
      await beforeDeadline(
        contents.executeJavaScript(sampleScript(sample)),
        limit,
      );
      const drawn = await untilMarked(
        contents,
        PLUGIN_READY_SCRIPT,
        readPixels,
        limit,
      );
      const height = Math.min(drawn, PLUGIN_PICTURE_MAX_HEIGHT);
      await resize(win, width, height, limit);
      const image = await capturedImage(contents, limit, {
        x: 0,
        y: 0,
        width,
        height,
      });
      const png = image.toPNG().toString('base64');
      if (png.length > BROWSER_SCREENSHOT_MAX_BASE64) {
        throw new Error('the picture is too large to send');
      }
      return { png, height };
    },
  );
}

/** Hands the renderer page its sample, as `shared/artifact-preview-route.ts` says. */
function sampleScript(sample: unknown): string {
  const json = JSON.stringify(JSON.stringify(sample ?? null));
  return `(() => {
  window[${JSON.stringify(PLUGIN_SAMPLE_GLOBAL)}] = JSON.parse(${json});
  window.dispatchEvent(new Event(${JSON.stringify(PLUGIN_SAMPLE_EVENT)}));
  return true;
})()`;
}

/** Runs `draw` over a locked down hidden window loaded at `hash`, and closes the window however it ends. */
async function inHiddenWindow<T>(
  deps: ArtifactPreviewDeps,
  page: { src: string; theme: ThemeId; width: number; hash: string },
  signal: AbortSignal,
  draw: (win: BrowserWindow) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  const win = deps.openWindow(page.theme, page.width);
  const close = (): void => {
    if (!win.isDestroyed()) {
      win.destroy();
    }
  };
  signal.addEventListener('abort', close, { once: true });
  try {
    guardArtifactPreviewWindow(win, page.src, deps.daemonOrigin);
    deps.load(win, page.hash);
    return await draw(win);
  } finally {
    signal.removeEventListener('abort', close);
    close();
  }
}

/** One theme's picture, drawn in a window per address until one settles. */
async function shoot(
  deps: ArtifactPreviewDeps,
  addresses: string[],
  theme: ThemeId,
  signal: AbortSignal,
): Promise<PreviewShot> {
  for (const [index, src] of addresses.entries()) {
    const shot = await inHiddenWindow(
      deps,
      {
        src,
        theme,
        width: ARTIFACT_PREVIEW_WIDTH,
        hash: artifactPreviewHash({ src, theme }),
      },
      signal,
      async (win) => {
        try {
          return await settledShot(win, src, theme, signal);
        } catch (error) {
          signal.throwIfAborted();
          if (!(error instanceof ArtifactPreviewTimeoutError)) {
            throw error;
          }
          if (index < addresses.length - 1) {
            return null;
          }
          const unsettled = await unsettledShot(win, src, theme, signal);
          signal.throwIfAborted();
          return unsettled;
        }
      },
    );
    if (shot !== null) {
      return shot;
    }
  }
  throw new Error('the preview was given no address to draw');
}

async function settledShot(
  win: BrowserWindow,
  src: string,
  theme: ThemeId,
  signal: AbortSignal,
): Promise<PreviewShot> {
  const limit = { deadline: Date.now() + ARTIFACT_PREVIEW_DEADLINE_MS, signal };
  const contents = win.webContents;
  const drawn = await untilMarked(contents, MARKS_SCRIPT, readDrawn, limit);
  const shown = Math.min(drawn.height, ARTIFACT_PREVIEW_MAX_HEIGHT);
  await resize(win, ARTIFACT_PREVIEW_WIDTH, shown, limit);
  const frame = pageFrame(contents, src);
  if (frame === null) {
    throw new Error("the page's frame is not in the preview window");
  }
  const scan = await contrastScan(frame, drawn.ground, limit);
  return {
    theme,
    png: await capture(contents, limit),
    height: shown,
    clipped: drawn.height > ARTIFACT_PREVIEW_MAX_HEIGHT,
    findings: scan.findings,
    more: scan.more,
    unscored: scan.unscored,
  };
}

/** The page as it stands after its last window ran out of time, with what was observed of it. */
async function unsettledShot(
  win: BrowserWindow,
  src: string,
  theme: ThemeId,
  signal: AbortSignal,
): Promise<PreviewShot> {
  const step = (): Limit => ({
    deadline: Date.now() + SALVAGE_STEP_MS,
    signal,
  });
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
  await resize(win, ARTIFACT_PREVIEW_WIDTH, shown, step()).catch(
    () => undefined,
  );
  const ground = progress?.ground ?? null;
  // A scan of a page the theme never reached would report its default colours.
  const scan =
    frame === null || inside?.themed !== true || ground === null
      ? null
      : await contrastScan(frame, ground, step()).catch(() => null);
  let png: string;
  try {
    png = await capture(contents, step());
  } catch {
    throw new ArtifactPreviewTimeoutError(
      `The page did not finish drawing in time, and no picture of it could be taken either. ${waitedFor.join(' ')}`,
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

/** How long one step of a preview may take, and what gives it up. */
interface Limit {
  deadline: number;
  signal: AbortSignal;
}

async function resize(
  win: BrowserWindow,
  width: number,
  height: number,
  limit: Limit,
): Promise<void> {
  win.setContentSize(width, height);
  await beforeDeadline(
    win.webContents.executeJavaScript(
      'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))',
    ),
    limit,
  );
}

async function contrastScan(
  frame: WebFrameMain,
  ground: Ground,
  limit: Limit,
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
      limit,
    ),
  );
}

function capturedImage(
  contents: WebContents,
  limit: Limit,
  area?: Rectangle,
): Promise<NativeImage> {
  return beforeDeadline(
    contents.capturePage(area, { stayHidden: true }),
    limit,
  );
}

async function capture(contents: WebContents, limit: Limit): Promise<string> {
  const image = await capturedImage(contents, limit);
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

/** The page's settled height and the app's ground behind it. */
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

/** What `read` makes of the marks the preview root sets on its document, once it can read them. */
async function untilMarked<T>(
  contents: WebContents,
  marksScript: string,
  read: (marks: unknown) => T | null,
  limit: Limit,
): Promise<T> {
  for (;;) {
    const marks: unknown = await beforeDeadline(
      contents.executeJavaScript(marksScript).catch(() => null),
      limit,
    );
    const drawn = read(marks);
    if (drawn !== null) {
      return drawn;
    }
    if (Date.now() + POLL_MS >= limit.deadline) {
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
  loading: boolean;
  themed: boolean;
}

/** What the page's frame reported as missing, every field checked: the page could have changed what the script returns. */
function readDiagnosis(raw: unknown): Diagnosis {
  const { images, libraries, components, wrapped, loading, themed } = (
    typeof raw === 'object' && raw !== null ? raw : {}
  ) as {
    images?: unknown;
    libraries?: unknown;
    components?: unknown;
    wrapped?: unknown;
    loading?: unknown;
    themed?: unknown;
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
    loading: loading === true,
    themed: themed === true,
  };
}

/**
 * What was observed of a page that never settled, one sentence each, for the
 * agent that wrote it. No line names a cause that was not measured.
 */
function waitingLines(
  progress: Progress | null,
  framed: boolean,
  inside: Diagnosis | null,
): string[] {
  const lines: string[] = [];
  if (progress === null) {
    lines.push("Geniro's preview window did not answer.");
  }
  const height = progress?.reported ?? null;
  if (!framed) {
    lines.push('Geniro found no frame for the page in its preview window.');
  } else if (inside === null) {
    lines.push("The page's frame did not answer in time.");
  } else {
    if (inside.libraries.length > 0) {
      lines.push(
        `These libraries had not loaded: ${inside.libraries.join(', ')}.`,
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
    if (inside.loading) {
      lines.push("The page's document had not finished loading.");
    } else if (!inside.wrapped && height === null) {
      lines.push(
        "The block Geniro appends to the end of the page is not among the page's elements: check the page for an unclosed tag or comment.",
      );
    }
  }
  if (progress?.drawn) {
    lines.push(
      "The page's height had held still, but the last window ran out of time before it was finished.",
    );
  } else if (height !== null) {
    const changes = progress?.changes ?? 0;
    const counted =
      changes === 0
        ? ''
        : `${changes} ${changes === 1 ? 'change' : 'changes'}, `;
    lines.push(
      `The page's height had not held still long enough to count as drawn (${counted}last ${height} px).`,
    );
  } else if (progress !== null) {
    lines.push(
      lines.length === 0
        ? 'Geniro received no height from the page and found nothing in it still loading. The cause is unknown.'
        : 'Geniro received no height from the page.',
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

function beforeDeadline<T>(
  work: Promise<T>,
  { deadline, signal }: Limit,
): Promise<T> {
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
    const giveUp = (): void => {
      clearTimeout(timer);
      reject(new Error('the preview was given up'));
    };
    if (signal.aborted) {
      giveUp();
    } else {
      signal.addEventListener('abort', giveUp, { once: true });
    }
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', giveUp);
    };
    work.then(
      (value) => {
        done();
        resolve(value);
      },
      (error: unknown) => {
        done();
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
