import type { GitChange } from '../shared/contracts';
import { MAX_CHANGES } from './git-changes';
import type { ProviderChanges } from './pull-requests';

export const FILES_PER_PAGE = 100;

export type FilePage =
  | { rows: readonly unknown[] }
  | { failure: Pick<ProviderChanges, 'unavailableReason' | 'access'> };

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
