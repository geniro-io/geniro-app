import { describe, expect, it } from 'vitest';

import {
  formFolder,
  namedPathForms,
  namesAfter,
  namesForm,
} from './named-paths';

/** Whether the folder reading of `form` names it in `text`, as the service checks it. */
function namedThroughFolder(text: string, form: string): boolean {
  const split = formFolder(form);
  if (split === null) {
    throw new Error(`${form} has no folder reading`);
  }
  return namesAfter(text, split.folder).includes(split.name);
}

describe('formFolder', () => {
  it('splits a form at its last separator into its folder and its last segment', () => {
    expect(formFolder('/repo/.claude/worktrees/cw-1')).toEqual({
      folder: '/repo/.claude/worktrees',
      name: 'cw-1',
    });
    expect(formFolder('.claude/worktrees/cw-1')).toEqual({
      folder: '.claude/worktrees',
      name: 'cw-1',
    });
  });

  it('has no folder reading for a form without a folder, with an empty last segment, or whose segment a path boundary ends', () => {
    expect(formFolder('/repo')).toBeNull();
    expect(formFolder('/repo/')).toBeNull();
    expect(formFolder('/repo/my worktree')).toBeNull();
    expect(formFolder('/repo/a\\"b')).toBeNull();
  });
});

describe('namesAfter', () => {
  it('lists each name a path boundary ends right after the folder', () => {
    expect(
      namesAfter(
        'cd /repo/.claude/worktrees/a && cp /repo/.claude/worktrees/b/x "/repo/.claude/worktrees/c"',
        '/repo/.claude/worktrees',
      ),
    ).toEqual(['a', 'b', 'c']);
  });

  it('finds an occurrence that overlaps the one before it', () => {
    expect(namesAfter('/a/a/a/a/b ', '/a/a')).toEqual(['a', 'a', 'b']);
  });

  it('agrees with namesForm for every form of its folder', () => {
    // Each case: the text, the form asked about, and whether the run names it.
    const cases: [text: string, form: string, named: boolean][] = [
      [
        'ls /repo/.claude/worktrees/cw-1 && make',
        '/repo/.claude/worktrees/cw-1',
        true,
      ],
      [
        'cat /repo/.claude/worktrees/cw-1-v2/README.md',
        '/repo/.claude/worktrees/cw-1',
        false,
      ],
      ['cd ./.claude/worktrees/cw-1 && ls', '.claude/worktrees/cw-1', true],
      [
        'ls /elsewhere/.claude/worktrees/cw-1/src',
        '.claude/worktrees/cw-1',
        false,
      ],
      ['xx.claude/worktrees/cw-1/', '.claude/worktrees/cw-1', false],
      [
        'git status\\n.claude/worktrees/cw-1/run.sh',
        '.claude/worktrees/cw-1',
        true,
      ],
      ['ls\\t.claude/worktrees/cw-1/', '.claude/worktrees/cw-1', true],
      ['cd .claude/worktrees/cw-1', '.claude/worktrees/cw-1', false],
      [
        'cat /repo/.claude/worktrees/cw-1/src/a.ts',
        '/repo/.claude/worktrees/cw-1',
        true,
      ],
      ['"/repo/.claude/worktrees/cw-1"', '/repo/.claude/worktrees/cw-1', true],
      ['/a/a/a/a/b ', '/a/a/b', true],
      ['/a/a/a/a/b', '/a/a/b', false],
    ];
    for (const [text, form, named] of cases) {
      expect(namesForm(text, form), form).toBe(named);
      expect(namedThroughFolder(text, form), form).toBe(named);
    }
  });
});

describe('namedPathForms', () => {
  it('gives the folder reading the same forms namesForm checks', () => {
    const forms = namedPathForms('/repo/.claude/worktrees/cw-1', ['/repo']);
    expect(forms.map((form) => formFolder(form))).toEqual([
      { folder: '/repo/.claude/worktrees', name: 'cw-1' },
      { folder: '.claude/worktrees', name: 'cw-1' },
    ]);
  });
});
