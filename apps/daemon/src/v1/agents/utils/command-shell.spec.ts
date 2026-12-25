import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  COMMAND_SHELL,
  commandShellLine,
  pickCommandShell,
} from './command-shell';

describe('pickCommandShell', () => {
  it('takes zsh where the Mac has it', () => {
    expect(pickCommandShell(() => true)).toBe('/bin/zsh');
  });

  it('falls back to /bin/sh where there is no zsh', () => {
    expect(pickCommandShell((path) => path !== '/bin/zsh')).toBe('/bin/sh');
  });
});

describe('commandShellLine', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'command-shell-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function run(line: string, home?: string) {
    const result = spawnSync(COMMAND_SHELL, ['-c', commandShellLine(line)], {
      cwd: dir,
      encoding: 'utf8',
      env: { PATH: '/usr/bin:/bin', HOME: home ?? dir },
    });
    return [result.stdout, result.stderr, result.status];
  }

  it('adds nothing under /bin/sh', () => {
    expect(commandShellLine('ls *.log', '/bin/sh')).toBe('ls *.log');
  });

  it.each([
    ['for f in none/*.log; do echo "$f"; done; echo on', 'none/*.log\non\n'],
    [
      'echo http://host/?a=1 a[1 [abc; echo on',
      'http://host/?a=1 a[1 [abc\non\n',
    ],
    ['[ a == a ] && echo same; echo on', 'same\non\n'],
    ['touch 1.t 2.t; echo *.t', '1.t 2.t\n'],
    ['x="a b"; for i in $x; do echo "<$i>"; done', '<a>\n<b>\n'],
    ['c="echo one two"; $c', 'one two\n'],
    ['x="a  b"; y=$x; export Z=$x; echo "$x|$y|$Z"', 'a  b|a  b|a  b\n'],
    ['x="a b"; [[ $x == "a b" ]] && echo whole', 'whole\n'],
    ['set -- "a b" c; for i in "$@"; do echo "<$i>"; done', '<a b>\n<c>\n'],
    ['touch "p q.z"; for f in *.z; do echo "<$f>"; done', '<p q.z>\n'],
  ])('reads %s as sh does', (line, stdout) => {
    expect(run(line)).toEqual([stdout, '', 0]);
  });

  it.each(['echo hi > $out', 'echo hi >> $out', 'exec 3> $out; echo hi >&3'])(
    'writes one file, not one per word, for %s with a space in the path',
    (line) => {
      expect(run(`out="a b"; ${line}`)).toEqual(['', '', 0]);
      expect(readdirSync(dir)).toEqual(['a b']);
    },
  );

  it("reads the user's .zshenv by zsh's own rules, whatever it leaves set", () => {
    writeFileSync(
      join(dir, '.zshenv'),
      'words="a b"\nfor i in $words; do export SEEN="$SEEN<$i>"; done\nsetopt nomatch no_sh_word_split\n',
    );
    expect(run('echo "$SEEN"; echo none*.q; printf "<%s>" $words')).toEqual([
      '<a b>\nnone*.q\n<a><b>',
      '',
      0,
    ]);
  });
});
