import { HOST_NAME_META } from '../../shared/machines';

/**
 * The name of the machine this page came from, when it is one running Geniro
 * without a window; null on a Mac and on a phone paired with one. Its gateway
 * writes it into the page, so it stands before the first frame.
 */
const SERVER_NAME =
  typeof document === 'undefined'
    ? null
    : (document
        .querySelector(`meta[name="${HOST_NAME_META}"]`)
        ?.getAttribute('content') ?? null);

export function serverName(): string | null {
  return SERVER_NAME;
}

/**
 * Copy written for a Mac, naming the machine instead where the page is a
 * server's. The build puts it round every such text (`scripts/host-text.ts`).
 */
export function hostText(text: string, name = SERVER_NAME): string {
  return name === null
    ? text
    : text
        .replace(
          /(?:\bthe )?(?:\bmacOS )?\bKeychain\b/g,
          () => `a private file on ${name}`,
        )
        .replace(/\b(?:your|this|the) Mac\b/gi, () => name);
}
