import { readRunRecords, writeRunRecords } from '../command-center/run-records';
import type { StagedAttachment } from './use-attachments';

const IMAGES_KEY = 'geniro.questionDraftImages';
/** One budget for every unsent draft, so storing them never crowds out a queue. */
const IMAGE_CHARS_KEPT = 2_000_000;

/** A staged picture as it is stored: the preview is the same bytes again, so it is rebuilt on read. */
type StoredImage = Omit<StagedAttachment, 'preview'>;

const isStoredImages = (value: unknown): value is StoredImage[] =>
  Array.isArray(value) &&
  value.every((image: Partial<StoredImage> | null) =>
    [image?.key, image?.mediaType, image?.data].every(
      (field) => typeof field === 'string',
    ),
  );

const staged = (image: StoredImage): StagedAttachment => ({
  ...image,
  preview: `data:${image.mediaType};base64,${image.data}`,
});

const charsOf = (images: readonly StoredImage[]): number =>
  images.reduce((total, image) => total + JSON.stringify(image).length, 0);

export function readDraftImages(key: string): StagedAttachment[] {
  return (readRunRecords(IMAGES_KEY, isStoredImages)[key] ?? []).map(staged);
}

/** Keeps the newest drafts' pictures, up to the budget; the rest come back as lost. */
export function writeDraftImages(
  key: string,
  images: readonly StagedAttachment[],
): void {
  const newestFirst = Object.entries(readRunRecords(IMAGES_KEY, isStoredImages))
    .filter(([id]) => id !== key)
    .reverse();
  if (images.length > 0) {
    newestFirst.unshift([
      key,
      images.map(({ preview: _preview, ...image }) => image),
    ]);
  }
  let left = IMAGE_CHARS_KEPT;
  const kept = newestFirst.filter(([, entry]) => {
    const chars = charsOf(entry);
    if (chars > left) {
      return false;
    }
    left -= chars;
    return true;
  });
  writeRunRecords(IMAGES_KEY, Object.fromEntries(kept.reverse()));
}

export function forgetDraftImages(matches: (key: string) => boolean): void {
  const records = readRunRecords(IMAGES_KEY, isStoredImages);
  if (Object.keys(records).some(matches)) {
    writeRunRecords(
      IMAGES_KEY,
      Object.fromEntries(
        Object.entries(records).filter(([key]) => !matches(key)),
      ),
    );
  }
}
