import type { RepositorySource } from '../shared/machines';
import { defaultRemoteBranch, git } from './git-changes';
import { READ_CONFIG } from './git-safe-config';

/**
 * What a chat on another machine would start from in `dir`: the branch checked
 * out there. Nothing is fetched or pushed.
 */
export async function readRepositorySource(
  dir: string,
): Promise<RepositorySource> {
  return sourceAt(
    dir,
    await read(dir, ['symbolic-ref', '-q', '--short', 'HEAD']),
    'HEAD',
  );
}

/**
 * What a card or a schedule starts from there: the default branch at `origin`,
 * whatever is checked out here. Never a guess: nobody is there to correct it.
 */
export async function readRepositoryBase(
  dir: string,
): Promise<RepositorySource> {
  const found = await defaultRemoteBranch(dir, READ_CONFIG);
  const named =
    found === atOrigin('HEAD')
      ? await read(dir, ['symbolic-ref', '-q', found])
      : found;
  const branch = named?.slice(atOrigin('').length) ?? null;
  return sourceAt(dir, branch, named);
}

async function sourceAt(
  dir: string,
  ref: string | null,
  wanted: string | null,
): Promise<RepositorySource> {
  const [url, folder, missing] = await Promise.all([
    read(dir, ['remote', 'get-url', 'origin']),
    read(dir, ['rev-parse', '--show-prefix']),
    ref === null || wanted === null
      ? null
      : read(dir, ['rev-list', '--count', `${atOrigin(ref)}..${wanted}`]),
  ]);
  return {
    repositoryUrl: withoutLogin(url),
    ref,
    pushed: missing === '0',
    folder: folder?.replace(/\/+$/u, '') ?? '',
  };
}

function atOrigin(branch: string): string {
  return `refs/remotes/origin/${branch}`;
}

async function read(dir: string, args: string[]): Promise<string | null> {
  const said = (await git(dir, args, READ_CONFIG))?.trim();
  return said === undefined || said === '' ? null : said;
}

const BY_SCHEME =
  /^(https?|ssh|git):\/\/(?:([^@/]*)@)?([^/:]+)(:\d+)?\/(.+)$/iu;
const SCP_LIKE = /^([^@/\s:]+)@([^:/\s]+):(?!\/\/)(.+)$/u;

/** A remote another machine can be told. The password some addresses carry is left out; a folder or a file is no address. */
export function withoutLogin(remote: string | null): string | null {
  const [, scheme, login, host, port = '', path] =
    BY_SCHEME.exec(remote ?? '') ?? [];
  if (scheme !== undefined) {
    const user =
      scheme.toLowerCase() === 'ssh' && login !== undefined
        ? `${login.replace(/:.*$/u, '')}@`
        : '';
    return `${scheme.toLowerCase()}://${user}${host}${port}/${path}`;
  }
  return SCP_LIKE.test(remote ?? '') ? remote : null;
}

/** One name for a repository, whichever of its addresses is given. */
export function repositoryKeyOf(remote: string | null): string | null {
  const parts = partsOf(remote);
  return parts === null ? null : `${parts.host}/${parts.path}`.toLowerCase();
}

/** The addresses the same repository answers at: a machine may be let in by one and not by the other. */
export function addressesOf(remote: string): string[] {
  const parts = partsOf(remote);
  return parts === null
    ? [remote]
    : [
        ...new Set([
          remote,
          `https://${parts.host}/${parts.path}.git`,
          `git@${parts.host}:${parts.path}.git`,
        ]),
      ];
}

function partsOf(remote: string | null): { host: string; path: string } | null {
  const byScheme = BY_SCHEME.exec(remote ?? '');
  const scpLike = SCP_LIKE.exec(remote ?? '');
  const host = byScheme?.[3] ?? scpLike?.[2];
  const path = (byScheme?.[5] ?? scpLike?.[3])
    ?.replace(/[?#].*$/u, '')
    .replace(/(?:\.git)?\/*$/u, '')
    .replace(/^\/+/u, '');
  return host === undefined || path === undefined || path === ''
    ? null
    : { host, path };
}
