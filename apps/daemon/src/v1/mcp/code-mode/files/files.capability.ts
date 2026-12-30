import { createReadStream } from 'node:fs';
import { mkdir, open, readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

import { Injectable } from '@nestjs/common';

import { GeniroToolsModeService } from '../../../agents/services/geniro-tools-mode.service';
import { ProcessRegistry } from '../../../agents/services/process-registry';
import {
  type PreparedScriptCall,
  type ScriptCallScope,
  type ScriptCapability,
  type ScriptCapabilityCaller,
  ScriptCapabilityError,
  type ScriptCapabilityFunction,
} from '../script-capability';
import { SCRIPT_LIMITS } from '../script-sandbox';
import { askedPath, readablePath } from './readable-path';
import { findRipgrep } from './ripgrep';
import { fileRoots } from './scratchpad';
import {
  globMatches,
  grepFile,
  grepFiles,
  listFiles,
  type SearchRun,
} from './search-files';
import {
  BINARY_SNIFF_BYTES,
  replaced,
  textOf,
  writablePath,
  writeWhole,
} from './write-file';

const READ_DEFAULT_LINES = 2000;
const LIST_MAX_ENTRIES = 1000;
const GLOB_MAX_RESULTS = 1000;
const GREP_DEFAULT_RESULTS = 100;
const GREP_MAX_RESULTS = 1000;

const SCRATCHPAD_NOTE =
  'the one folder beside them is the scratchpad your CLI gave this session, when it gave one, by its full path.';

const EDITS_INSTRUCTIONS = `\`fs.edit\` and \`fs.write\` change and create files in the same folders, each held to this chat's approval mode, your CLI's own permission rules and its hooks, as your own edit tools are: a refused one throws, one that needs the user waits on their card. \`fs.edit\` replaces text that occurs exactly once (or every occurrence with \`{all: true}\`), as your own edit tool does. Each file is written whole or not at all; a script that throws midway keeps the changes it already made, and \`execute\`'s answer lists them under \`effects\`.`;

const FILES_INSTRUCTIONS = `\`fs\` reads the files of this chat's folder, and of the other worktrees of its repository this chat has already worked in — read and search many files in one script rather than one tool call each. A relative path is read from the chat's folder; a path outside those folders, or a link leading out of them, throws; ${SCRATCHPAD_NOTE} \`fs.glob\` and \`fs.grep\` skip what the repository's \`.gitignore\` files ignore and its \`.git\` folder. \`fs.read\` is held to your CLI's own read rules and hooks, as your own read tool is: a refused one throws, one they ask about waits on the user's card; no other read waits, unless an ask rule names its path. One script's \`fs\` calls hand back at most ${SCRIPT_LIMITS.readBytes / (1024 * 1024)} MB in all; a call past that throws, so read with \`offset\`/\`limit\` or narrow a search.`;

type Options = Record<string, unknown>;

function pathArg(name: string, value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ScriptCapabilityError(
      `fs.${name} takes a path string as its first argument`,
    );
  }
  return value;
}

function optionsArg(
  name: string,
  value: unknown,
  keys: readonly string[],
): Options {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ScriptCapabilityError(
      `fs.${name}'s options are an object: {${keys.join(', ')}}`,
    );
  }
  const unknown = Object.keys(value).filter((key) => !keys.includes(key));
  if (unknown.length > 0) {
    throw new ScriptCapabilityError(
      `fs.${name} has no option ${unknown.join(', ')}; it takes ${keys.join(', ')}`,
    );
  }
  return value as Options;
}

function countOption(
  name: string,
  options: Options,
  key: string,
  max: number,
): number | undefined {
  const value = options[key];
  if (value === undefined) {
    return undefined;
  }
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > max
  ) {
    throw new ScriptCapabilityError(
      `fs.${name}'s ${key} is a whole number from 1 to ${max}`,
    );
  }
  return value;
}

function stringOption(
  name: string,
  options: Options,
  key: string,
): string | undefined {
  const value = options[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string' || value === '') {
    throw new ScriptCapabilityError(
      `fs.${name}'s ${key} is a non-empty string`,
    );
  }
  return value;
}

function textArg(name: string, what: string, value: unknown): string {
  if (typeof value !== 'string') {
    throw new ScriptCapabilityError(`fs.${name}'s ${what} is a string`);
  }
  return value;
}

/**
 * Where a file change lands, resolved before the policy decides it; refused
 * there, before any card, when it cannot land: outside the chat's folders, a
 * file to edit that does not exist, a folder.
 */
async function landChange(
  path: string,
  scope: ScriptCallScope,
  edits: boolean,
): Promise<string> {
  const { real, exists } = await writablePath(
    path,
    await fileRoots(path, scope),
  );
  if (edits && !exists) {
    throw new ScriptCapabilityError(`${path} does not exist`);
  }
  if (exists && (await stat(real)).isDirectory()) {
    throw new ScriptCapabilityError(`${path} is a folder`);
  }
  return real;
}

/**
 * The change's landing again, right before it writes: refused when the path
 * now leads elsewhere than where the policy and the user decided it would.
 */
async function stillLands(
  path: string,
  scope: ScriptCallScope,
  landed: string | null,
): Promise<{ real: string; exists: boolean }> {
  const now = await writablePath(path, await fileRoots(path, scope));
  if (landed === null || now.real !== landed) {
    throw new ScriptCapabilityError(
      `${path} leads somewhere else than when the change was decided; nothing was written`,
    );
  }
  return now;
}

/** Whether a file's first bytes hold a NUL, as a binary file's do. */
async function looksBinary(path: string): Promise<boolean> {
  const handle = await open(path, 'r');
  try {
    const head = Buffer.alloc(BINARY_SNIFF_BYTES);
    const { bytesRead } = await handle.read(head, 0, BINARY_SNIFF_BYTES, 0);
    return head.subarray(0, bytesRead).includes(0);
  } finally {
    await handle.close();
  }
}

/**
 * The `count` lines from `startLine` and the file's line count, read as a
 * stream so a file of any size costs only its window in memory. A window
 * larger than a whole script's budget is refused as soon as it grows past it.
 */
async function lineWindow(
  path: string,
  startLine: number,
  count: number,
  scope: ScriptCallScope,
): Promise<{ lines: string[]; totalLines: number }> {
  const stream = createReadStream(path, { encoding: 'utf8' });
  const reader = createInterface({ input: stream, crlfDelay: Infinity });
  const lines: string[] = [];
  let totalLines = 0;
  let bytes = 0;
  try {
    for await (const line of reader) {
      totalLines += 1;
      if (totalLines >= startLine && lines.length < count) {
        lines.push(line);
        bytes += Buffer.byteLength(line) + 1;
        if (bytes > SCRIPT_LIMITS.readBytes) {
          scope.charge(bytes);
        }
      }
      if (scope.signal.aborted) {
        throw new ScriptCapabilityError('the script was stopped');
      }
    }
  } finally {
    reader.close();
    stream.destroy();
  }
  return { lines, totalLines };
}

/** Hand the value to the script, counted against its read budget. */
function charged<T>(scope: ScriptCallScope, value: T): T {
  scope.charge(Buffer.byteLength(JSON.stringify(value)));
  return value;
}

async function folderOf(
  path: string,
  scope: ScriptCallScope,
  name: string,
): Promise<string> {
  const real = await readablePath(path, await fileRoots(path, scope));
  if (!(await stat(real)).isDirectory()) {
    throw new ScriptCapabilityError(
      `${path} is a file, not a folder; fs.${name} reads folders`,
    );
  }
  return real;
}

/**
 * The script's `fs` namespace, served by the daemon under the turn's folders
 * (`agents/utils/read-roots.ts`): reading and searching files while its switch,
 * `codeModeBridges.files`, is on, and changing them — each change held to the
 * run's policy like a command (`CodeModeService`) — while
 * `codeModeBridges.edits` is.
 */
@Injectable()
export class FilesCapability implements ScriptCapability {
  readonly namespace = 'fs';
  private readonly reads: ReadonlyMap<string, ScriptCapabilityFunction>;
  private readonly changes: ReadonlyMap<string, ScriptCapabilityFunction>;

  constructor(
    private readonly mode: GeniroToolsModeService,
    private readonly processes: ProcessRegistry,
  ) {
    this.reads = new Map([
      ['read', this.read()],
      ['list', this.list()],
      ['glob', this.glob()],
      ['grep', this.grep()],
    ]);
    this.changes = new Map([
      ['edit', this.edit()],
      ['write', this.write()],
    ]);
  }

  /** The functions the switches give a script started now. */
  get functions(): ReadonlyMap<string, ScriptCapabilityFunction> {
    return this.functionsFor();
  }

  functionsFor(
    caller?: ScriptCapabilityCaller,
  ): ReadonlyMap<string, ScriptCapabilityFunction> {
    const { files, edits } = this.mode.bridgesOf(caller?.runId);
    return new Map([
      ...(files ? this.reads : []),
      ...(edits === true ? this.changes : []),
    ]);
  }

  instructions(caller?: ScriptCapabilityCaller): string {
    const { files, edits } = this.mode.bridgesOf(caller?.runId);
    if (!files) {
      return `\`fs\` changes the files of this chat's folder, and of the other worktrees of its repository this chat has already worked in. A relative path is read from the chat's folder; a path outside those folders, or a link leading out of them, throws; ${SCRATCHPAD_NOTE} ${EDITS_INSTRUCTIONS}`;
    }
    return edits === true
      ? `${FILES_INSTRUCTIONS} ${EDITS_INSTRUCTIONS}`
      : FILES_INSTRUCTIONS;
  }

  offered(caller?: ScriptCapabilityCaller): boolean {
    const { files, edits } = this.mode.bridgesOf(caller?.runId);
    return files || edits === true;
  }

  private async searchRun(scope: ScriptCallScope): Promise<SearchRun> {
    return {
      ripgrep: await findRipgrep(),
      processes: this.processes,
      signal: scope.signal,
    };
  }

  private read(): ScriptCapabilityFunction {
    return {
      signature:
        'fs.read(path: string, options?: {offset?: number; limit?: number}): Promise<{path: string; content: string; startLine: number; endLine: number; totalLines: number; truncated: boolean}>',
      summary: `a text file's lines: \`offset\` is the first line (1-based), \`limit\` how many (${READ_DEFAULT_LINES} when not given); \`truncated\` says lines follow.`,
      description: `Resolves with the lines asked for, joined by newlines, and the real path read. A file of any size is read a window at a time; only the lines handed back count against the script's budget. Throws for a folder (fs.list reads one) or a file that is not text, and when the read is refused — by your CLI's rules or hooks, or the user.`,
      prepare: (args, folder): PreparedScriptCall => {
        const path = pathArg('read', args[0]);
        const options = optionsArg('read', args[1], ['offset', 'limit']);
        const offset = countOption(
          'read',
          options,
          'offset',
          Number.MAX_SAFE_INTEGER,
        );
        const limit = countOption(
          'read',
          options,
          'limit',
          Number.MAX_SAFE_INTEGER,
        );
        let landed: string | null = null;
        return {
          row: {
            name: 'Read',
            input: {
              file_path: askedPath(path, folder),
              ...(offset === undefined ? {} : { offset }),
              ...(limit === undefined ? {} : { limit }),
            },
          },
          action: { class: 'read', path: askedPath(path, folder) },
          land: async (scope) => {
            landed = await readablePath(path, await fileRoots(path, scope));
            return {
              class: 'read',
              path: askedPath(path, folder),
              file: { real: landed, folder },
            };
          },
          run: async (scope) => {
            const real = await readablePath(path, await fileRoots(path, scope));
            if (real !== landed) {
              throw new ScriptCapabilityError(
                `${path} leads somewhere else than when the read was decided`,
              );
            }
            if ((await scope.readDenied())(real)) {
              throw new ScriptCapabilityError(
                `${path} is denied by your CLI's permission rules`,
              );
            }
            if ((await stat(real)).isDirectory()) {
              throw new ScriptCapabilityError(
                `${path} is a folder; fs.list reads a folder`,
              );
            }
            if (await looksBinary(real)) {
              throw new ScriptCapabilityError(`${path} is not a text file`);
            }
            const startLine = offset ?? 1;
            const { lines, totalLines } = await lineWindow(
              real,
              startLine,
              limit ?? READ_DEFAULT_LINES,
              scope,
            );
            const endLine = startLine - 1 + lines.length;
            return charged(scope, {
              path: real,
              content: lines.join('\n'),
              startLine,
              endLine,
              totalLines,
              truncated: endLine < totalLines,
            });
          },
        };
      },
    };
  }

  private list(): ScriptCapabilityFunction {
    return {
      signature:
        "fs.list(path?: string): Promise<{path: string; entries: {name: string; type: 'file' | 'directory' | 'symlink' | 'other'; size: number | null}[]; truncated: boolean}>",
      summary: `a folder's entries, sorted by name, with their type and a file's size in bytes (the chat's folder when not given; at most ${LIST_MAX_ENTRIES}).`,
      description:
        'Lists every entry, ignored and hidden ones included; a symlink is named, never followed.',
      prepare: (args, folder): PreparedScriptCall => {
        const path = args[0] === undefined ? '.' : pathArg('list', args[0]);
        return {
          row: { name: 'LS', input: { path: askedPath(path, folder) } },
          action: { class: 'read', path: askedPath(path, folder) },
          run: async (scope) => {
            const real = await folderOf(path, scope, 'list');
            const denied = await scope.readDenied();
            const all = (await readdir(real, { withFileTypes: true })).filter(
              (entry) => !denied(join(real, entry.name)),
            );
            all.sort((a, b) =>
              a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
            );
            const kept = all.slice(0, LIST_MAX_ENTRIES);
            const entries = await Promise.all(
              kept.map(async (entry) => {
                const type = entry.isSymbolicLink()
                  ? ('symlink' as const)
                  : entry.isDirectory()
                    ? ('directory' as const)
                    : entry.isFile()
                      ? ('file' as const)
                      : ('other' as const);
                const size =
                  type === 'file'
                    ? await stat(join(real, entry.name)).then(
                        (found) => found.size,
                        () => null,
                      )
                    : null;
                return { name: entry.name, type, size };
              }),
            );
            return charged(scope, {
              path: real,
              entries,
              truncated: all.length > kept.length,
            });
          },
        };
      },
    };
  }

  private glob(): ScriptCapabilityFunction {
    return {
      signature:
        'fs.glob(pattern: string, options?: {cwd?: string}): Promise<{cwd: string; files: string[]; truncated: boolean}>',
      summary: `files whose path relative to \`cwd\` (the chat's folder when not given) matches a glob such as \`src/**/*.ts\`, sorted, at most ${GLOB_MAX_RESULTS}.`,
      description:
        'The pattern is matched against the whole relative path, with "/" between folders: "*.ts" matches files in cwd only, "**/*.ts" at any depth.',
      prepare: (args, folder): PreparedScriptCall => {
        const pattern = pathArg('glob', args[0]);
        const options = optionsArg('glob', args[1], ['cwd']);
        const cwd = stringOption('glob', options, 'cwd') ?? '.';
        return {
          row: {
            name: 'Glob',
            input: { pattern, path: askedPath(cwd, folder) },
          },
          action: { class: 'read', path: askedPath(cwd, folder) },
          run: async (scope) => {
            const base = await folderOf(cwd, scope, 'glob');
            const denied = await scope.readDenied();
            const listing = await listFiles(base, await this.searchRun(scope));
            const matching = listing.files.filter(
              (file) => globMatches(file, pattern) && !denied(join(base, file)),
            );
            return charged(scope, {
              cwd: base,
              files: matching.slice(0, GLOB_MAX_RESULTS),
              truncated:
                listing.truncated || matching.length > GLOB_MAX_RESULTS,
            });
          },
        };
      },
    };
  }

  private grep(): ScriptCapabilityFunction {
    return {
      signature:
        'fs.grep(pattern: string, options?: {path?: string; glob?: string; ignoreCase?: boolean; maxResults?: number}): Promise<{path: string; matches: {file: string; line: number; text: string}[]; truncated: boolean}>',
      summary: `lines matching a regular expression under \`path\` (a folder or one file; the chat's folder when not given); \`glob\` picks the files, \`maxResults\` defaults to ${GREP_DEFAULT_RESULTS}.`,
      description: `\`file\` is relative to \`path\`. The pattern is ripgrep's regular expression when the daemon has ripgrep, JavaScript's (Unicode) otherwise; the two agree on ordinary patterns. A \`glob\` without "/" matches the file name ("*.ts"), one with "/" the relative path. Files over 1 MB and files that are not text are skipped; a long line is cut. \`maxResults\` is at most ${GREP_MAX_RESULTS}.`,
      prepare: (args, folder): PreparedScriptCall => {
        const pattern = pathArg('grep', args[0]);
        const options = optionsArg('grep', args[1], [
          'path',
          'glob',
          'ignoreCase',
          'maxResults',
        ]);
        const path = stringOption('grep', options, 'path') ?? '.';
        const glob = stringOption('grep', options, 'glob') ?? null;
        if (
          options.ignoreCase !== undefined &&
          typeof options.ignoreCase !== 'boolean'
        ) {
          throw new ScriptCapabilityError(
            "fs.grep's ignoreCase is true or false",
          );
        }
        const ignoreCase = options.ignoreCase === true;
        const maxResults =
          countOption('grep', options, 'maxResults', GREP_MAX_RESULTS) ??
          GREP_DEFAULT_RESULTS;
        const query = { pattern, ignoreCase, glob, maxResults };
        return {
          row: {
            name: 'Grep',
            input: {
              pattern,
              path: askedPath(path, folder),
              ...(glob === null ? {} : { glob }),
              ...(ignoreCase ? { '-i': true } : {}),
              head_limit: maxResults,
            },
          },
          action: { class: 'read', path: askedPath(path, folder) },
          run: async (scope) => {
            const real = await readablePath(path, await fileRoots(path, scope));
            const denied = await scope.readDenied();
            if ((await stat(real)).isFile()) {
              if (denied(real)) {
                throw new ScriptCapabilityError(
                  `${path} is denied by your CLI's permission rules`,
                );
              }
              const found = await grepFile(real, basename(real), query);
              return charged(scope, { path: dirname(real), ...found });
            }
            const found = await grepFiles(
              real,
              query,
              await this.searchRun(scope),
            );
            return charged(scope, {
              path: real,
              ...found,
              matches: found.matches.filter(
                (match) => !denied(join(real, match.file)),
              ),
            });
          },
        };
      },
    };
  }

  private edit(): ScriptCapabilityFunction {
    return {
      signature:
        'fs.edit(path: string, oldText: string, newText: string, options?: {all?: boolean}): Promise<{path: string; replacements: number}>',
      summary:
        'replaces text in a file: `oldText` must occur exactly once, or pass `{all: true}` to replace every occurrence.',
      description:
        "Matches `oldText` exactly, whitespace and line endings included, as your own edit tool does; give enough of the surrounding text to make it unique. Resolves with the real path changed and how many occurrences were replaced. Throws, changing nothing, when the text is not there (saying so when the file already holds `newText`), occurs more than once without `all`, or the file is not UTF-8 text — and when the change is refused, by the approval mode, your CLI's rules or hooks, or the user.",
      prepare: (args, folder): PreparedScriptCall => {
        const path = pathArg('edit', args[0]);
        const oldText = textArg('edit', 'oldText', args[1]);
        const newText = textArg('edit', 'newText', args[2]);
        const options = optionsArg('edit', args[3], ['all']);
        if (options.all !== undefined && typeof options.all !== 'boolean') {
          throw new ScriptCapabilityError("fs.edit's all is true or false");
        }
        const all = options.all === true;
        if (oldText === '') {
          throw new ScriptCapabilityError(
            'fs.edit needs the text to replace; write a whole file with fs.write',
          );
        }
        if (oldText === newText) {
          throw new ScriptCapabilityError(
            "fs.edit's old and new text are the same",
          );
        }
        const asked = askedPath(path, folder);
        const action = {
          class: 'edit',
          path: asked,
          asked,
          write: false,
          folder,
        } as const;
        let landed: string | null = null;
        return {
          row: {
            name: 'Edit',
            input: {
              file_path: asked,
              old_string: oldText,
              new_string: newText,
              ...(all ? { replace_all: true } : {}),
            },
          },
          action,
          land: async (scope) => {
            landed = await landChange(path, scope, true);
            return { ...action, path: landed };
          },
          run: async (scope) => {
            const { real, exists } = await stillLands(path, scope, landed);
            if (!exists) {
              throw new ScriptCapabilityError(`${path} does not exist`);
            }
            return scope.oneAtATime(real, async () => {
              const found = await stat(real);
              if (found.isDirectory()) {
                throw new ScriptCapabilityError(`${path} is a folder`);
              }
              if (found.size > SCRIPT_LIMITS.writeBytes) {
                throw new ScriptCapabilityError(
                  `${path} is larger than a script may rewrite (${SCRIPT_LIMITS.writeBytes / (1024 * 1024)} MB)`,
                );
              }
              const changed = replaced(
                textOf(await readFile(real), path),
                path,
                oldText,
                newText,
                all,
              );
              scope.chargeWrite(Buffer.byteLength(changed.text));
              await writeWhole(real, changed.text, found.mode & 0o7777);
              scope.changed(real);
              return { path: real, replacements: changed.replacements };
            });
          },
        };
      },
    };
  }

  private write(): ScriptCapabilityFunction {
    return {
      signature:
        'fs.write(path: string, content: string): Promise<{path: string; created: boolean; bytes: number}>',
      summary:
        'writes a whole file, creating it and its missing folders, or replacing what it held.',
      description:
        "Writes `content` as UTF-8 text, whole or not at all; an existing file keeps its permissions. Resolves with the real path, whether the file is new, and the bytes written. Throws when the path is a folder or outside the folders `fs` reaches, and when the write is refused — by the approval mode, your CLI's rules or hooks, or the user. To change part of a file, use fs.edit.",
      prepare: (args, folder): PreparedScriptCall => {
        const path = pathArg('write', args[0]);
        const content = textArg('write', 'content', args[1]);
        if (args.length > 2) {
          throw new ScriptCapabilityError(
            'fs.write takes a path and the content, nothing else',
          );
        }
        const asked = askedPath(path, folder);
        const action = {
          class: 'edit',
          path: asked,
          asked,
          write: true,
          folder,
        } as const;
        let landed: string | null = null;
        return {
          row: { name: 'Write', input: { file_path: asked, content } },
          action,
          land: async (scope) => {
            landed = await landChange(path, scope, false);
            return { ...action, path: landed };
          },
          run: async (scope) => {
            const { real } = await stillLands(path, scope, landed);
            return scope.oneAtATime(real, async () => {
              const found = await stat(real).catch((err: unknown) => {
                if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
                  return null;
                }
                throw err;
              });
              if (found?.isDirectory() === true) {
                throw new ScriptCapabilityError(`${path} is a folder`);
              }
              const bytes = Buffer.byteLength(content);
              scope.chargeWrite(bytes);
              if (found === null) {
                await mkdir(dirname(real), { recursive: true });
              }
              await writeWhole(
                real,
                content,
                found === null ? null : found.mode & 0o7777,
              );
              scope.changed(real);
              return { path: real, created: found === null, bytes };
            });
          },
        };
      },
    };
  }
}
