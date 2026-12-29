import type { CloudSource, CloudSourceReading } from '../shared/contracts';
import { git } from './git-changes';
import { countChangedFiles } from './git-info';
import { READ_CONFIG } from './git-safe-config';

/**
 * What a chat in a cloud would start from in `dir`: the branch checked out
 * there, and what of it would stay on this Mac. Nothing is fetched or pushed.
 */
export async function readCloudSource(
  dir: string,
): Promise<CloudSourceReading> {
  const branch = await read(dir, ['symbolic-ref', '-q', '--short', 'HEAD']);
  const [source, unpushed, dirtyFiles] = await Promise.all([
    sourceAt(dir, branch),
    branch === null
      ? null
      : read(dir, ['rev-list', '--count', `${atOrigin(branch)}..HEAD`]),
    countChangedFiles(dir),
  ]);
  return {
    ...source,
    unpushedCommits: unpushed === null ? 0 : Number(unpushed),
    dirtyFiles,
  };
}

/** What a card or a schedule starts from there: the default branch at `origin`, whatever is checked out here. */
export async function readCloudBase(dir: string): Promise<CloudSource> {
  const head = await read(dir, [
    'symbolic-ref',
    '-q',
    '--short',
    atOrigin('HEAD'),
  ]);
  const named = [head?.slice('origin/'.length), 'main', 'master'];
  for (const branch of named) {
    if (branch !== undefined && (await isAtOrigin(dir, branch))) {
      return sourceAt(dir, branch);
    }
  }
  return sourceAt(dir, null);
}

async function sourceAt(dir: string, ref: string | null): Promise<CloudSource> {
  const [url, pushed] = await Promise.all([
    read(dir, ['remote', 'get-url', 'origin']),
    ref === null ? false : isAtOrigin(dir, ref),
  ]);
  return { repositoryUrl: webAddressOf(url), ref, pushed };
}

function atOrigin(branch: string): string {
  return `refs/remotes/origin/${branch}`;
}

async function isAtOrigin(dir: string, branch: string): Promise<boolean> {
  return (
    (await read(dir, ['rev-parse', '-q', '--verify', atOrigin(branch)])) !==
    null
  );
}

async function read(dir: string, args: string[]): Promise<string | null> {
  const said = (await git(dir, args, READ_CONFIG))?.trim();
  return said === undefined || said === '' ? null : said;
}

/** A remote as its page's address. The login some remotes carry is left out; a folder or a file is no address. */
export function webAddressOf(remote: string | null): string | null {
  const parts =
    /^(?:https?|ssh|git):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/iu.exec(
      remote ?? '',
    ) ?? /^[^@/\s]+@([^:/]+):(.+)$/u.exec(remote ?? '');
  const path = parts?.[2]
    ?.replace(/[?#].*$/u, '')
    .replace(/(?:\.git)?\/*$/u, '');
  return parts?.[1] === undefined || path === undefined || path === ''
    ? null
    : `https://${parts[1].toLowerCase()}/${path}`;
}
