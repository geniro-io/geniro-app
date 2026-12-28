import type React from 'react';
import { useMemo } from 'react';

import {
  isTrustedImage,
  MarkdownContent,
  type MarkdownImageRenderer,
  trustedImages,
} from '../chats/markdown-content';
import { ZoomableImage } from './ui/image-viewer';
import { useLatestCallback } from './use-latest-callback';

/**
 * A stable release's hand-written note: markdown, with the pictures the build
 * bundled beside it. A picture the bundle did not carry is never fetched; its
 * caption stands in its place.
 */
export function ReleaseNote({
  markdown,
  images,
  className,
}: {
  markdown: string;
  /** The URLs the bundle gave this note's pictures; any other source is refused. */
  images: readonly string[];
  className?: string;
}): React.JSX.Element {
  const trusted = useMemo(() => trustedImages(images), [images]);
  const image = useLatestCallback<MarkdownImageRenderer>(
    ({ src, alt }) =>
      isTrustedImage(trusted, src) ? (
        <ZoomableImage
          src={src}
          alt={alt}
          title={alt}
          className="my-[8px] block max-w-full"
          imgClassName="max-h-[420px] max-w-full rounded-lg border border-border"
          imgSlot="release-note-image"
        />
      ) : (
        <span data-slot="release-note-missing-image" className="text-hint">
          {alt}
        </span>
      ),
    [trusted],
  );
  return (
    <div data-slot="release-note" className={className}>
      <MarkdownContent content={markdown} image={image} trusted={trusted} />
    </div>
  );
}
