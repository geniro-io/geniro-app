import { daemonAnswerLost, describeDaemonError } from '../daemon-api';

/** TWIN: `TASK_UPLOAD_MAX_BYTES` in `apps/daemon/src/v1/tasks/tasks.types.ts`, which refuses a larger upload. */
export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;

const TOO_LARGE = `a file may be at most ${UPLOAD_MAX_BYTES / 1024 / 1024}MB`;

/** How many files one reason names before it only counts the rest. */
const NAMES_SHOWN = 3;

export function fitsUpload(file: Pick<File, 'size'>): boolean {
  return file.size <= UPLOAD_MAX_BYTES;
}

/** A picked file's own name, off its path on this machine. */
export function fileNameOf(path: string): string {
  return path.split('/').at(-1) || path;
}

/**
 * Attach files one after another, going past the ones that are refused, and
 * answer which those were and why, or null when every one went on.
 *
 * SEQUENTIAL because the daemon caps a card's list: a batch sent in parallel
 * would race past the cap. A daemon that stops answering ends the batch, since
 * every file left would wait out the same silence; the ones not sent are named
 * with it.
 */
export async function attachEach<T>(
  items: readonly T[],
  {
    nameOf,
    refusalOf = () => null,
    attach,
  }: {
    nameOf: (item: T) => string;
    /** Why this item is not sent at all. */
    refusalOf?: (item: T) => string | null;
    attach: (item: T) => Promise<void>;
  },
): Promise<string | null> {
  const refused = new Map<string, string[]>();
  const refuse = (reason: string, names: readonly string[]): void => {
    refused.set(reason, [...(refused.get(reason) ?? []), ...names]);
  };
  for (const [index, item] of items.entries()) {
    const known = refusalOf(item);
    if (known !== null) {
      refuse(known, [nameOf(item)]);
      continue;
    }
    try {
      await attach(item);
    } catch (err: unknown) {
      const reason = describeDaemonError(err);
      if (daemonAnswerLost(err)) {
        refuse(reason, items.slice(index).map(nameOf));
        break;
      }
      refuse(reason, [nameOf(item)]);
    }
  }
  return refused.size === 0
    ? null
    : [...refused]
        .map(([reason, names]) => `${namesLine(names)} (${reason})`)
        .join('; ');
}

export function uploadRefusal(file: Pick<File, 'size'>): string | null {
  return fitsUpload(file) ? null : TOO_LARGE;
}

function namesLine(names: readonly string[]): string {
  const more = names.length - NAMES_SHOWN;
  const shown = names.slice(0, NAMES_SHOWN).join(', ');
  return more > 0 ? `${shown} and ${more} more` : shown;
}
