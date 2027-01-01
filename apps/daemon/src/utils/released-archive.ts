import { createHash } from 'node:crypto';

const DOWNLOAD_MS = 5 * 60_000;

/** One published file, held to the bytes it was published with. */
export interface ReleasedArchive {
  url: string;
  bytes: number;
  sha256: string;
}

/** Why a release was not taken: it was not reached, or is another file than the published one. */
export class ReleaseNotTakenError extends Error {
  constructor(readonly why: 'unreachable' | 'other-file') {
    super(why);
  }
}

export async function downloadReleased(
  { url, bytes, sha256 }: ReleasedArchive,
  signal?: AbortSignal,
): Promise<Buffer> {
  const late = AbortSignal.timeout(DOWNLOAD_MS);
  let content: Buffer;
  try {
    const response = await fetch(url, {
      signal: signal === undefined ? late : AbortSignal.any([signal, late]),
    });
    if (!response.ok || response.body === null) {
      throw new Error(`HTTP ${response.status}`);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > bytes) {
        break;
      }
      chunks.push(chunk);
    }
    content = Buffer.concat(chunks);
  } catch {
    throw new ReleaseNotTakenError('unreachable');
  }
  if (createHash('sha256').update(content).digest('hex') !== sha256) {
    throw new ReleaseNotTakenError('other-file');
  }
  return content;
}
