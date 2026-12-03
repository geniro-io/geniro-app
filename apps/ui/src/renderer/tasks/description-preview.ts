import { plainPreview } from '../chats/brief-text';

const IMAGE_REFERENCE = /!\[[^\]\n]*\]\([^)\n]*\)/g;

/** A task's description as the words its card shows, or null when nothing is left to show. */
export function descriptionPreview(description: string | null): string | null {
  if (description === null) {
    return null;
  }
  const text = plainPreview(description.replace(IMAGE_REFERENCE, ''))
    .replace(/\s+/g, ' ')
    .trim();
  return text === '' ? null : text;
}
