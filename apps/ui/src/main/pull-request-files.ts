import type { GitChange } from '../shared/contracts';
import { MAX_CHANGES } from './git-changes';
import type { ProviderChanges } from './pull-requests';

export const FILES_PER_PAGE = 100;

export type FilePage =
  | { rows: readonly unknown[] }
  | { failure: Pick<ProviderChanges, 'unavailableReason' | 'access'> };

/** Pull requests whose files are read at once, each its own CLI process and round trip. */
const READS_AT_ONCE = 4;

/** Runs `read` over every item, {@link READS_AT_ONCE} at a time, answers in the items' order. */
export async function readSideBySide<Item, Answer>(
  items: readonly Item[],
  read: (item: Item) => Promise<Answer>,
): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (let at = 0; at < items.length; at += READS_AT_ONCE) {
    answers.push(
      ...(await Promise.all(items.slice(at, at + READS_AT_ONCE).map(read))),
    );
  }
  return answers;
}

export function parseJson(stdout: string): unknown {
  try {
    return JSON.parse(stdout) as unknown;
  } catch {
    return undefined;
  }
}

export function failureSentence(lead: string, said: unknown): string {
  return typeof said === 'string' && said !== ''
    ? `${lead}: ${said.slice(0, 200)}`
    : `${lead}.`;
}

export async function collectFiles(
  readPage: (page: number) => Promise<FilePage>,
  changeOf: (row: unknown) => GitChange | null,
): Promise<ProviderChanges> {
  const changes: GitChange[] = [];
  const listed = (): GitChange[] =>
    changes.sort((a, b) => a.path.localeCompare(b.path)).slice(0, MAX_CHANGES);
  for (let page = 1; ; page += 1) {
    const read = await readPage(page);
    if ('failure' in read) {
      return {
        ...read.failure,
        truncated: changes.length > 0,
        changes: listed(),
      };
    }
    changes.push(...read.rows.flatMap((row) => changeOf(row) ?? []));
    if (read.rows.length < FILES_PER_PAGE || changes.length > MAX_CHANGES) {
      return {
        truncated: changes.length > MAX_CHANGES,
        changes: listed(),
        unavailableReason: null,
      };
    }
  }
}
