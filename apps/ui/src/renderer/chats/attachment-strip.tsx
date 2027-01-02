import { X } from 'lucide-react';

import { Button } from '../components/ui/button';
import { ZoomableImage } from '../components/ui/image-viewer';
import {
  PHONE_TOUCH_REACH_CLASS,
  TOUCH_REACH_CORNER_CLASS,
} from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import {
  ELEMENT_FRAME_CLASS,
  ELEMENT_PICTURE_CLASS,
  PickedElementCard,
} from './picked-element-card';
import type { StagedAttachment } from './use-attachments';
import { GIVES_ROOM_CLASS } from './use-room-over-keyboard';

/**
 * The staged-image row above the composer textarea: what the next message will
 * carry, with a way to take any of it back. Renders nothing when empty so the
 * composer keeps its normal height until something is pasted.
 */
export function AttachmentStrip({
  attachments,
  onRemove,
  className,
}: {
  attachments: StagedAttachment[];
  /** Absent, the pictures are only shown. */
  onRemove?: (key: string) => void;
  className?: string;
}): React.JSX.Element | null {
  if (attachments.length === 0) {
    return null;
  }
  return (
    <div
      data-gives-room=""
      className={cn(
        'flex flex-wrap gap-2 px-3 pt-3 pointer-coarse:gap-[20px]',
        GIVES_ROOM_CLASS,
        className,
      )}>
      {attachments.map((attachment) =>
        attachment.element !== undefined ? (
          <PickedElementCard
            key={attachment.key}
            element={attachment.element}
            look="composer"
            picture={
              <ZoomableImage
                src={attachment.preview}
                alt={attachment.element.name}
                title={attachment.element.name}
                className={cn(
                  ELEMENT_FRAME_CLASS,
                  ELEMENT_PICTURE_CLASS.composer,
                )}
                imgClassName="size-full object-contain"
              />
            }
            trailing={
              onRemove === undefined ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    '-ml-[4px] size-[24px] shrink-0 text-muted-foreground',
                    PHONE_TOUCH_REACH_CLASS,
                  )}
                  aria-label={`Remove ${attachment.element.number} · ${attachment.element.name}`}
                  title="Remove"
                  onClick={() => onRemove(attachment.key)}>
                  <X className="size-[14px]" />
                </Button>
              )
            }
          />
        ) : (
          <div
            key={attachment.key}
            data-slot="staged-attachment"
            className="group relative size-16">
            {/* Checking WHICH screenshot got pasted is the reason to look, and a
              16px-tall crop cannot answer it — least of all after two pastes
              in a row, where the strip's two squares can look identical. */}
            <ZoomableImage
              src={attachment.preview}
              alt={attachment.name}
              title={attachment.name}
              className="block size-full overflow-hidden rounded-lg border border-border bg-muted"
              imgClassName="size-full object-cover"
            />
            {onRemove === undefined ? null : (
              <button
                type="button"
                aria-label={`Remove ${attachment.name}`}
                onClick={() => onRemove(attachment.key)}
                className={cn(
                  'absolute top-[3px] right-[3px] rounded-md bg-background/80 p-0.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 max-sm:opacity-100 pointer-coarse:opacity-100 is-hover:text-foreground',
                  TOUCH_REACH_CORNER_CLASS,
                )}>
                <X className="size-3.5" />
              </button>
            )}
          </div>
        ),
      )}
    </div>
  );
}
