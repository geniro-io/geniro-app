import { THEME_IDS, type ThemeId } from './themes';

const ARTIFACT_PREVIEW_VIEW = 'artifact-preview';

/** A hidden window drawing one previewed page in one theme. */
export interface ArtifactPreviewRoute {
  /** The page's loopback address, served by the daemon under a one-time key. */
  src: string;
  theme: ThemeId;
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
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const [view, query = ''] = raw.split('?', 2);
  if (view !== ARTIFACT_PREVIEW_VIEW) {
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
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    !url.pathname.startsWith('/v1/artifacts/preview/')
  ) {
    return null;
  }
  return { src: url.href, theme: id };
}
