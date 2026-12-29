import { type RefObject, useEffect, useRef, useState } from 'react';

import { closeTopEscapeLayer } from '../components/ui/escape-layers';
import { useLatestCallback } from '../components/use-latest-callback';
import { useReadAgain } from '../components/use-retried-read';
import { useThemeAppearance } from '../theme/apply-theme';
import { themePalettes, themeVars } from './artifact-theme';
import { reloadFrame } from './reload-frame';
import {
  FRAME_GESTURE_EVENT,
  type FrameGesture,
  frameGestureOf,
} from './scroll-follow';
import { FRAME_SOURCE } from './use-frame-links';

/**
 * The `source` of what the host sends a framed page.
 *
 * TWIN PARSER: `ARTIFACT_HOST_SOURCE` in
 * apps/daemon/src/v1/agents/utils/artifact-page.ts.
 */
const HOST_SOURCE = 'geniro-host';

/**
 * How long after a load the page's `ready` may still arrive before the host
 * reads the load as one that is not the page.
 */
export const FRAME_READY_GRACE_MS = 500;

/**
 * The frame's loads and the page's `ready`s counted since the host last
 * loaded it again (a `ready` may land before or after its own load), whether
 * the page ever announced itself, and whether the host already loaded it again
 * for a load the page did not announce.
 */
interface FrameLoads {
  loads: number;
  readies: number;
  everReady: boolean;
  reloaded: boolean;
}

const NO_LOADS: FrameLoads = {
  loads: 0,
  readies: 0,
  everReady: false,
  reloaded: false,
};

/** One message of the page, past the check that it came from the page. */
export interface FramedPageMessage {
  type?: unknown;
  [field: string]: unknown;
}

export interface FramedPage {
  /** The height the page last reported, or null before it did. */
  height: number | null;
  /** The page never announced itself after its load. */
  unloaded: boolean;
  retry: () => void;
  onLoad: () => void;
  post: (message: { type: string; [field: string]: unknown }) => void;
}

/**
 * The host's half of the channel every sandboxed page Geniro serves speaks: the
 * theme out, on ready and on each change of it, and the page's height, scroll
 * gestures, Escape and history steps in. Messages are told by the frame's
 * window, never by origin, which is the string "null" for every opaque one.
 *
 * TWIN PARSER: apps/daemon/src/v1/agents/utils/artifact-page.ts
 * (`artifactWrapperScript`).
 */
export function useFramedPage({
  frame,
  url,
  onReady,
  onTraversed,
  onMessage,
}: {
  frame: RefObject<HTMLIFrameElement | null>;
  url: string | undefined;
  /** The page is there and has the theme. */
  onReady?: () => void;
  /** The platform's Back stepped the page's own history. */
  onTraversed?: () => void;
  /** Any other message, with whether the frame holds focus. */
  onMessage?: (message: FramedPageMessage, userIsInFrame: boolean) => void;
}): FramedPage {
  const loads = useRef<FrameLoads>({ ...NO_LOADS });
  const loadCheck = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [unloaded, setUnloaded] = useState(false);
  // Re-sent on a theme change: the page holds whatever it was last given, so
  // without this a page stays in the palette it was opened under.
  const appearance = useThemeAppearance();

  const post = useLatestCallback(
    (message: { type: string; [field: string]: unknown }): void => {
      // The frame is an opaque origin, which has no origin string to target.
      frame.current?.contentWindow?.postMessage(
        { source: HOST_SOURCE, ...message },
        '*',
      );
    },
    [frame],
  );
  const postTheme = useLatestCallback(
    (): void =>
      post({
        type: 'theme',
        vars: themeVars(),
        scheme: appearance,
        palettes: themePalettes(),
      }),
    [post, appearance],
  );

  const receive = useLatestCallback((event: MessageEvent): void => {
    if (event.source !== frame.current?.contentWindow) {
      return;
    }
    const data: unknown = event.data;
    if (typeof data !== 'object' || data === null) {
      return;
    }
    const message = data as FramedPageMessage;
    if (message.source !== FRAME_SOURCE) {
      return;
    }
    switch (message.type) {
      case 'ready':
        loads.current.readies += 1;
        loads.current.everReady = true;
        loads.current.reloaded = false;
        setUnloaded(false);
        postTheme();
        onReady?.();
        return;
      case 'gesture': {
        const gesture = frameGestureOf(message.gesture);
        if (gesture !== null) {
          frame.current?.dispatchEvent(
            new CustomEvent<FrameGesture>(FRAME_GESTURE_EVENT, {
              bubbles: true,
              detail: gesture,
            }),
          );
        }
        return;
      }
      case 'traversed':
        onTraversed?.();
        return;
      case 'height':
        // A page that measures itself as nothing is a page mid-layout, not a
        // page of zero height — collapsing the frame there makes it vanish.
        if (typeof message.height === 'number' && message.height > 0) {
          setHeight(message.height);
        }
        return;
      case 'escape':
        if (document.activeElement === frame.current) {
          closeTopEscapeLayer();
        }
        return;
      default:
        onMessage?.(message, document.activeElement === frame.current);
    }
  }, []);

  useEffect(() => {
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [receive]);

  useEffect(
    () => () => {
      if (loadCheck.current !== null) {
        clearTimeout(loadCheck.current);
      }
    },
    [],
  );

  const onLoad = useLatestCallback((): void => {
    postTheme();
    loads.current.loads += 1;
    if (loadCheck.current !== null) {
      clearTimeout(loadCheck.current);
    }
    loadCheck.current = setTimeout(() => {
      loadCheck.current = null;
      const state = loads.current;
      if (!state.everReady && state.readies < state.loads) {
        setUnloaded(true);
      }
      if (
        state.readies >= state.loads ||
        !state.everReady ||
        state.reloaded ||
        frame.current === null ||
        url === undefined
      ) {
        return;
      }
      state.reloaded = true;
      state.loads = state.readies;
      reloadFrame(frame.current, url);
    }, FRAME_READY_GRACE_MS);
  }, [postTheme, url, frame]);

  useEffect(() => {
    postTheme();
  }, [appearance, postTheme]);

  const { attempt, retry } = useReadAgain(unloaded);
  const asked = useRef(attempt);
  useEffect(() => {
    if (asked.current === attempt || frame.current === null || !url) {
      return;
    }
    asked.current = attempt;
    setUnloaded(false);
    loads.current = { ...NO_LOADS };
    reloadFrame(frame.current, url);
  }, [attempt, url, frame]);

  return { height, unloaded, retry, onLoad, post };
}
