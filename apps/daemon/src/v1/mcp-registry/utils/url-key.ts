import { looksLikeCredential, SECRET_NAME } from './secret-like';

/**
 * Masks every key the path or query of `url` holds, in place: a segment that
 * looks like a credential, and a non-empty query value under a key-like name
 * or looking like a credential. The userinfo is the caller's to judge.
 */
export function maskKeysInUrl(url: URL, mask: string): boolean {
  let changed = false;
  const segments = url.pathname.split('/');
  const maskedSegments = segments.map((segment) =>
    looksLikeCredential(decodedSegment(segment)) ? mask : segment,
  );
  if (maskedSegments.some((segment, index) => segment !== segments[index])) {
    url.pathname = maskedSegments.join('/');
    changed = true;
  }
  for (const [key, value] of [...url.searchParams]) {
    if (value !== '' && (SECRET_NAME.test(key) || looksLikeCredential(value))) {
      url.searchParams.set(key, mask);
      changed = true;
    }
  }
  return changed;
}

export function decodedSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
