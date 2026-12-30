export const TEXT_HASH_START = 0x811c9dc5;

/** Takes one more piece of a text; pieces fed in order hash as the whole text does. */
export function feedTextHash(hash: number, text: string): number {
  let next = hash;
  for (let index = 0; index < text.length; index += 1) {
    next ^= text.charCodeAt(index);
    next = Math.imul(next, 0x01000193);
  }
  return next;
}

export function endTextHash(hash: number): string {
  return (hash >>> 0).toString(36);
}

/** FNV-1a: cheap, and it needs no secure context, which a phone's page lacks. */
export function textHash(text: string): string {
  return endTextHash(feedTextHash(TEXT_HASH_START, text));
}
