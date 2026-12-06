import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ProcessRegistry } from '../../../agents/services/process-registry';
import { findRipgrep } from './ripgrep';
import {
  grepFiles,
  type GrepQuery,
  listFiles,
  SEARCH_MAX_FILE_BYTES,
  type SearchRun,
} from './search-files';

const made: string[] = [];
afterEach(async () => {
  await Promise.all(
    made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function tree(files: Record<string, string | Buffer>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'fs-search-'));
  made.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

const REPOSITORY: Record<string, string | Buffer> = {
  '.git/HEAD': 'ref: refs/heads/main\n',
  '.git/config': 'needle in git config\n',
  '.gitignore': 'build/\n*.log\n!keep.log\n',
  '.hidden/secret.ts': 'const needle = 1;\n',
  'README.md': 'Needle in the readme\n',
  'keep.log': 'needle kept by a negation\n',
  'debug.log': 'needle ignored\n',
  'build/out.ts': 'needle in build output\n',
  'src/a.ts': 'one\nneedle two\nthree needle\n',
  'src/deep/b.ts': 'needle\r\nwindows line\r\n',
  'src/deep/.gitignore': 'skip.ts\n',
  'src/deep/skip.ts': 'needle skipped\n',
  'src/binary.dat': Buffer.from([110, 101, 101, 100, 108, 101, 0, 1, 2]),
  'big.txt': `needle\n${'x'.repeat(SEARCH_MAX_FILE_BYTES)}\n`,
};

const EXPECTED_FILES = [
  '.gitignore',
  '.hidden/secret.ts',
  'README.md',
  'big.txt',
  'keep.log',
  'src/a.ts',
  'src/binary.dat',
  'src/deep/.gitignore',
  'src/deep/b.ts',
];

let ripgrep: string | null = null;
beforeAll(async () => {
  ripgrep = await findRipgrep();
});

function runs(): { rg: SearchRun; walk: SearchRun } {
  const base = {
    processes: new ProcessRegistry(),
    signal: new AbortController().signal,
  };
  return { rg: { ...base, ripgrep }, walk: { ...base, ripgrep: null } };
}

function query(overrides: Partial<GrepQuery> = {}): GrepQuery {
  return {
    pattern: 'needle',
    ignoreCase: false,
    glob: null,
    maxResults: 100,
    ...overrides,
  };
}

describe('listFiles', () => {
  it('needs ripgrep on PATH to check both ways of listing', () => {
    expect(
      ripgrep,
      'install ripgrep (rg): this spec compares it with the walk',
    ).not.toBeNull();
  });

  it('lists what git would not ignore, hidden files in and .git out, the same through ripgrep and the walk', async () => {
    const root = await tree(REPOSITORY);
    await symlink(join(root, 'src/a.ts'), join(root, 'src/link.ts'));
    const { rg, walk } = runs();

    const [throughRipgrep, walked] = await Promise.all([
      listFiles(root, rg),
      listFiles(root, walk),
    ]);

    expect(walked).toEqual({ files: EXPECTED_FILES, truncated: false });
    expect(throughRipgrep).toEqual(walked);
  });

  it('applies the .gitignore files above a subfolder of the repository', async () => {
    const root = await tree({
      ...REPOSITORY,
      'src/build/gen.ts': 'x\n',
      'src/c.log': 'x\n',
    });
    const { rg, walk } = runs();

    const walked = await listFiles(join(root, 'src'), walk);

    expect(walked.files).toEqual([
      'a.ts',
      'binary.dat',
      'deep/.gitignore',
      'deep/b.ts',
    ]);
    expect(await listFiles(join(root, 'src'), rg)).toEqual(walked);
  });

  it('applies no .gitignore outside a repository, as git does not', async () => {
    const root = await tree({
      '.gitignore': '*.log\n',
      'a.log': 'x\n',
      'b.txt': 'x\n',
    });
    const { rg, walk } = runs();

    const walked = await listFiles(root, walk);

    expect(walked.files).toEqual(['.gitignore', 'a.log', 'b.txt']);
    expect(await listFiles(root, rg)).toEqual(walked);
  });
});

describe('grepFiles', () => {
  it('finds matching lines in path then line order, skipping ignored, binary and oversized files, the same both ways', async () => {
    const root = await tree(REPOSITORY);
    const { rg, walk } = runs();

    const walked = await grepFiles(root, query(), walk);

    expect(walked).toEqual({
      matches: [
        { file: '.hidden/secret.ts', line: 1, text: 'const needle = 1;' },
        { file: 'keep.log', line: 1, text: 'needle kept by a negation' },
        { file: 'src/a.ts', line: 2, text: 'needle two' },
        { file: 'src/a.ts', line: 3, text: 'three needle' },
        { file: 'src/deep/b.ts', line: 1, text: 'needle' },
      ],
      truncated: false,
    });
    expect(await grepFiles(root, query(), rg)).toEqual(walked);
  });

  it('matches a glob without a slash against the file name and one with a slash against the path, ignoring case on request', async () => {
    const root = await tree(REPOSITORY);
    const { rg, walk } = runs();
    for (const asked of [
      query({ glob: '*.ts', ignoreCase: true }),
      query({ glob: 'src/deep/*.ts' }),
      query({ glob: '*.md', ignoreCase: true }),
    ]) {
      const walked = await grepFiles(root, asked, walk);
      expect(walked.matches.length).toBeGreaterThan(0);
      expect(await grepFiles(root, asked, rg)).toEqual(walked);
    }
  });

  it('stops at maxResults and says it did', async () => {
    const root = await tree(REPOSITORY);
    const { rg, walk } = runs();

    const walked = await grepFiles(root, query({ maxResults: 2 }), walk);

    expect(walked.matches).toHaveLength(2);
    expect(walked.truncated).toBe(true);
    expect(await grepFiles(root, query({ maxResults: 2 }), rg)).toEqual(walked);
  });

  it('answers a pattern ripgrep cannot read through the walk', async () => {
    const root = await tree(REPOSITORY);
    const { rg } = runs();

    const found = await grepFiles(
      root,
      query({ pattern: 'needle(?= two)' }),
      rg,
    );

    expect(found.matches).toEqual([
      { file: 'src/a.ts', line: 2, text: 'needle two' },
    ]);
  });

  it('refuses a pattern that is not a regular expression', async () => {
    const root = await tree(REPOSITORY);

    await expect(
      grepFiles(root, query({ pattern: '(' }), runs().walk),
    ).rejects.toThrow('the pattern is not a valid regular expression');
  });
});
