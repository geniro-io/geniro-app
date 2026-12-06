import { readFile, stat } from 'node:fs/promises';
import { basename, join, matchesGlob } from 'node:path';

import { ScriptCapabilityError } from '../script-capability';
import { ripgrepFiles, type RipgrepRun, ripgrepSearch } from './ripgrep';
import { type FileListing, walkFiles } from './walk-files';

/** How many files one listing walks before it stops and says so. */
export const WALK_MAX_FILES = 100_000;
/** Larger files are skipped by a search, as `rg --max-filesize` skips them. */
export const SEARCH_MAX_FILE_BYTES = 1024 * 1024;
/** The longest matched line a search hands back whole. */
export const MATCH_TEXT_MAX_CHARS = 300;

export interface SearchRun extends RipgrepRun {
  /** `rg` when the daemon's PATH has one; the walk serves otherwise. */
  ripgrep: string | null;
}

export interface GrepQuery {
  pattern: string;
  ignoreCase: boolean;
  /** Which files to search: with a `/` matched against the path, without one against the file name, as `rg --glob` reads it. */
  glob: string | null;
  maxResults: number;
}

export interface GrepMatch {
  file: string;
  line: number;
  text: string;
}

export interface GrepListing {
  matches: GrepMatch[];
  truncated: boolean;
}

/** The files under `base` git would not ignore — through ripgrep when there is one. */
export async function listFiles(
  base: string,
  run: SearchRun,
): Promise<FileListing> {
  if (run.ripgrep !== null) {
    const listed = await ripgrepFiles(run.ripgrep, base, WALK_MAX_FILES, run);
    if (listed !== null) {
      return listed;
    }
  }
  return walkFiles(base, WALK_MAX_FILES, run.signal);
}

/**
 * `path.matchesGlob`, with a wildcard also matching a hidden file or folder
 * as ripgrep's globs do: the second try hides each leading dot from the matcher.
 */
export function globMatches(path: string, glob: string): boolean {
  return (
    matchesGlob(path, glob) ||
    matchesGlob(path.replace(/(^|\/)\./g, '$1\u0001'), glob)
  );
}

export function grepGlobMatches(file: string, glob: string): boolean {
  return globMatches(glob.includes('/') ? file : basename(file), glob);
}

/** Lines under `base` matching the query, in path then line order. */
export async function grepFiles(
  base: string,
  query: GrepQuery,
  run: SearchRun,
): Promise<GrepListing> {
  if (run.ripgrep !== null) {
    const found = await ripgrepSearch(
      run.ripgrep,
      base,
      { ...query, maxFileBytes: SEARCH_MAX_FILE_BYTES },
      run,
    );
    if (found !== null) {
      const { glob } = query;
      const ordered = found.matches
        .filter((match) => glob === null || grepGlobMatches(match.file, glob))
        .sort(byFileAndLine);
      return {
        matches: ordered.slice(0, query.maxResults).map(shortened),
        truncated: found.cut || ordered.length > query.maxResults,
      };
    }
  }
  return walkGrep(base, compiled(query), query, run);
}

function compiled(query: GrepQuery): RegExp {
  try {
    return new RegExp(query.pattern, query.ignoreCase ? 'iu' : 'u');
  } catch (err) {
    throw new ScriptCapabilityError(
      `the pattern is not a valid regular expression: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function walkGrep(
  base: string,
  regex: RegExp,
  query: GrepQuery,
  run: SearchRun,
): Promise<GrepListing> {
  const listing = await walkFiles(base, WALK_MAX_FILES, run.signal);
  const matches: GrepMatch[] = [];
  for (const file of listing.files) {
    if (query.glob !== null && !grepGlobMatches(file, query.glob)) {
      continue;
    }
    if (run.signal.aborted) {
      throw new ScriptCapabilityError('the script was stopped');
    }
    const full = await linesMatching(
      join(base, file),
      file,
      regex,
      query.maxResults - matches.length + 1,
    );
    matches.push(...full);
    if (matches.length > query.maxResults) {
      return { matches: matches.slice(0, query.maxResults), truncated: true };
    }
  }
  return { matches, truncated: listing.truncated };
}

/** Lines of one file matching the query, the file named `file` in each match. */
export async function grepFile(
  path: string,
  file: string,
  query: GrepQuery,
): Promise<GrepListing> {
  const found = await linesMatching(
    path,
    file,
    compiled(query),
    query.maxResults + 1,
  );
  return {
    matches: found.slice(0, query.maxResults),
    truncated: found.length > query.maxResults,
  };
}

/** Up to `limit` matching lines of a text file small enough to search; none of a larger or binary one. */
async function linesMatching(
  path: string,
  file: string,
  regex: RegExp,
  limit: number,
): Promise<GrepMatch[]> {
  const size = await stat(path).then(
    (found) => found.size,
    () => null,
  );
  if (size === null || size > SEARCH_MAX_FILE_BYTES) {
    return [];
  }
  const bytes = await readFile(path).catch(() => null);
  if (bytes === null || bytes.includes(0)) {
    return [];
  }
  const lines = bytes.toString('utf8').split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  const matches: GrepMatch[] = [];
  for (const [at, line] of lines.entries()) {
    const text = line.replace(/\r$/, '');
    if (regex.test(text)) {
      matches.push(shortened({ file, line: at + 1, text }));
      if (matches.length === limit) {
        break;
      }
    }
  }
  return matches;
}

function byFileAndLine(a: GrepMatch, b: GrepMatch): number {
  return a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line;
}

function shortened(match: GrepMatch): GrepMatch {
  return match.text.length > MATCH_TEXT_MAX_CHARS
    ? { ...match, text: `${match.text.slice(0, MATCH_TEXT_MAX_CHARS)}…` }
    : match;
}
