import { type GeniroApi, TITLEBAR_CONTENT_INSET } from '../shared/contracts';

/**
 * How far an overlay's own content keeps off the window's left edge so the
 * macOS window buttons never sit on it: the title bar's content inset while the
 * buttons are drawn, 0 in full screen (where macOS hides them).
 */
export const WINDOW_CONTROLS_INSET_VAR = '--window-controls-inset';

/** How far an overlay's card keeps off the window's top edge, for the same reason: the title bar's height. */
export const WINDOW_CONTROLS_TOP_VAR = '--window-controls-top';

/**
 * Keeps both variables on `<html>` in step with the window buttons. Only the
 * desktop window calls it: a browser draws no buttons, so there the variables
 * stay unset and every overlay reads its 0 fallback.
 */
export function installWindowControlsInset(
  api: Pick<GeniroApi, 'onWindowFullScreen'>,
  root: HTMLElement = document.documentElement,
): () => void {
  const apply = (fullScreen: boolean): void => {
    root.style.setProperty(
      WINDOW_CONTROLS_INSET_VAR,
      fullScreen ? '0px' : `${TITLEBAR_CONTENT_INSET}px`,
    );
    root.style.setProperty(
      WINDOW_CONTROLS_TOP_VAR,
      fullScreen ? '0px' : 'var(--titlebar-height)',
    );
  };
  apply(false);
  return api.onWindowFullScreen(apply);
}
