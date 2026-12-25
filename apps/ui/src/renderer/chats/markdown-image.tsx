import { useContext } from 'react';

import { ZoomableImage } from '../components/ui/image-viewer';
import { localPathOfHref } from './file-link';
import {
  imageSizeOf,
  LocalImageLoaderContext,
  refusalFor,
} from './local-image-loader';
import { PictureFrame, useLocalPicture } from './local-picture';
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
  const {
    reference,
    inline,
    notPicture,
    refusal: refused,
  } = readReference(written);
  const picture = useLocalPicture(
    refused !== null || inline || reference === '' ? null : reference,
  );
  const refusal = refused ?? picture.refusal;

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
  if (!inline && picture.value === null && load === null) {
    return (
      <span
        data-slot="markdown-image-loading"
        className="my-1 block w-fit text-xs text-muted-foreground">
        {alt || reference}
      </span>
    );
  }
  const ownSize = (url: string): React.JSX.Element => {
    const size = imageSizeOf(url);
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
  };
  if (!inline && (picture.framed || picture.value === null)) {
    return (
      <PictureFrame
        picture={picture}
        path={reference}
        name={alt || reference}
        slot="markdown-image"
        className="my-1"
        ownSize={ownSize}
      />
    );
  }
  return ownSize(inline ? reference : picture.value!);
}
