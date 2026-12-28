import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  changelogModule,
  checkChangelog,
  foldChangelog,
  loadChangelog,
  NOTE_IMAGE_MAX_BYTES,
  releaseBody,
  renderUnreleasedChanges,
  resolveChangeReleases,
  resolveFragmentReleases,
  unreleasedChanges,
} from './changelog';

vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:child_process')>();
  return { ...original, execFileSync: vi.fn(original.execFileSync) };
});

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

const CHANGELOG = `# Changelog

Released history.

## 1.0.0 — 2026-01-01

### Fixed

- First fix
`;

let root: string;

function run(...args: string[]): void {
  execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
}

function commit(message: string, date: string): void {
  run('add', '-A');
  execFileSync(
    'git',
    ['-C', root, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message],
    {
      stdio: 'ignore',
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: `${date}T12:00:00Z`,
        GIT_COMMITTER_DATE: `${date}T12:00:00Z`,
      },
    },
  );
}

function writeFragment(name: string, body: string): void {
  mkdirSync(join(root, 'changelog', 'unreleased'), { recursive: true });
  writeFileSync(join(root, 'changelog', 'unreleased', name), body);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'geniro-changelog-'));
  run('init', '-q');
  run('config', 'user.email', 'test@example.test');
  run('config', 'user.name', 'Test');
  writeFileSync(join(root, 'CHANGELOG.md'), CHANGELOG);
  commit('chore: start', '2026-01-01');
  run('tag', 'v1.0.0');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('resolveFragmentReleases', () => {
  it('files a fragment under the lowest release tag containing the commit that added it', () => {
    writeFragment(
      'search.md',
      '### New\n\n- Search the changelog\n\n  Find any change by its words.\n',
    );
    commit('feat: search', '2026-02-03');
    run('tag', 'v1.2.0-rc1');
    run('tag', 'v1.2.0');
    run('tag', 'v1.10.0');

    const resolved = resolveFragmentReleases(root, [
      'changelog/unreleased/search.md',
    ]);

    expect(resolved.get('changelog/unreleased/search.md')).toEqual({
      version: '1.2.0',
      date: '2026-02-03',
    });
  });

  it('leaves a committed but untagged fragment, and an uncommitted one, unreleased', () => {
    writeFragment('tagged-later.md', '### Fixed\n\n- Later\n');
    commit('fix: later', '2026-02-04');
    writeFragment('local.md', '### Fixed\n\n- Local\n');

    const resolved = resolveFragmentReleases(root, [
      'changelog/unreleased/tagged-later.md',
      'changelog/unreleased/local.md',
    ]);

    expect(resolved.get('changelog/unreleased/tagged-later.md')).toBeNull();
    expect(resolved.get('changelog/unreleased/local.md')).toBeNull();
  });

  it('ignores a pre-release tag, so a fragment only an rc carries stays unreleased', () => {
    writeFragment(
      'rc-only.md',
      '### New\n\n- On the rc\n\n  Only an rc carries it.\n',
    );
    commit('feat: rc', '2026-02-05');
    run('tag', 'v1.3.0-rc1');

    const resolved = resolveFragmentReleases(root, [
      'changelog/unreleased/rc-only.md',
    ]);

    expect(resolved.get('changelog/unreleased/rc-only.md')).toBeNull();
  });

  it('files a fragment name reused after a fold by the commit that added it last', () => {
    writeFragment('reused.md', '### Fixed\n\n- Old note\n');
    commit('fix: old', '2026-02-06');
    run('tag', 'v1.1.0');
    rmSync(join(root, 'changelog', 'unreleased', 'reused.md'));
    commit('docs(changelog): fold', '2026-02-07');
    writeFragment('reused.md', '### Fixed\n\n- New note\n');
    commit('fix: new', '2026-02-08');

    const resolved = resolveFragmentReleases(root, [
      'changelog/unreleased/reused.md',
    ]);

    expect(resolved.get('changelog/unreleased/reused.md')).toBeNull();
  });

  it('answers unreleased instead of throwing outside a git repository', () => {
    const plain = mkdtempSync(join(tmpdir(), 'geniro-changelog-plain-'));
    try {
      const resolved = resolveFragmentReleases(plain, [
        'changelog/unreleased/x.md',
      ]);
      expect(resolved.get('changelog/unreleased/x.md')).toBeNull();
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });
});

describe('loadChangelog', () => {
  it('merges released fragments into their version and groups the rest as unreleased', () => {
    writeFragment('a.md', '### Fixed\n\n- Second fix\n');
    commit('fix: second', '2026-03-01');
    run('tag', 'v1.0.1');
    writeFragment(
      'b.md',
      '### New\n\n- Not shipped yet\n\n  Waiting for a release.\n',
    );

    expect(loadChangelog(root)).toEqual([
      {
        version: null,
        date: null,
        sections: [
          {
            kind: 'new',
            entries: [
              {
                text: 'Not shipped yet',
                description: 'Waiting for a release.',
              },
            ],
          },
        ],
      },
      {
        version: '1.0.1',
        date: '2026-03-01',
        sections: [{ kind: 'fixed', entries: [{ text: 'Second fix' }] }],
      },
      {
        version: '1.0.0',
        date: '2026-01-01',
        sections: [{ kind: 'fixed', entries: [{ text: 'First fix' }] }],
      },
    ]);
  });
});

describe('foldChangelog', () => {
  it('moves released fragments into CHANGELOG.md with their descriptions, deletes them and keeps unreleased ones', () => {
    writeFragment(
      'shipped.md',
      '### New\n\n- Shipped feature\n\n  What it does and why\n  it helps.\n',
    );
    writeFragment('faster-start.md', '### Improved\n\n- Faster start\n');
    commit('feat: shipped', '2026-04-01');
    run('tag', 'v1.1.0');
    writeFragment('pending.md', '### Fixed\n\n- Pending fix\n');

    const folded = foldChangelog(root);

    expect(folded.sort()).toEqual([
      'changelog/unreleased/faster-start.md',
      'changelog/unreleased/shipped.md',
    ]);
    expect(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')).toBe(
      `# Changelog

Released history.

## 1.1.0 — 2026-04-01

### New

- Shipped feature

  What it does and why it helps.

### Improved

- Faster start

## 1.0.0 — 2026-01-01

### Fixed

- First fix
`,
    );
    expect(existsSync(join(root, 'changelog/unreleased/shipped.md'))).toBe(
      false,
    );
    expect(existsSync(join(root, 'changelog/unreleased/pending.md'))).toBe(
      true,
    );
  });

  it('changes nothing when run again', () => {
    writeFragment(
      'shipped.md',
      '### New\n\n- Shipped feature\n\n  What it does and why\n  it helps.\n',
    );
    commit('feat: shipped', '2026-04-01');
    run('tag', 'v1.1.0');
    foldChangelog(root);
    const once = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');

    expect(foldChangelog(root)).toEqual([]);
    expect(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')).toBe(once);
  });
});

describe('the repository changelog', () => {
  it('parses CHANGELOG.md and every unreleased fragment', () => {
    const { releases } = checkChangelog(REPO_ROOT);

    expect(releases).toBeGreaterThan(0);
  });
});

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

function writeNote(date: string, body: string, pictures: string[] = []): void {
  const dir = join(root, 'changelog', 'releases', date);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'notes.md'), body);
  for (const picture of pictures) {
    writeFileSync(join(dir, picture), PNG);
  }
}

describe('beta and stable releases', () => {
  it('resolves a fragment to the lowest beta and the lowest stable containing it', () => {
    writeFragment('a.md', '### Fixed\n\n- A fix\n');
    commit('fix: a (#11)', '2026-03-01');
    run('tag', 'v1.0.1-beta.2');
    run('tag', 'v1.0.1-beta.10');
    run('tag', 'v1.0.1');

    expect(
      resolveChangeReleases(root, ['changelog/unreleased/a.md']).get(
        'changelog/unreleased/a.md',
      ),
    ).toEqual({
      beta: { version: '1.0.1-beta.2', date: '2026-03-01' },
      stable: { version: '1.0.1', date: '2026-03-01' },
    });
  });

  it('reads an annotated tag by the commit it names', () => {
    writeFragment('a.md', '### Fixed\n\n- A\n');
    commit('fix: a', '2026-03-01');
    run('-c', 'tag.gpgsign=false', 'tag', '-a', 'v1.1.0', '-m', 'Release');

    expect(
      resolveChangeReleases(root, ['changelog/unreleased/a.md']).get(
        'changelog/unreleased/a.md',
      ),
    ).toEqual({ beta: null, stable: { version: '1.1.0', date: '2026-03-01' } });
  });

  it('passes over a lower tag whose branch does not hold the change', () => {
    run('branch', 'hotfix');
    writeFragment('a.md', '### Fixed\n\n- A\n');
    commit('fix: a', '2026-03-01');
    run('checkout', '-q', '-b', 'trunk');
    run('checkout', '-q', 'hotfix');
    writeFileSync(join(root, 'urgent.txt'), 'x');
    commit('fix: urgent', '2026-03-02');
    run('tag', 'v1.0.1');
    run('checkout', '-q', 'trunk');
    run('-c', 'commit.gpgsign=false', 'merge', '-q', '--no-edit', 'hotfix');
    run('tag', 'v1.1.0');

    expect(
      resolveChangeReleases(root, ['changelog/unreleased/a.md']).get(
        'changelog/unreleased/a.md',
      )?.stable?.version,
    ).toBe('1.1.0');
  });

  it('starts no more git processes for more fragments', () => {
    const processes = (): number => {
      vi.mocked(execFileSync).mockClear();
      loadChangelog(root);
      return vi.mocked(execFileSync).mock.calls.length;
    };
    writeFragment('a.md', '### Fixed\n\n- A\n');
    commit('fix: a', '2026-03-01');
    run('tag', 'v1.1.0');
    const forOne = processes();
    for (const [index, name] of ['b', 'c', 'd'].entries()) {
      writeFragment(`${name}.md`, `### Fixed\n\n- ${name}\n`);
      commit(`fix: ${name}`, '2026-03-02');
      run('tag', `v1.${index + 2}.0`);
    }

    expect(processes()).toBe(forOne);
  });

  it('files a change only a beta carries under that beta, marked as a pre-release', () => {
    writeFragment('b.md', '### Improved\n\n- Faster\n');
    commit('feat: b (#12)', '2026-03-02');
    run('tag', 'v1.1.0-beta.1');

    const beta = loadChangelog(root).find((r) => r.version === '1.1.0-beta.1');

    expect(beta).toMatchObject({
      prerelease: true,
      sections: [{ kind: 'improved', entries: [{ text: 'Faster' }] }],
    });
  });

  it('lays a note on the stable that carries it, its pictures named by path', () => {
    writeNote('2026-03-03', 'One line.\n\n![The channel row](channel.png)\n', [
      'channel.png',
    ]);
    writeFragment('c.md', '### Fixed\n\n- C\n');
    commit('docs(release): notes (#13)', '2026-03-03');
    run('tag', 'v1.1.0');

    const release = loadChangelog(root).find((r) => r.version === '1.1.0');

    expect(release?.notes).toBe(
      'One line.\n\n![The channel row](changelog/releases/2026-03-03/channel.png)',
    );
    expect(release?.noteImages).toEqual([
      'changelog/releases/2026-03-03/channel.png',
    ]);
  });

  it('keeps a note only a beta carries out of every release, on the unreleased group', () => {
    writeNote('2026-03-04', 'Not out yet.\n');
    commit('docs(release): notes', '2026-03-04');
    run('tag', 'v1.1.0-beta.1');

    const releases = loadChangelog(root);

    expect(releases.find((r) => r.version === null)?.notes).toBe(
      'Not out yet.',
    );
    expect(releases.some((r) => r.version === '1.1.0-beta.1')).toBe(false);
  });

  it('imports each note picture as an asset and builds the note from its URL', () => {
    const module = changelogModule(root, [
      {
        version: '1.1.0',
        date: '2026-03-03',
        sections: [],
        notes: 'Top ![a](changelog/releases/2026-03-03/a.png) end',
        noteImages: ['changelog/releases/2026-03-03/a.png'],
      },
    ]);

    expect(module).toContain(
      `import noteImage0 from ${JSON.stringify(join(root, 'changelog/releases/2026-03-03/a.png'))};`,
    );
    expect(module).toContain(
      '{ notes: ["Top ![a](<", noteImage0, ">", ") end"].join(\'\'), noteImages: [noteImage0] }',
    );
  });
});

describe('release note checks', () => {
  function problemsOf(body: string, pictures: string[] = []): string {
    writeNote('2026-04-01', body, pictures);
    try {
      checkChangelog(root);
      return '';
    } catch (err) {
      return (err as Error).message;
    }
  }

  it('passes a note with a picture beside it', () => {
    expect(problemsOf('Text\n\n![a](a.png)\n', ['a.png'])).toBe('');
  });

  it('refuses a missing picture, a wrong type, a remote or absolute address and raw HTML', () => {
    expect(problemsOf('![a](missing.png)')).toContain('does not exist');
    expect(problemsOf('![a](a.gif)', ['a.gif'])).toContain('must be .png');
    expect(problemsOf('![a](https://example.test/a.png)')).toContain(
      'not a remote or absolute address',
    );
    expect(problemsOf('![a](/tmp/a.png)')).toContain(
      'not a remote or absolute address',
    );
    expect(problemsOf('![a](../a.png)')).toContain("note's own folder");
    expect(problemsOf('Hi <img src="a.png">')).toContain('raw HTML');
    expect(problemsOf('   \n')).toContain('the note is empty');
  });

  it('refuses a picture written as a reference, whose address the check cannot read inline', () => {
    expect(
      problemsOf('![g][r]\n\n[r]: https://example.test/x.png\n'),
    ).toContain('write each picture inline');
    expect(problemsOf('![r][]\n\n[r]: https://example.test/x.png\n')).toContain(
      'write each picture inline',
    );
    expect(problemsOf('![r]\n\n[r]: https://example.test/x.png\n')).toContain(
      'write each picture inline',
    );
    expect(
      problemsOf('A [link][r] and ![a](a.png)\n\n[r]: https://example.test\n', [
        'a.png',
      ]),
    ).toBe('');
  });

  it('allows HTML-looking text inside code', () => {
    expect(problemsOf('Use `<details>` freely.\n')).toBe('');
  });

  it('refuses a picture over the size limit', () => {
    writeNote('2026-04-01', '![a](big.png)\n');
    writeFileSync(
      join(root, 'changelog', 'releases', '2026-04-01', 'big.png'),
      Buffer.alloc(NOTE_IMAGE_MAX_BYTES + 1),
    );
    expect(() => checkChangelog(root)).toThrow(/the limit is 500 KB/);
  });
});

describe('changes and release bodies', () => {
  it('lists every change no stable carries yet, by kind, with its pull request', () => {
    writeFragment('d.md', '### New\n\n- Channels\n\n  Pick Beta.\n');
    commit('feat(ui): channels (#21)', '2026-05-01');
    run('tag', 'v1.1.0-beta.1');
    writeFragment('e.md', '### Fixed\n\n- A fix\n');
    commit('fix(ui): fix', '2026-05-02');

    expect(renderUnreleasedChanges(unreleasedChanges(root))).toBe(
      [
        '2 change(s) not in a stable release yet:',
        '',
        '### New (1)',
        '',
        '- Channels — #21, changelog/unreleased/d.md',
        '  Pick Beta.',
        '',
        '### Fixed (1)',
        '',
        '- A fix — changelog/unreleased/e.md',
      ].join('\n'),
    );
  });

  it('writes a beta body from the changes that beta carries first', () => {
    writeFragment('f.md', '### Fixed\n\n- F\n');
    commit('fix: f', '2026-05-03');
    run('tag', 'v1.0.1-beta.1');
    writeFragment('g.md', '### Fixed\n\n- G\n\n### Internal\n\n- CI\n');
    commit('fix: g', '2026-05-04');
    run('tag', 'v1.0.1-beta.2');

    expect(releaseBody(root, 'v1.0.1-beta.2')).toBe(
      'Beta 1.0.1-beta.2. Changes in this beta:\n\n### Fixed\n\n- G\n',
    );
  });

  it('writes a stable body as the note, pictures at the tag, then every change folded by kind', () => {
    writeNote('2026-05-05', 'Summary.\n\n![Row](row.png)\n', ['row.png']);
    writeFragment('h.md', '### New\n\n- H\n\n  What H is.\n');
    commit('docs(release): notes', '2026-05-05');
    run('tag', 'v1.1.0');

    expect(releaseBody(root, 'v1.1.0')).toBe(
      [
        'Summary.',
        '',
        '![Row](https://raw.githubusercontent.com/geniro-io/geniro-app/v1.1.0/changelog/releases/2026-05-05/row.png)',
        '',
        '## All changes in 1.1.0',
        '',
        '<details><summary>New (1)</summary>',
        '',
        '- H',
        '',
        '  What H is.',
        '',
        '</details>',
        '',
      ].join('\n'),
    );
  });

  it('refuses a tag that is neither a stable nor a beta', () => {
    expect(() => releaseBody(root, 'v1.0.0-rc1')).toThrow(/is not a vX.Y.Z/);
  });
});
