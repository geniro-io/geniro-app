import { createContext, useContext } from 'react';

import { ZoomableImage } from '../components/ui/image-viewer';
import { cn } from '../components/ui/utils';
import { UnreadPicture } from '../components/unread-picture';
import { useNearRead } from '../components/use-near-read';
import type { MessageAttachment } from './attachment-payload';
import {
  ELEMENT_FRAME_CLASS,
  ELEMENT_PICTURE_CLASS,
  PickedElementCard,
} from './picked-element-card';

/** Reads one attachment's base64 bytes back from the daemon. */
export type AttachmentLoader = (
  runId: string,
  attachmentId: string,
) => Promise<string>;

/**
 * How a transcript row reaches the daemon for image bytes.
 *
 * A context rather than a prop: the row shells between `Chats` and a message
 * bubble (`TranscriptEntryView`, `TurnBlock`, `CallBlock`) are all memoized on
 * referentially stable props, and threading a loader through every one of them
 * would both bloat their signatures and defeat that memoization. Null outside a
 * provider — a bubble then renders its images as unavailable rather than
 * throwing.
 */
export const AttachmentLoaderContext = createContext<AttachmentLoader | null>(
  null,
);

function Thumbnail({
  runId,
  attachment,
}: {
  runId: string;
  attachment: MessageAttachment;
}): React.JSX.Element {
  const { element } = attachment;
  const load = useContext(AttachmentLoaderContext);
  // A `data:` URL, not a plain `src`: an `<img>` cannot send the daemon's token.
  const {
    value: src,
    failed,
    busy,
    retry,
    ref,
  } = useNearRead({
    id: `${runId}\n${attachment.id}`,
    source: load,
    read: async (read) =>
      `data:${attachment.mediaType};base64,${await read(runId, attachment.id)}`,
  });
  if (!load) {
    return (
      <span className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">
        image unavailable
      </span>
    );
  }
  if (failed) {
    return (
      <UnreadPicture
        what="The attached picture"
        busy={busy}
        onRetry={retry}
        className={
          element === undefined
            ? 'size-14 rounded-lg'
            : cn('shrink-0 rounded-[6px]', ELEMENT_PICTURE_CLASS.message)
        }
      />
    );
  }
  return (
    <span
      ref={ref}
      data-slot="message-attachment"
      className={
        element === undefined
          ? 'block size-14 overflow-hidden rounded-lg border border-border bg-muted'
          : cn(ELEMENT_FRAME_CLASS, ELEMENT_PICTURE_CLASS.message)
      }>
      {src ? (
        // The thumbnail is an `object-cover` square, so a pasted screenshot —
        // the overwhelmingly common case — is cropped to its middle third and
        // the transcript holds the only copy of it. Pressing it is how the
        // whole picture is seen; nothing else in the app can show it.
        <ZoomableImage
          src={src}
          alt={element?.name ?? 'Attached image'}
          title={element?.name ?? 'Attached image'}
          className="block size-full"
          imgClassName={cn(
            'size-full',
            element === undefined ? 'object-cover' : 'object-contain',
          )}
        />
      ) : null}
    </span>
  );
}

/** The image row inside a user message bubble. */
export function MessageAttachments({
  runId,
  attachments,
}: {
  runId: string;
  attachments: MessageAttachment[];
}): React.JSX.Element | null {
  if (attachments.length === 0) {
    return null;
  }
  return (
    <div className="mb-[4px] flex flex-wrap gap-2">
      {attachments.map((attachment) => {
        const picture = (
          <Thumbnail
            key={attachment.id}
            runId={runId}
            attachment={attachment}
          />
        );
        return attachment.element === undefined ? (
          picture
        ) : (
          <PickedElementCard
            key={attachment.id}
            element={attachment.element}
            look="message"
            picture={picture}
          />
        );
      })}
    </div>
  );
}
