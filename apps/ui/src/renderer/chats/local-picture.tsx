import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { ZoomableImage } from '../components/ui/image-viewer';
import { cn } from '../components/ui/utils';
import { UnreadPicture } from '../components/unread-picture';
import {
  type RetriedRead,
  useRetriedRead,
} from '../components/use-retried-read';
import { fileNameOf } from './file-viewer';
import {
  imageSizeOf,
  KnownImageContext,
  LocalImageLoaderContext,
} from './local-image-loader';

export interface LocalPictureRead extends RetriedRead<string> {
  /** Drawn in the preview frame from first to last: its size was not known when it was first drawn. */
  framed: boolean;
  /** Why the daemon had already refused the file when the thread was drawn. */
  refusal: string | null;
}

/** Reads one local picture by its path; a null path reads nothing. */
export function useLocalPicture(path: string | null): LocalPictureRead {
  const load = useContext(LocalImageLoaderContext);
  const known = useContext(KnownImageContext);
  const atFirst = useMemo(
    () => (path === null ? null : (known?.(path) ?? null)),
    [known, path],
  );
  const refusal = atFirst?.refusal ?? null;
  const read = useRetriedRead({
    id: refusal === null ? path : null,
    source: load,
    read: (readImage, id) => readImage(id),
    known: (id) => known?.(id)?.url ?? null,
  });
  return { ...read, refusal, framed: atFirst?.framed ?? true };
}

/** A picture lower than this share of its frame would leave it mostly empty. */
const LOW_PICTURE_SHARE = 0.5;

function drawnLow(url: string, frame: HTMLElement): boolean {
  const size = imageSizeOf(url);
  const { clientWidth, clientHeight } = frame;
  if (size === null || size.width === 0 || clientWidth === 0) {
    return false;
  }
  const height = size.height * Math.min(1, clientWidth / size.width);
  return height < clientHeight * LOW_PICTURE_SHARE;
}

/**
 * The one box a picture of unknown size keeps while it loads, when it could not
 * be read and once it is there, so its arrival never moves the text around it.
 * Only a picture that would leave most of the frame empty takes its own size.
 */
export function PictureFrame({
  picture,
  path,
  name,
  slot,
  className,
  ownSize,
}: {
  picture: RetriedRead<string>;
  path: string;
  /** What the picture is called: its caption, else its path. */
  name: string;
  /** `data-slot` of the picture; the other states add their own ending. */
  slot: string;
  className?: string;
  /** Draws the picture at its own size, as when it was read before the thread was drawn. */
  ownSize: (url: string) => React.JSX.Element;
}): React.JSX.Element {
  const { value, failed, busy, retry } = picture;
  const frame = useRef<HTMLSpanElement | null>(null);
  const [low, setLow] = useState<string | null>(null);
  // Before paint: the picture is never seen in the frame it is about to leave.
  useLayoutEffect(() => {
    if (
      value !== null &&
      frame.current !== null &&
      drawnLow(value, frame.current)
    ) {
      setLow(value);
    }
  }, [value]);
  if (value !== null && value === low) {
    return ownSize(value);
  }
  return (
    <span
      ref={frame}
      data-slot="picture-frame"
      className={cn(
        '@container relative block aspect-[4/3] max-h-96 min-h-16 w-full overflow-hidden rounded-lg border border-border',
        className,
      )}>
      {value !== null ? (
        <ZoomableImage
          imgSlot={slot}
          src={value}
          alt={name}
          title={name}
          className="absolute inset-0 block size-full rounded-[inherit]"
          imgClassName="size-full object-scale-down"
        />
      ) : failed ? (
        <span data-slot={`${slot}-unavailable`} className="absolute inset-0">
          <UnreadPicture
            what={`The picture ${path}`}
            busy={busy}
            onRetry={retry}
            quiet
            className="size-full rounded-[inherit]">
            <span className="hidden max-w-full px-[12px] wrap-anywhere @xs:line-clamp-6">
              Could not read {path}
            </span>
            <span className="max-w-full truncate @xs:hidden">
              {fileNameOf(path)}
            </span>
          </UnreadPicture>
        </span>
      ) : (
        <span
          data-slot={`${slot}-loading`}
          className="absolute inset-0 flex items-center justify-center px-[8px] text-center text-[12px] leading-[16px] text-muted-foreground">
          <span className="line-clamp-3 max-w-full wrap-anywhere">
            Loading {name}…
          </span>
        </span>
      )}
    </span>
  );
}
