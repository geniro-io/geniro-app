/**
 * Hands `text` to the browser as a file download named `name`: how a paired
 * phone saves, since its own browser keeps the file and no panel opens on the Mac.
 */
export function downloadInBrowser(
  name: string,
  text: string,
  type: string,
): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  // Safari reads the blob after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

const DOWNLOAD_URL_LIFETIME_MS = 60_000;
