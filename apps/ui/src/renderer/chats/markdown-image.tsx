import { useContext } from 'react';

import { Button } from '../components/ui/button';
import { ZoomableImage } from '../components/ui/image-viewer';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useRetriedRead } from '../components/use-retried-read';
import { localPathOfHref } from './file-link';
import {
  imageSizeOf,
  KnownImageContext,
  LocalImageLoaderContext,
  refusalFor,
} from './local-image-loader';
import { localPathOf, namesPicture } from './markdown-paths';
import { TranscriptLink } from './transcript-link';

/**
 * One image an agent referenced from its own markdown.
 *
 * The reported defect was "i dont see images", and the reason was two
 * independent walls. The renderer's CSP is `img-src 'self' data:`, so a
 * `file:` source is refused outright; and a bare relative reference —
 * `![](a.png)`, one of the two forms measured in the author's own history —
 * resolves against the app's own origin, which has nothing to do with the
 * folder the agent was working in. Both are answered the same way the pasted
 * attachments already are: fetch the bytes over the token-gated daemon route
 * and hand the tag a `data:` URL.
 *
 * A failure shows the REFERENCE, not a broken-image box. "geniro could not read
 * /tmp/shots/x.png" is a fact the user can act on; a grey placeholder is the
 * bug being reported again.
 */
export function MarkdownImage({
  src,
  alt,
}: {
  src?: string | Blob;
  alt?: string;
}): React.JSX.Element {
  // `src` is typed loosely by the markdown renderer's HTML props; only a string
  // is a reference we can do anything with.
  const written = typeof src === 'string' ? src.trim() : '';
  // Keyed: React reuses this element for another text's picture in the same place.
  return <PictureOf key={written} written={written} alt={alt} />;
}

function readReference(written: string): {
  reference: string;
  inline: boolean;
  notPicture: boolean;
  refusal: string | null;
} {
  const reference = localPathOf(written);
  const schemeRefusal =
    reference === '' ? 'no image source' : refusalFor(reference);
  const inline = reference.startsWith('data:');
  const notPicture =
    schemeRefusal === null && !inline && !namesPicture(reference);
  return {
    reference,
    inline,
    notPicture,
    refusal: schemeRefusal ?? (notPicture ? 'not a picture' : null),
  };
}

/** Whether a caption stands in for a picture's path where no loader reads the file. */
export function captionHidesPath(src: string, alt: string): boolean {
  const { inline, refusal } = readReference(src.trim());
  return alt !== '' && !inline && refusal === null;
}

function PictureOf({
  written,
  alt,
}: {
  written: string;
  alt?: string;
}): React.JSX.Element {
  const load = useContext(LocalImageLoaderContext);
  const { reference, inline, notPicture, refusal } = readReference(written);
  const known = useContext(KnownImageContext);
  const {
    value: resolved,
    failed,
    busy,
    retry,
  } = useRetriedRead({
    id: refusal !== null || inline || reference === '' ? null : reference,
    source: load,
    read: (read, path) => read(path),
    known: (path) => known?.(path)?.url ?? null,
  });

  if (notPicture && localPathOfHref(written) !== null) {
    return (
      <span data-slot="markdown-image-file" className="my-1 block w-fit">
        <TranscriptLink href={written}>{alt || reference}</TranscriptLink>
      </span>
    );
  }
  if (refusal !== null) {
    return (
      <span
        data-slot="markdown-image-unavailable"
        className="my-1 block w-fit rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">
        {alt ? `${alt} — ` : ''}
        {refusal}
        {reference && !reference.startsWith('data:') ? ` (${reference})` : ''}
      </span>
    );
  }
  const url = inline ? reference : resolved;
  const size = url === null ? null : imageSizeOf(url);
  if (url === null && load === null) {
    return (
      <span
        data-slot="markdown-image-loading"
        className="my-1 block w-fit text-xs text-muted-foreground">
        {alt || reference}
      </span>
    );
  }
  if (url === null) {
    // Both states share one cell, so the box keeps its size when a read fails.
    return (
      <span
        data-slot={
          failed ? 'markdown-image-unavailable' : 'markdown-image-loading'
        }
        className="my-1 grid w-fit max-w-full rounded-md border border-border px-2 py-1 text-xs wrap-anywhere text-muted-foreground">
        <span
          aria-hidden={failed || undefined}
          className={cn('col-start-1 row-start-1', failed && 'invisible')}>
          {alt || reference}
        </span>
        <span
          aria-hidden={!failed || undefined}
          className={cn('col-start-1 row-start-1', !failed && 'invisible')}>
          could not read {reference}{' '}
          <Button
            type="button"
            variant="link"
            size="sm"
            reach={false}
            busy={busy}
            onClick={retry}
            className={cn(
              'h-auto px-0 text-xs leading-[inherit] underline underline-offset-2',
              PHONE_TOUCH_REACH_CLASS,
            )}>
            Retry
          </Button>
        </span>
      </span>
    );
  }
  return (
    <ZoomableImage
      imgSlot="markdown-image"
      src={url}
      alt={alt}
      // The reference the agent wrote, not the resolved `data:` URL — a
      // 200KB base64 string is not a caption. `alt` is preferred where the
      // agent supplied one, and the inline case has no path to fall back on.
      title={alt || (inline ? undefined : reference)}
      className="my-1 block w-fit max-w-full"
      imgClassName="h-auto max-h-96 max-w-full rounded-lg border border-border object-contain"
      width={size?.width}
      height={size?.height}
    />
  );
}
