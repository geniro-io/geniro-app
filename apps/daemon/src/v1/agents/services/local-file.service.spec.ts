import { execFileSync } from 'node:child_process';
import type * as Fs from 'node:fs';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FILE_VIEW_HEAD_BYTES, MAX_FILE_VIEW_BYTES } from '../chat.types';
import {
  FILE_VIEW_CONFIRM_TTL_MS,
  LocalFileService,
  textOf,
} from './local-file.service';

const mediaRoots = vi.hoisted(() => ({ system: [] as string[] }));
const opened = vi.hoisted(() => ({ paths: [] as string[] }));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof Fs>();
  return {
    ...actual,
    openSync: (...args: Parameters<typeof actual.openSync>) => {
      opened.paths.push(String(args[0]));
      return actual.openSync(...args);
    },
  };
});

vi.mock('../utils/local-media-roots', () => ({
  localMediaRoots: (runFolder: string | null) =>
    runFolder === null
      ? [...mediaRoots.system]
      : [...mediaRoots.system, runFolder],
}));

let home: string;
let inside: string;
let outside: string;

class LocalFileServiceIn extends LocalFileService {
  protected override readonly dataFolder: string;
  protected override readonly credentialFiles = [
    join(home, 'config', 'geniro', 'server.env'),
    join(home, 'config', 'data', 'secrets.json'),
  ];

  constructor(
    dataFolder: string,
    ...rest: ConstructorParameters<typeof LocalFileService>
  ) {
    super(...rest);
    this.dataFolder = dataFolder;
  }
}

let dataFolder: string;

function service(
  run: { cwd: string | null; projectId: string | null } | null = null,
  projectFolder: string | null = null,
): LocalFileService {
  return new LocalFileServiceIn(
    dataFolder,
    { fork: () => ({}) } as never,
    { getById: () => Promise.resolve(run) } as never,
    {
      getById: () =>
        Promise.resolve(
          projectFolder === null ? null : { folder: projectFolder },
        ),
    } as never,
    { named: () => Promise.resolve({ named: [] }) } as never,
  );
}

beforeEach(() => {
  inside = realpathSync(mkdtempSync(join(tmpdir(), 'file-view-in-')));
  outside = realpathSync(mkdtempSync(join(tmpdir(), 'file-view-out-')));
  dataFolder = realpathSync(mkdtempSync(join(tmpdir(), 'file-view-data-')));
  home = realpathSync(mkdtempSync(join(tmpdir(), 'file-view-home-')));
  mediaRoots.system = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  rmSync(inside, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
  rmSync(dataFolder, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

describe('LocalFileService.read — a server’s own credentials', () => {
  const TOKEN = 'synthetic-token-marker';

  describe.each([
    'geniro/server.env',
    'geniro/credentials.json',
    'gh/hosts.yml',
    'gh-elsewhere/hosts.yml',
    'glab-cli/config.yml',
    'glab-elsewhere/config.yml',
    'data/secrets.json',
  ])('%s', (name) => {
    it.each([
      ['its own path', (file: string) => file],
      [
        'a link',
        (file: string) => {
          symlinkSync(file, join(inside, 'notes.md'));
          return join(inside, 'notes.md');
        },
      ],
      [
        'a hard link',
        (file: string) => {
          linkSync(file, join(inside, 'copy.md'));
          return join(inside, 'copy.md');
        },
      ],
    ])(
      'never answers a file with keys of Geniro through %s, with the home folder open and after a confirm',
      (_how, asPath) => {
        vi.stubEnv('XDG_CONFIG_HOME', join(home, 'config'));
        vi.stubEnv('GH_CONFIG_DIR', join(home, 'config', 'gh-elsewhere'));
        vi.stubEnv('GLAB_CONFIG_DIR', join(home, 'config', 'glab-elsewhere'));
        const file = join(home, 'config', name);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, `key=${TOKEN}\n`);
        const path = asPath(file);

        expect(() =>
          service().read('run:a', path, [home, inside], { confirm: 'any' }),
        ).toThrow(
          expect.objectContaining({
            errorCode: 'FILE_GENIRO_OWN_DATA',
            message: expect.not.stringContaining(TOKEN),
          }),
        );
      },
    );
  });

  it('asks before it shows any other file of environment values', () => {
    const file = join(inside, 'prod.env');
    writeFileSync(file, `KEY=${TOKEN}\n`);

    const answer = service().read('run:a', file, [inside]);

    expect(answer).toMatchObject({ state: 'confirm', text: null });
    expect(JSON.stringify(answer)).not.toContain(TOKEN);
  });
});

describe('LocalFileService.read — inside the folders', () => {
  it('answers a text file whole', () => {
    const path = join(inside, 'report.md');
    writeFileSync(path, '# Report\n\nAll green.\n');

    const file = service().read('run:a', path, [inside]);

    expect(file).toMatchObject({
      state: 'text',
      text: '# Report\n\nAll green.\n',
      truncated: false,
      size: 21,
      confirmToken: null,
    });
  });

  it('answers a folder as a folder, with no text', () => {
    expect(service().read('run:a', inside, [inside])).toMatchObject({
      state: 'folder',
      text: null,
    });
  });

  it('calls bytes with a NUL binary and sends no text', () => {
    const path = join(inside, 'shot.bin');
    writeFileSync(path, Buffer.from([0x89, 0x50, 0x00, 0x47]));

    expect(service().read('run:a', path, [inside])).toMatchObject({
      state: 'binary',
      text: null,
    });
  });

  it('calls bytes that are not UTF-8 binary', () => {
    const path = join(inside, 'latin1.txt');
    writeFileSync(path, Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x21]));

    expect(service().read('run:a', path, [inside]).state).toBe('binary');
  });

  it('refuses a missing file as not found', () => {
    expect(() =>
      service().read('run:a', join(inside, 'gone.md'), [inside]),
    ).toThrow(/no file at/);
  });

  it('refuses a relative path', () => {
    expect(() => service().read('run:a', 'report.md', [inside])).toThrow(
      /not an absolute path/,
    );
  });
});

describe('LocalFileService.read — size', () => {
  it('answers only the size of a file past the limit', () => {
    const path = join(inside, 'big.log');
    writeFileSync(path, 'x'.repeat(MAX_FILE_VIEW_BYTES + 1));

    expect(service().read('run:a', path, [inside])).toMatchObject({
      state: 'too-large',
      size: MAX_FILE_VIEW_BYTES + 1,
      text: null,
      limitBytes: MAX_FILE_VIEW_BYTES,
    });
  });

  it('reads the head of a file past the limit when asked, marked truncated', () => {
    const path = join(inside, 'big.log');
    writeFileSync(path, 'line\n'.repeat(MAX_FILE_VIEW_BYTES));

    const file = service().read('run:a', path, [inside], { head: true });

    expect(file.state).toBe('text');
    expect(file.truncated).toBe(true);
    expect(file.text?.length).toBe(FILE_VIEW_HEAD_BYTES);
  });

  it('keeps a head cut inside a character as text', () => {
    const bytes = Buffer.from('aé', 'utf8');
    expect(textOf(bytes.subarray(0, 2), true)).toBe('a');
    expect(textOf(bytes.subarray(0, 2), false)).toBeNull();
  });

  it('reads UTF-16 by its byte order mark, and leaves UTF-32 unread', () => {
    const little = Buffer.from('\ufeffhi é', 'utf16le');
    expect(textOf(little, false)).toBe('hi é');
    expect(textOf(Buffer.from(little).swap16(), false)).toBe('hi é');
    expect(
      textOf(Buffer.from([0xff, 0xfe, 0, 0, 0x68, 0, 0, 0]), false),
    ).toBeNull();
  });
});

describe('LocalFileService.read — confirmation', () => {
  it('asks before reading a file outside the folders, and sends no text', () => {
    const path = join(outside, 'notes.md');
    writeFileSync(path, 'private');

    const file = service().read('run:a', path, [inside]);

    expect(file).toMatchObject({
      state: 'confirm',
      confirmReason: 'outside',
      text: null,
    });
    expect(file.confirmToken).toMatch(/^[0-9a-f]{48}$/);
  });

  it('asks before reading a link inside the folders that leads out', () => {
    const target = join(outside, 'notes.md');
    writeFileSync(target, 'private');
    const link = join(inside, 'notes.md');
    symlinkSync(target, link);

    expect(service().read('run:a', link, [inside]).confirmReason).toBe(
      'outside',
    );
  });

  it('asks before reading a hard link inside the folders', () => {
    const target = join(outside, 'notes.md');
    writeFileSync(target, 'private');
    const link = join(inside, 'notes.md');
    linkSync(target, link);

    expect(service().read('run:a', link, [inside]).confirmReason).toBe(
      'linked',
    );
  });

  it('asks before reading a secret-looking file inside the folders', () => {
    const path = join(inside, '.env');
    writeFileSync(path, 'API_KEY=1');

    expect(service().read('run:a', path, [inside])).toMatchObject({
      state: 'confirm',
      confirmReason: 'sensitive',
      text: null,
    });
  });

  it('reads the file once with the token it gave, and not again', () => {
    const path = join(outside, 'notes.md');
    writeFileSync(path, 'private');
    const files = service();
    const token = files.read('run:a', path, [inside]).confirmToken!;

    expect(
      files.read('run:a', path, [inside], { confirm: token }),
    ).toMatchObject({ state: 'text', text: 'private' });
    expect(files.read('run:a', path, [inside], { confirm: token }).state).toBe(
      'confirm',
    );
  });

  it('keeps the token for the head after answering too large', () => {
    const path = join(outside, 'big.log');
    writeFileSync(path, 'x'.repeat(MAX_FILE_VIEW_BYTES + 1));
    const files = service();
    const token = files.read('run:a', path, [inside]).confirmToken!;

    expect(files.read('run:a', path, [inside], { confirm: token }).state).toBe(
      'too-large',
    );
    expect(
      files.read('run:a', path, [inside], { confirm: token, head: true }).state,
    ).toBe('text');
  });

  it('refuses a token given for another file', () => {
    const first = join(outside, 'a.md');
    const second = join(outside, 'b.md');
    writeFileSync(first, 'a');
    writeFileSync(second, 'b');
    const files = service();
    const token = files.read('run:a', first, [inside]).confirmToken!;

    expect(
      files.read('run:a', second, [inside], { confirm: token }).state,
    ).toBe('confirm');
  });

  it('refuses a token given in another scope', () => {
    const path = join(outside, 'notes.md');
    writeFileSync(path, 'private');
    const files = service();
    const token = files.read('run:a', path, [inside]).confirmToken!;

    expect(files.read('task:b', path, [inside], { confirm: token }).state).toBe(
      'confirm',
    );
  });

  it('refuses a token once the file under that name was replaced', () => {
    const path = join(outside, 'notes.md');
    writeFileSync(path, 'first');
    const files = service();
    const token = files.read('run:a', path, [inside]).confirmToken!;
    const replacement = join(outside, 'other.md');
    writeFileSync(replacement, 'second');
    renameSync(replacement, path);

    expect(files.read('run:a', path, [inside], { confirm: token }).state).toBe(
      'confirm',
    );
  });

  it('refuses a token past its lifetime', () => {
    vi.useFakeTimers();
    const path = join(outside, 'notes.md');
    writeFileSync(path, 'private');
    const files = service();
    const token = files.read('run:a', path, [inside]).confirmToken!;
    vi.advanceTimersByTime(FILE_VIEW_CONFIRM_TTL_MS + 1);

    expect(files.read('run:a', path, [inside], { confirm: token }).state).toBe(
      'confirm',
    );
  });
});

describe('LocalFileService.readForRun', () => {
  it('reads inside the run folder and its project folder without asking', async () => {
    const project = join(outside, 'project');
    mkdirSync(project);
    writeFileSync(join(inside, 'a.md'), 'a');
    writeFileSync(join(project, 'b.md'), 'b');
    const files = service({ cwd: inside, projectId: 'p1' }, project);

    expect((await files.readForRun('r1', join(inside, 'a.md'), {})).state).toBe(
      'text',
    );
    expect(
      (await files.readForRun('r1', join(project, 'b.md'), {})).state,
    ).toBe('text');
  });

  it('asks before reading outside the run folder', async () => {
    writeFileSync(join(outside, 'c.md'), 'c');
    const files = service({ cwd: inside, projectId: null });

    expect(
      (await files.readForRun('r1', join(outside, 'c.md'), {})).state,
    ).toBe('confirm');
  });

  it('refuses a run that does not exist', async () => {
    await expect(
      service(null).readForRun('missing', join(inside, 'a.md'), {}),
    ).rejects.toThrow(/no run/);
  });
});

describe("LocalFileService.read — Geniro's own data folder", () => {
  it('refuses the launch token file outright, with no question to answer', () => {
    const path = join(dataFolder, 'daemon.json');
    writeFileSync(path, '{"token":"launch"}');

    expect(() => service().read('run:a', path, [inside])).toThrow(
      /Geniro's own data folder/,
    );
    expect(() =>
      service().read('run:a', path, [inside], { confirm: 'a'.repeat(48) }),
    ).toThrow(/Geniro's own data folder/);
  });

  it.each([
    [
      'another letter case',
      (path: string) =>
        join(dirname(path).toUpperCase(), basename(path).toUpperCase()),
    ],
    ['the data volume', (path: string) => join('/System/Volumes/Data', path)],
    ['the no-follow prefix', (path: string) => join('/.nofollow', path)],
  ])('never opens the launch token file through %s', (_, spell) => {
    const path = join(dataFolder, 'daemon.json');
    writeFileSync(path, '{"token":"launch"}');

    // A disk without that spelling has no such file, which is a refusal too.
    expect(() => service().read('run:a', spell(path), [inside])).toThrow(
      existsSync(spell(path)) ? /Geniro's own data folder/ : /no file at/,
    );
  });

  it('refuses it even when a thread works in the data folder itself', () => {
    const path = join(dataFolder, 'settings.json');
    writeFileSync(path, '{}');

    expect(() => service().read('run:a', path, [dataFolder])).toThrow(
      /Geniro's own data folder/,
    );
  });

  it('refuses a link inside the folders that leads into the data folder', () => {
    writeFileSync(join(dataFolder, 'daemon.json'), '{"token":"launch"}');
    const link = join(inside, 'handle.json');
    symlinkSync(join(dataFolder, 'daemon.json'), link);

    expect(() => service().read('run:a', link, [inside])).toThrow(
      /Geniro's own data folder/,
    );
  });

  it('reads a card worktree that lives under the data folder', () => {
    const worktree = join(dataFolder, 'worktrees', 'card-1');
    mkdirSync(worktree, { recursive: true });
    const path = join(worktree, 'report.md');
    writeFileSync(path, '# Done');

    expect(service().read('run:a', path, [worktree]).text).toBe('# Done');
  });

  it('reads a chat attachment kept in the data folder, asking first as for any file outside the thread', () => {
    const folder = join(dataFolder, 'attachments', 'run-1');
    mkdirSync(folder, { recursive: true });
    const path = join(folder, 'notes.txt');
    writeFileSync(path, 'pasted');

    expect(service().read('run:a', path, [inside]).confirmReason).toBe(
      'outside',
    );
  });
});

describe("LocalFileService.read — the user's work inside the data folder", () => {
  it("asks before another thread's worktree file, as for any file outside the thread", () => {
    const folder = join(dataFolder, 'worktrees', 'other-card');
    mkdirSync(folder, { recursive: true });
    const path = join(folder, 'a.txt');
    writeFileSync(path, 'work');

    expect(service().read('run:a', path, [inside])).toMatchObject({
      state: 'confirm',
      confirmReason: 'outside',
      text: null,
    });
  });

  it('still refuses the launch token through a link inside the worktrees folder', () => {
    writeFileSync(join(dataFolder, 'daemon.json'), '{"token":"launch"}');
    writeFileSync(join(dataFolder, 'settings.json'), '{}');
    const folder = join(dataFolder, 'worktrees', 'other-card');
    mkdirSync(folder, { recursive: true });
    symlinkSync(join(dataFolder, 'daemon.json'), join(folder, 'handle.json'));
    symlinkSync(join(dataFolder, 'settings.json'), join(folder, 'prefs.json'));

    for (const name of ['handle.json', 'prefs.json']) {
      expect(() =>
        service().read('run:a', join(folder, name), [inside]),
      ).toThrow(/Geniro's own data folder/);
    }
  });

  it("opens the thread's own file asked under another spelling of its folder", () => {
    const aliasParent = realpathSync(
      mkdtempSync(join(tmpdir(), 'file-view-alias-')),
    );
    const alias = join(aliasParent, 'link');
    symlinkSync(inside, alias);
    writeFileSync(join(inside, 'notes.md'), 'mine');

    try {
      expect(
        service().read('run:a', join(alias, 'notes.md'), [inside]),
      ).toMatchObject({ state: 'text', text: 'mine' });
    } finally {
      rmSync(aliasParent, { recursive: true, force: true });
    }
  });
});

describe('LocalFileService.readForRun — the temp folders', () => {
  it('reads a scratch file in the system temp folder without a question', async () => {
    mediaRoots.system = [outside];
    const path = join(outside, 'scratch.log');
    writeFileSync(path, 'scratch');

    const file = await service({ cwd: inside, projectId: null }).readForRun(
      'r1',
      path,
      {},
    );

    expect(file).toMatchObject({ state: 'text', text: 'scratch' });
  });
});

describe('LocalFileService.read — not a regular file', () => {
  it('answers a FIFO as binary without opening it', () => {
    const fifo = join(inside, 'pipe');
    execFileSync('/usr/bin/mkfifo', [fifo]);
    opened.paths = [];

    expect(service().read('run:a', fifo, [inside])).toMatchObject({
      state: 'binary',
      text: null,
      confirmToken: null,
    });
    expect(opened.paths).not.toContain(fifo);
  });
});
