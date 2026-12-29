const MAX_CHARS = 8_000;

/**
 * The page a machine says its CLI wants opened, once it is the vendor's own:
 * this Mac opens it in front of the user, and the machine may say anything.
 */
export function vendorPage(page: string, hosts: readonly string[]): string {
  const url =
    page.length <= MAX_CHARS && URL.canParse(page) ? new URL(page) : null;
  if (
    url?.protocol !== 'https:' ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== '' ||
    !hosts.includes(url.hostname)
  ) {
    throw new Error(
      'The server asked to open a page that is not of this sign-in, so nothing was opened.',
    );
  }
  return url.href;
}
