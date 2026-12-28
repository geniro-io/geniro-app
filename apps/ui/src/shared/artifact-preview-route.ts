import { isPluginPagePath } from './plugin-page-address';
import { THEME_IDS, type ThemeId } from './themes';

/**
 * The hashes a hidden window loads the renderer at.
 *
 * A plugin's picture also needs the sample its page is drawn with, too large for
 * an address. Main hands it over once the window has loaded, in the renderer
 * page's own world: it sets `window[PLUGIN_SAMPLE_GLOBAL]` to the value (`null`
 * when there is none), then dispatches a plain `Event` named
 * {@link PLUGIN_SAMPLE_EVENT} on `window`. That can happen before the root has
 * mounted, so the root reads the global as it starts listening too. When the
 * page is drawn the root sets `document.documentElement.dataset.pluginPictureReady`
 * to the page's full height in CSS pixels, and main takes the picture.
 */
const ARTIFACT_PREVIEW_VIEW = 'artifact-preview';
const PLUGIN_PICTURE_VIEW = 'plugin-picture';

export const PLUGIN_SAMPLE_GLOBAL = '__geniroPluginSample';
export const PLUGIN_SAMPLE_EVENT = 'geniro-plugin-sample';

/** The tallest stretch of a page a preview pictures. */
export const ARTIFACT_PREVIEW_MAX_HEIGHT = 2400;

/** The width a plugin's page may be pictured at, CSS pixels. TWIN: the `pluginPicture` operation in `apps/daemon/src/v1/browser/browser.types.ts`. */
export const PLUGIN_PICTURE_MIN_WIDTH = 200;
export const PLUGIN_PICTURE_MAX_WIDTH = 1600;

/** A hidden window drawing one previewed page in one theme. */
export interface ArtifactPreviewRoute {
  /** The page's loopback address, served by the daemon under a one-time key. */
  src: string;
  theme: ThemeId;
}

/** A hidden window drawing one plugin's page on its sample, for a picture. */
export interface PluginPictureRoute {
  /** The page's loopback address, served by the daemon under its key. */
  src: string;
  theme: ThemeId;
  /** The width the page is drawn at, CSS pixels. */
  width: number;
}

/** The hash, without `#`, a preview window loads the renderer at. */
export function artifactPreviewHash({
  src,
  theme,
}: ArtifactPreviewRoute): string {
  return `${ARTIFACT_PREVIEW_VIEW}?${new URLSearchParams({ src, theme }).toString()}`;
}

export function parseArtifactPreviewHash(
  hash: string,
): ArtifactPreviewRoute | null {
  const page = parsePageHash(hash, ARTIFACT_PREVIEW_VIEW);
  return page !== null && page.src.pathname.startsWith('/v1/artifacts/preview/')
    ? { src: page.src.href, theme: page.theme }
    : null;
}

/** The hash, without `#`, the window that pictures a plugin's page loads the renderer at. */
export function pluginPictureHash({
  src,
  theme,
  width,
}: PluginPictureRoute): string {
  return `${PLUGIN_PICTURE_VIEW}?${new URLSearchParams({ src, theme, width: String(width) }).toString()}`;
}

export function parsePluginPictureHash(
  hash: string,
): PluginPictureRoute | null {
  const page = parsePageHash(hash, PLUGIN_PICTURE_VIEW);
  if (
    page === null ||
    !isPluginPagePath(`${page.src.pathname}${page.src.search}`)
  ) {
    return null;
  }
  const width = Number(page.params.get('width') ?? NaN);
  return Number.isInteger(width) &&
    width >= PLUGIN_PICTURE_MIN_WIDTH &&
    width <= PLUGIN_PICTURE_MAX_WIDTH
    ? { src: page.src.href, theme: page.theme, width }
    : null;
}

function parsePageHash(
  hash: string,
  view: string,
): { src: URL; theme: ThemeId; params: URLSearchParams } | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const [named, query = ''] = raw.split('?', 2);
  if (named !== view) {
    return null;
  }
  const params = new URLSearchParams(query);
  const src = params.get('src');
  const theme = params.get('theme');
  const id = THEME_IDS.find((known) => known === theme);
  if (src === null || id === undefined) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  return url.protocol === 'http:' || url.protocol === 'https:'
    ? { src: url, theme: id, params }
    : null;
}
