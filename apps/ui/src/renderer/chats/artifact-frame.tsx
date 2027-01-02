import { useContext, useEffect, useRef, useState } from 'react';

import { writeClipboard } from '../clipboard';
import { ErrorBanner } from '../components/error-banner';
import { LoadFailed } from '../components/load-state';
import { useStoredOn } from '../components/stored-on';
import { ViewerCloseContext } from '../components/ui/dialog';
import { ImageViewer } from '../components/ui/image-viewer';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { useFoldersOnMachine } from '../folder-host';
import {
  keepArtifactAnswer,
  watchArtifactAnswers,
  withUnsavedAnswers,
} from './artifact-answers-outbox';
import { PATH_LINK_NOTICE_MS } from './browser/chat-link';
import {
  ArtifactAnswersContext,
  ArtifactUrlContext,
  type PublishedArtifact,
} from './published-artifact';
import { useFrameLinks } from './use-frame-links';
import { type FramedPageMessage, useFramedPage } from './use-framed-page';
import {
  pathToOpen,
  userJustActed,
  useShowInFinder,
} from './use-show-in-finder';

/**
 * One of the page's own pictures: a click on it, or on a link to it, opens it in
 * the image viewer.
 *
 * TWIN PARSER: `ARTIFACT_PICTURE_SOURCE` in
 * apps/daemon/src/v1/agents/utils/artifact-page.ts.
 */
const PICTURE_SOURCE =
  /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/;

interface FramePicture {
  src: string;
  alt: string;
}

function pictureToShow(src: unknown, alt: unknown): FramePicture | null {
  if (typeof src !== 'string' || !PICTURE_SOURCE.test(src)) {
    return null;
  }
  return { src, alt: typeof alt === 'string' ? alt : '' };
}

/**
 * The longest name one answer is saved under.
 *
 * TWIN PARSER: `MAX_ARTIFACT_ANSWER_NAME_LENGTH` in the daemon's `chat.types.ts`,
 * which refuses a longer one; `artifact-frame.spec.tsx` reads that file and fails
 * when the two disagree.
 */
export const MAX_ANSWER_NAME = 200;

/** Whether a page's answer name is one the daemon takes. */
function isAnswerName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= MAX_ANSWER_NAME &&
    name !== '__proto__'
  );
}

/** Where a frame starts before its page has reported anything. */
const INITIAL_HEIGHT = 240;

/**
 * How tall an INLINE frame may grow. The popup lets the page fill the dialog
 * instead, so one artifact can never take over the transcript.
 */
export const MAX_INLINE_HEIGHT = 520;

export const ARTIFACT_FRAME_BORDER_PX = 2;

/**
 * One published artifact, rendered in a sandbox.
 *
 * **The `sandbox` attribute is the whole security model, and what it OMITS is
 * the load-bearing part.** `allow-scripts` without `allow-same-origin` puts the
 * document in an opaque origin: it cannot read this app's DOM, its storage, or
 * the loopback token the renderer holds, and `document.domain` games get it
 * nowhere. The two flags must never appear together — a frame granted both can
 * reach into its own `sandbox` attribute and remove it, which is the documented
 * way this protection is undone. The page's own response then adds its CSP,
 * which admits library scripts, styles and fonts from the fixed CDNs and no
 * other network (see `ARTIFACT_PAGE_CSP`).
 *
 * A link in the page never navigates the frame. A click on one reaches the host
 * on a private port ({@link useFrameLinks}), which opens a web or mail address in
 * the system browser. No window is created for the page, so the sandbox grants no popups. A link to one of the
 * page's own pictures, or a click on one, arrives as `picture` and opens in the
 * app's image viewer.
 *
 * An Escape pressed inside the frame never reaches this document, so the page
 * posts the ones it did not act on as `escape`, which closes the overlay on top —
 * the full-screen view the frame sits in, when it does. A step back through
 * the page's own hash or pushState history, which the platform's Back takes
 * before the app's, arrives as `traversed` and closes the full-screen view the
 * same way: Back leaves the page at once rather than turning its slides back.
 *
 * A load the page never announced itself for (its own `location.reload()`,
 * which a paired device's gateway refuses: the request comes from the frame's
 * opaque origin, which sends no `SameSite` cookie) is loaded again from here,
 * once, after `FRAME_READY_GRACE_MS`, in place of the refused one, so it
 * adds no history entry.
 *
 * It is a `src` rather than an `srcdoc` because a srcdoc document inherits the
 * embedder's CSP — see {@link ARTIFACT_PAGE_CSP} in the daemon's
 * `utils/artifact-page.ts` for what that would cost.
 *
 * The frame SIZES ITSELF from the height its page reports, because an artifact
 * is a document of unknown length and a fixed box would put a scrollbar inside
 * a scrollbar. `contentWindow` identity is what messages are filtered on —
 * the frame's origin is the string `"null"` for every opaque-origin document,
 * so it identifies nothing.
 */
export function ArtifactFrame({
  artifact,
  className,
  fill = false,
  clipped = false,
  clippedAction = null,
}: {
  artifact: PublishedArtifact;
  className?: string;
  /** Take the room the container gives, rather than sizing to the content. */
  fill?: boolean;
  /**
   * Show the top of the page without a scroll of its own: the inline frame, at
   * the inline height so the page lays out exactly as it does unclipped, which
   * the page cannot scroll, under a fade when the page is taller. For a touch
   * screen, where a swipe that starts on a page which can scroll moves the page
   * instead of the chat around it; taps still reach it.
   */
  clipped?: boolean;
  /** Drawn over the fade of a clipped page taller than the inline height. */
  clippedAction?: React.ReactNode;
}): React.JSX.Element {
  const urlFor = useContext(ArtifactUrlContext);
  const closeViewer = useContext(ViewerCloseContext);
  const answersStore = useContext(ArtifactAnswersContext);
  const frame = useRef<HTMLIFrameElement>(null);
  const frameToken = useRef(Symbol('artifact frame'));
  const [picture, setPicture] = useState<FramePicture | null>(null);
  const finder = useShowInFinder();
  const onMachine = useFoldersOnMachine();
  const [saveFailure, setSaveFailure] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (copied === null) {
      return;
    }
    const timer = setTimeout(() => setCopied(null), PATH_LINK_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  useFrameLinks(frame);

  const postAnswers = useLatestCallback(
    (
      values: Record<string, unknown>,
      confirmed: Record<string, number> | null = null,
    ): void => page.post({ type: 'answers', values, confirmed }),
    [],
  );

  // The kept answers go back into the page each time it announces itself, to the
  // document that asked: a frame reloaded meanwhile asks again.
  const restoreAnswers = useLatestCallback((): void => {
    const asker = frame.current?.contentWindow;
    if (answersStore === null || asker === null || asker === undefined) {
      return;
    }
    answersStore
      .read(artifact.artifactId)
      .then((values) => {
        if (frame.current?.contentWindow === asker) {
          postAnswers(
            withUnsavedAnswers(answersStore, artifact.artifactId, values),
          );
        }
      })
      .catch(() => undefined);
  }, [answersStore, artifact.artifactId, postAnswers]);

  const keepAnswer = useLatestCallback(
    (name: string, value: unknown, seq: unknown): void => {
      if (answersStore === null) {
        return;
      }
      keepArtifactAnswer(answersStore, artifact.artifactId, name, {
        value: value ?? null,
        frame: frameToken.current,
        seq: typeof seq === 'number' ? seq : null,
      });
    },
    [answersStore, artifact.artifactId],
  );

  const onMessage = (
    message: FramedPageMessage,
    userIsInFrame: boolean,
  ): void => {
    if (!userIsInFrame) {
      return;
    }
    if (message.type === 'picture') {
      const shown = pictureToShow(message.src, message.alt);
      if (shown !== null) {
        setPicture(shown);
      }
      return;
    }
    if (message.type === 'answer') {
      if (isAnswerName(message.name)) {
        keepAnswer(message.name, message.value, message.seq);
      }
      return;
    }
    if (message.type === 'open-path') {
      const path = pathToOpen(message.path);
      if (path === null) {
        return;
      }
      if (!onMachine) {
        finder.show(path);
        return;
      }
      if (!userJustActed()) {
        return;
      }
      // The page's own words are never shown.
      void writeClipboard(path).then(
        () => setCopied('Path copied'),
        () => setCopied('Couldn’t copy the path'),
      );
    }
  };

  const page = useFramedPage({
    frame,
    url: urlFor?.(artifact),
    onReady: restoreAnswers,
    onTraversed: () => {
      if (fill) {
        closeViewer?.();
      }
    },
    onMessage,
  });
  const height =
    page.height === null
      ? INITIAL_HEIGHT
      : page.height + ARTIFACT_FRAME_BORDER_PX;
  const { unloaded, retry } = page;
  const storedOn = useStoredOn();

  useEffect(
    () =>
      answersStore === null
        ? undefined
        : watchArtifactAnswers(
            answersStore,
            artifact.artifactId,
            frameToken.current,
            { saved: postAnswers, notice: setSaveFailure },
          ),
    [answersStore, artifact.artifactId, postAnswers],
  );

  if (urlFor === null) {
    return (
      <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
        This artifact cannot be opened here.
      </p>
    );
  }

  const notices = [
    {
      id: 'open',
      text:
        finder.failure === null
          ? null
          : `The artifact's folder could not be shown: ${finder.failure}`,
      clear: finder.clearFailure,
    },
    { id: 'save', text: saveFailure, clear: () => setSaveFailure(null) },
  ].filter((notice) => notice.text !== null);

  const inlineClip = clipped && !fill;
  const cutOff = inlineClip && height > MAX_INLINE_HEIGHT;

  const iframe = (
    <iframe
      ref={frame}
      // Keyed by the exact version so a republish loads the new page rather
      // than leaving React to reuse the element with a stale document.
      key={`${artifact.artifactId}:${artifact.version}`}
      src={urlFor(artifact)}
      title={artifact.title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      scrolling={inlineClip ? 'no' : undefined}
      onLoad={page.onLoad}
      className={cn(
        'w-full rounded-lg border border-border bg-transparent',
        fill && 'min-h-0',
        cutOff && 'mask-b-from-70%',
        className,
      )}
      style={fill ? undefined : { height: Math.min(height, MAX_INLINE_HEIGHT) }}
    />
  );

  return (
    <div
      className={cn(
        fill
          ? 'relative flex h-full flex-col'
          : unloaded
            ? 'relative'
            : 'contents',
      )}>
      {inlineClip ? (
        <div
          data-slot="artifact-frame-clip"
          data-cut-off={cutOff}
          className="relative">
          {iframe}
          {cutOff && clippedAction !== null && (
            <div className="absolute inset-x-0 bottom-3 flex justify-center">
              {clippedAction}
            </div>
          )}
        </div>
      ) : (
        iframe
      )}
      {unloaded && (
        <LoadFailed
          data-slot="artifact-unloaded"
          className={cn(
            'absolute inset-0 rounded-lg border border-border bg-card',
            className,
          )}
          what="the artifact"
          title={storedOn ?? undefined}
          onRetry={retry}
        />
      )}
      {notices.length > 0 && (
        <div
          className={cn(
            'flex flex-col gap-2',
            fill ? 'relative shrink-0 p-2' : 'mt-2',
          )}>
          {notices.map((notice) => (
            <ErrorBanner
              key={notice.id}
              size="sm"
              fullDismissReach
              message={notice.text ?? ''}
              onDismiss={notice.clear}
            />
          ))}
        </div>
      )}
      {copied !== null && (
        <p
          role="status"
          className={cn(
            'text-xs break-all text-muted-foreground',
            fill ? 'relative shrink-0 p-2' : 'mt-2',
          )}>
          {copied}
        </p>
      )}
      {picture !== null && (
        <ImageViewer
          open
          onClose={() => setPicture(null)}
          src={picture.src}
          alt={picture.alt}
          title={picture.alt || artifact.title}
        />
      )}
    </div>
  );
}
