import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { GeniroToolsModeService } from '../../../agents/services/geniro-tools-mode.service';
import { ProcessRegistry } from '../../../agents/services/process-registry';
import {
  type ScriptCallScope,
  ScriptCapabilityError,
  type ScriptCapabilityFunction,
} from '../script-capability';
import { FilesCapability } from './files.capability';

const MIB = 1024 * 1024;
const BUDGET_BYTES = 8 * MIB;
const LIST_MAX_ENTRIES = 1000;
const GLOB_MAX_RESULTS = 1000;

const NOTES_LINES = [
  'line 1',
  'line 2',
  'line 3',
  'line 4 with Needle',
  'line 5',
  'line 6',
];

const TREE: Record<string, string | Buffer> = {
  'notes.txt': NOTES_LINES.join('\n'),
  'bin.dat': Buffer.from([0x50, 0x4e, 0x47, 0x00, 0x01]),
  'src/a.ts': 'export const a = 1;\n',
  'src/deep/b.ts': 'export const b = 2;\n',
  '.github/ci.yml': 'name: needle\n',
  '.eslintrc.json': '{ "root": true }\n',
};

const made: string[] = [];

afterEach(async () => {
  await Promise.all(
    made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function makeDir(prefix: string): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  made.push(dir);
  return dir;
}

async function writeTree(
  dir: string,
  files: Record<string, string | Buffer>,
): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([rel, content]) => {
      const full = join(dir, rel);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, content);
    }),
  );
}

interface Harness {
  capability: FilesCapability;
  root: string;
  scope: ScriptCallScope;
  charge: ReturnType<typeof vi.fn<(bytes: number) => void>>;
}

async function harness(
  extra: Record<string, string | Buffer> = {},
): Promise<Harness> {
  const root = await makeDir('files-capability-');
  await writeTree(root, { ...TREE, ...extra });
  const modes = new GeniroToolsModeService();
  modes.set('code', { files: true, shell: false });
  const charge = vi.fn<(bytes: number) => void>();
  const scope: ScriptCallScope = {
    roots: () => Promise.resolve([root]),
    scratchpad: () => Promise.resolve(null),
    signal: new AbortController().signal,
    charge,
    runId: 'run-1',
    caller: 'agent',
    readDenied: () => Promise.resolve(() => false),
    chargeWrite: () => undefined,
    changed: () => undefined,
    mcpSession: () => undefined,
    oneAtATime: (_key, work) => work(),
  };
  return {
    capability: new FilesCapability(modes, new ProcessRegistry()),
    root,
    scope,
    charge,
  };
}

function functionNamed(
  capability: FilesCapability,
  name: string,
): ScriptCapabilityFunction {
  const found = capability.functions.get(name);
  if (found === undefined) {
    throw new Error(`no fs.${name} on FilesCapability`);
  }
  return found;
}

async function answer(
  h: Harness,
  name: string,
  args: unknown[],
): Promise<unknown> {
  const prepared = functionNamed(h.capability, name).prepare(args, h.root);
  await prepared.land?.(h.scope);
  return prepared.run(h.scope);
}

async function refusalOf(
  h: Harness,
  name: string,
  args: unknown[],
): Promise<string> {
  try {
    await answer(h, name, args);
  } catch (err) {
    expect(err).toBeInstanceOf(ScriptCapabilityError);
    return (err as ScriptCapabilityError).message;
  }
  throw new Error(`fs.${name} was not refused`);
}

function rowOf(h: Harness, name: string, args: unknown[]) {
  return functionNamed(h.capability, name).prepare(args, h.root).row;
}

describe('fs.read', () => {
  it('refuses a folder and a file that is not text, each with its own message', async () => {
    const h = await harness();

    expect(await refusalOf(h, 'read', ['src'])).toBe(
      'src is a folder; fs.list reads a folder',
    );
    expect(await refusalOf(h, 'read', ['bin.dat'])).toBe(
      'bin.dat is not a text file',
    );
    expect(h.charge).not.toHaveBeenCalled();
  });

  it('reads a window of a file larger than the whole read budget, charging only the window', async () => {
    const line = `${'a'.repeat(1023)}\n`;
    const lines = Math.ceil((BUDGET_BYTES + MIB) / line.length);
    const h = await harness({ 'big.log': line.repeat(lines) });

    const read = (await answer(h, 'read', [
      'big.log',
      { offset: 1, limit: 3 },
    ])) as { content: string; totalLines: number; truncated: boolean };

    expect(read.content).toBe(Array(3).fill('a'.repeat(1023)).join('\n'));
    expect(read.totalLines).toBe(lines);
    expect(read.truncated).toBe(true);
    expect(h.charge).toHaveBeenCalledTimes(1);
    expect(h.charge.mock.calls[0]?.[0]).toBeLessThan(4 * 1024);
  });

  it('returns the lines from offset for limit lines, and says lines follow', async () => {
    const h = await harness();
    const real = join(h.root, 'notes.txt');

    expect(
      await answer(h, 'read', ['notes.txt', { offset: 2, limit: 3 }]),
    ).toEqual({
      path: real,
      content: NOTES_LINES.slice(1, 4).join('\n'),
      startLine: 2,
      endLine: 4,
      totalLines: 6,
      truncated: true,
    });
  });

  it('answers an empty slice when the offset is past the last line', async () => {
    const h = await harness();

    expect(
      await answer(h, 'read', ['notes.txt', { offset: 10 }]),
    ).toMatchObject({
      content: '',
      startLine: 10,
      totalLines: 6,
      truncated: false,
    });
  });

  it('refuses a path that is not a string, options that are not an object, an unknown option and a limit of 0', async () => {
    const h = await harness();

    expect(await refusalOf(h, 'read', [42])).toBe(
      'fs.read takes a path string as its first argument',
    );
    expect(await refusalOf(h, 'read', ['notes.txt', 'offset'])).toBe(
      "fs.read's options are an object: {offset, limit}",
    );
    expect(await refusalOf(h, 'read', ['notes.txt', ['offset']])).toBe(
      "fs.read's options are an object: {offset, limit}",
    );
    expect(await refusalOf(h, 'read', ['notes.txt', { bogus: 1 }])).toBe(
      'fs.read has no option bogus; it takes offset, limit',
    );
    expect(await refusalOf(h, 'read', ['notes.txt', { limit: 0 }])).toBe(
      "fs.read's limit is a whole number from 1 to 9007199254740991",
    );
  });
});

describe('fs.list, fs.glob and fs.grep — the chat folders', () => {
  it('refuse a folder outside the root, and a symlinked folder inside the root that leads out of it', async () => {
    const h = await harness();
    const outside = await makeDir('files-capability-outside-');
    await writeTree(outside, { 'secret.txt': 'outside\n' });
    await symlink(outside, join(h.root, 'link-out'), 'dir');
    const message = (path: string) =>
      `${path} is outside the folders this chat may read`;

    expect(await refusalOf(h, 'list', [outside])).toBe(message(outside));
    expect(await refusalOf(h, 'list', ['link-out'])).toBe(message('link-out'));
    expect(await refusalOf(h, 'glob', ['*.txt', { cwd: outside }])).toBe(
      message(outside),
    );
    expect(await refusalOf(h, 'glob', ['*.txt', { cwd: 'link-out' }])).toBe(
      message('link-out'),
    );
    expect(await refusalOf(h, 'grep', ['secret', { path: outside }])).toBe(
      message(outside),
    );
    expect(await refusalOf(h, 'grep', ['secret', { path: 'link-out' }])).toBe(
      message('link-out'),
    );
  });

  it('refuse a file where a folder is needed', async () => {
    const h = await harness();

    expect(await refusalOf(h, 'list', ['notes.txt'])).toBe(
      'notes.txt is a file, not a folder; fs.list reads folders',
    );
    expect(await refusalOf(h, 'glob', ['*', { cwd: 'notes.txt' }])).toBe(
      'notes.txt is a file, not a folder; fs.glob reads folders',
    );
  });
});

describe('fs.list and fs.glob — limits', () => {
  it('list keeps the first 1000 entries by name and says it truncated', async () => {
    const files = Object.fromEntries(
      Array.from({ length: LIST_MAX_ENTRIES + 1 }, (_, i) => [
        `many/f${String(i).padStart(4, '0')}.txt`,
        '',
      ]),
    );
    const h = await harness(files);

    const listed = (await answer(h, 'list', ['many'])) as {
      entries: { name: string; type: string; size: number | null }[];
      truncated: boolean;
    };
    expect(listed.truncated).toBe(true);
    expect(listed.entries).toHaveLength(LIST_MAX_ENTRIES);
    expect(listed.entries[0]).toEqual({
      name: 'f0000.txt',
      type: 'file',
      size: 0,
    });
    expect(listed.entries.at(-1)?.name).toBe('f0999.txt');
  });

  it('glob caps its results at 1000 and says it truncated', async () => {
    const files = Object.fromEntries(
      Array.from({ length: GLOB_MAX_RESULTS + 1 }, (_, i) => [
        `many/f${String(i).padStart(4, '0')}.txt`,
        '',
      ]),
    );
    const h = await harness(files);

    const globbed = (await answer(h, 'glob', ['*.txt', { cwd: 'many' }])) as {
      files: string[];
      truncated: boolean;
    };
    expect(globbed.truncated).toBe(true);
    expect(globbed.files).toHaveLength(GLOB_MAX_RESULTS);
    expect(globbed.files[0]).toBe('f0000.txt');
  });
});

describe('fs.glob and fs.grep — hidden files', () => {
  it('match hidden files and folders: **/*.yml finds .github/ci.yml and *.json finds .eslintrc.json', async () => {
    const h = await harness();

    expect(await answer(h, 'glob', ['**/*.yml'])).toEqual({
      cwd: h.root,
      files: ['.github/ci.yml'],
      truncated: false,
    });
    expect(await answer(h, 'glob', ['*.json'])).toEqual({
      cwd: h.root,
      files: ['.eslintrc.json'],
      truncated: false,
    });
  });

  it('finds a match in .github/ci.yml through a *.yml glob', async () => {
    const h = await harness();

    expect(await answer(h, 'grep', ['needle', { glob: '*.yml' }])).toEqual({
      path: h.root,
      matches: [{ file: '.github/ci.yml', line: 1, text: 'name: needle' }],
      truncated: false,
    });
  });
});

describe('fs.grep — a single file', () => {
  it('answers with the folder of the file as path and the file name on each match', async () => {
    const h = await harness();

    expect(await answer(h, 'grep', ['Needle', { path: 'notes.txt' }])).toEqual({
      path: h.root,
      matches: [{ file: 'notes.txt', line: 4, text: 'line 4 with Needle' }],
      truncated: false,
    });
  });
});

describe('script rows', () => {
  it('names each function as the CLI names its own tool, with the input it sends', async () => {
    const h = await harness();
    const sub = join(h.root, 'src');

    expect(rowOf(h, 'read', ['notes.txt'])).toEqual({
      name: 'Read',
      input: { file_path: join(h.root, 'notes.txt') },
    });
    expect(rowOf(h, 'read', ['notes.txt', { offset: 2, limit: 3 }])).toEqual({
      name: 'Read',
      input: { file_path: join(h.root, 'notes.txt'), offset: 2, limit: 3 },
    });
    expect(rowOf(h, 'list', [])).toEqual({
      name: 'LS',
      input: { path: h.root },
    });
    expect(rowOf(h, 'list', ['src'])).toEqual({
      name: 'LS',
      input: { path: sub },
    });
    expect(rowOf(h, 'glob', ['**/*.ts'])).toEqual({
      name: 'Glob',
      input: { pattern: '**/*.ts', path: h.root },
    });
    expect(rowOf(h, 'glob', ['**/*.ts', { cwd: 'src' }])).toEqual({
      name: 'Glob',
      input: { pattern: '**/*.ts', path: sub },
    });
    expect(rowOf(h, 'grep', ['needle'])).toEqual({
      name: 'Grep',
      input: { pattern: 'needle', path: h.root, head_limit: 100 },
    });
    expect(
      rowOf(h, 'grep', [
        'needle',
        { glob: '*.ts', ignoreCase: true, maxResults: 5 },
      ]),
    ).toEqual({
      name: 'Grep',
      input: {
        pattern: 'needle',
        path: h.root,
        glob: '*.ts',
        '-i': true,
        head_limit: 5,
      },
    });
  });
});

describe('script budget', () => {
  it('charges the script the byte length of what each call returns', async () => {
    const h = await harness();
    const values = [
      await answer(h, 'read', ['notes.txt', { limit: 2 }]),
      await answer(h, 'list', ['src']),
      await answer(h, 'glob', ['*.ts', { cwd: 'src' }]),
      await answer(h, 'grep', ['needle', { path: 'notes.txt' }]),
    ];

    expect(h.charge).toHaveBeenCalledTimes(values.length);
    for (const value of values) {
      expect(h.charge).toHaveBeenCalledWith(
        Buffer.byteLength(JSON.stringify(value)),
      );
    }
  });
});
