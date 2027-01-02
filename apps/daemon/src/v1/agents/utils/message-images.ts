import type { TurnImage } from '../adapters/adapter.types';
import type { AttachmentWire, SendMessageImage } from '../chat.types';
import type { AttachmentStoreService } from '../services/attachment-store.service';

const shown = ({
  element,
}: Pick<SendMessageImage, 'element'>): Pick<SendMessageImage, 'element'> =>
  element === undefined ? {} : { element };

/** Stores one picture of a message, and keeps with it the element of a page it shows. */
export const storedImage = (
  attachments: Pick<AttachmentStoreService, 'save'>,
  runId: string,
  image: SendMessageImage,
): AttachmentWire => ({
  ...attachments.save(runId, image.mediaType, image.data),
  ...shown(image),
});

/** The same picture as a turn hands it to its CLI. */
export const turnImageOf = (
  attachments: Pick<AttachmentStoreService, 'pathOf'>,
  runId: string,
  attachment: AttachmentWire,
): TurnImage => ({
  path: attachments.pathOf(runId, attachment.id),
  mediaType: attachment.mediaType,
  ...shown(attachment),
});
