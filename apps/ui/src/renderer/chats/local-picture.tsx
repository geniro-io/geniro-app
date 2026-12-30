import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { ZoomableImage } from '../components/ui/image-viewer';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { UnreadPicture } from '../components/unread-picture';
import { useLatestCallback } from '../components/use-latest-callback';
import { type NearRead, useNearRead } from '../components/use-near-read';
import type { RetriedRead } from '../components/use-retried-read';
import { fileNameOf } from './file-viewer';
import {
  imageSizeOf,
  type KnownImage,
  KnownImageContext,
  LocalImageLoaderContext,
} from './local-image-loader';

type PixelSize = NonNullable<KnownImage['size']>;

export interface LocalPictureRead extends NearRead<string> {
  /** Known when the picture was first drawn; without it the picture keeps the preview frame from first to last. */
  size: PixelSize | null;
  /** Why the daemon had already refused the file when the thread was drawn. */
  refusal: string | null;
}

/** Reads one local picture by its path once its place is near the screen; a null path reads nothing. */
export function useLocalPicture(path: string | null): LocalPictureRead {
  const load = useContext(LocalImageLoaderContext);
  const known = useContext(KnownImageContext);
  const atFirst = useMemo(
    () => (path === null ? null : (known?.(path) ?? null)),
    [known, path],
  );
  const refusal = atFirst?.refusal ?? null;
  const read = useNearRead({
    id: refusal === null ? path : null,
    source: load,
    read: (readImage, id) => readImage(id),
    known: (id) => known?.(id)?.url ?? null,
  });
  return { ...read, refusal, size: atFirst?.size ?? null };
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

/** On the narrowest phone a picture this much wider than tall is drawn lower than one line. */
const ONE_LINE_SHAPE = 280 / 24;

/** Drawn lower than one line of words, on some screen or on every one. */
function lowerThanLine({ width, height }: PixelSize): boolean {
  return height < 24 || width > height * ONE_LINE_SHAPE;
}

/** Drawn narrower than its mark and Retry: no picture stands taller than 384px. */
function narrowerThanWords({ width, height }: PixelSize): boolean {
  return width < 64 || width * 6 < height;
}

/** Nothing to look at, of the picture's own size: it lays out exactly as the picture will. */
function blankOf({ width, height }: PixelSize): string {
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`,
  )}`;
}

/** What a picture's box holds until the picture is in it: that it is on its way, or that it could not be read. */
function PictureWait({
  picture: { failed, busy, retry },
  path,
  name,
  slot,
}: {
  picture: RetriedRead<string>;
  path: string;
  name: string;
  slot: string;
}): React.JSX.Element {
  return failed ? (
    <span
      data-slot={`${slot}-unavailable`}
      className="absolute inset-0 [container-type:size]">
      <UnreadPicture
        what={`The picture ${path}`}
        busy={busy}
        onRetry={retry}
        quiet
        className={cn('size-full rounded-[inherit]', PHONE_TOUCH_REACH_CLASS)}>
        <span className="hidden max-w-full px-[12px] wrap-anywhere [@container(min-width:320px)_and_(min-height:140px)]:line-clamp-6">
          Could not read {path}
        </span>
        <span className="hidden max-w-full truncate [@container(min-height:52px)]:block [@container(min-width:320px)_and_(min-height:140px)]:hidden">
          {fileNameOf(path)}
        </span>
      </UnreadPicture>
    </span>
  ) : (
    <span
      data-slot={`${slot}-loading`}
      className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-[inherit] px-[8px] text-center text-[12px] leading-[16px] text-muted-foreground [container-type:size]">
      <span className="hidden max-w-full wrap-anywhere [@container(min-width:96px)_and_(min-height:24px)]:line-clamp-3">
        Loading {name}…
      </span>
    </span>
  );
}

/**
 * The one box a picture keeps while it loads, when it could not be read and
 * once it is there, so its arrival never moves the text around it: its own
 * where its size was known from the start, with room for one line of words
 * from first to last, else a preview frame. Only a picture
 * that would leave most of that frame empty takes its own size once it is read,
 * and never above the text on screen, which would move.
 */
export function PictureFrame({
  picture,
  path,
  name,
  slot,
  className,
  placeClassName,
  ownSize,
}: {
  picture: RetriedRead<string> &
    Partial<Pick<LocalPictureRead, 'ref' | 'size'>>;
  path: string;
  /** What the picture is called: its caption, else its path. */
  name: string;
  /** `data-slot` of the picture; the other states add their own ending. */
  slot: string;
  /** Classes of the preview frame. */
  className?: string;
  /** Classes of the box a picture of known size waits in, as wide as what `ownSize` draws. */
  placeClassName?: string;
  /** Draws the picture at its own size. */
  ownSize: (url: string, size: PixelSize | null) => React.JSX.Element;
}): React.JSX.Element {
  const { value, ref, size = null } = picture;
  const frame = useRef<HTMLSpanElement | null>(null);
  const setFrame = useLatestCallback(
    (node: HTMLSpanElement | null): void => {
      frame.current = node;
      ref?.(node);
    },
    [ref],
  );
  const [low, setLow] = useState<string | null>(null);
  // Before paint: the picture is never seen in the frame it is about to leave.
  useLayoutEffect(() => {
    if (
      value !== null &&
      frame.current !== null &&
      frame.current.getBoundingClientRect().top >= 0 &&
      drawnLow(value, frame.current)
    ) {
      setLow(value);
    }
  }, [value]);
  if (value !== null && size === null && value === low) {
    return ownSize(value, imageSizeOf(value));
  }
  const wait = (
    <PictureWait picture={picture} path={path} name={name} slot={slot} />
  );
  if (size !== null) {
    const tooLow = lowerThanLine(size);
    const tooNarrow = narrowerThanWords(size);
    return (
      <span
        ref={ref}
        data-slot={value === null ? 'picture-place' : 'picture-box'}
        className={cn(
          'relative block w-fit max-w-full',
          tooLow && 'min-h-[24px]',
          tooNarrow && 'min-w-[64px]',
          placeClassName,
        )}>
        {value === null ? (
          <>
            <span
              inert
              className={cn(
                'block',
                tooLow || tooNarrow ? 'invisible' : '[&_img]:bg-muted',
              )}>
              {ownSize(blankOf(size), size)}
            </span>
            <span
              className={cn(
                'absolute inset-0 rounded-lg',
                (tooLow || tooNarrow) && 'border border-border bg-muted',
              )}>
              {wait}
            </span>
          </>
        ) : (
          ownSize(value, size)
        )}
      </span>
    );
  }
  return (
    <span
      ref={setFrame}
      data-slot="picture-frame"
      className={cn(
        'relative block aspect-[4/3] max-h-96 min-h-16 w-full overflow-hidden rounded-lg border border-border',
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
      ) : (
        wait
      )}
    </span>
  );
}
