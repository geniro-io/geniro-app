/** Google sign-in pages that wait on a passkey this browser cannot use yet. */
const PASSKEY_CHALLENGES: readonly {
  readonly host: string;
  readonly path: string;
}[] = [{ host: 'accounts.google.com', path: '/v3/signin/challenge/pk' }];

function parseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

export function isPasskeyChallengeUrl(url: string): boolean {
  const parsed = parseUrl(url);
  if (parsed === null || parsed.protocol !== 'https:') {
    return false;
  }
  return PASSKEY_CHALLENGES.some(
    ({ host, path }) =>
      parsed.hostname === host &&
      (parsed.pathname === path || parsed.pathname.startsWith(`${path}/`)),
  );
}
