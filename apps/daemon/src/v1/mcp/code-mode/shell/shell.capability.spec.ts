import { describe, expect, it } from 'vitest';

import { GeniroToolsModeService } from '../../../agents/services/geniro-tools-mode.service';
import { ProcessRegistry } from '../../../agents/services/process-registry';
import { backgroundsWork, ShellCapability } from './shell.capability';

describe('backgroundsWork', () => {
  it('reads a lone &, nohup, setsid and disown as sending work to the background', () => {
    for (const line of [
      'sleep 30 &',
      'npm run dev & echo started',
      'nohup ./server',
      'setsid ./server',
      './server; disown',
    ]) {
      expect(backgroundsWork(line)).toBe(true);
    }
  });

  it('reads a lone & inside the line a shell, eval or a substitution runs', () => {
    for (const line of [
      'sh -c "sleep 295 &"',
      "bash -c 'sleep 1 & echo started'",
      "zsh -lc 'sleep 1 &'",
      'env sh -c "sleep 1 &"',
      'eval "sleep 1 &"',
      'echo "$(sleep 1 &)"',
    ]) {
      expect([line, backgroundsWork(line)]).toEqual([line, true]);
    }
    expect(backgroundsWork("sh -c 'make && make test'")).toBe(false);
    expect(backgroundsWork('bash -c \'echo "&"\'')).toBe(false);
  });

  it('leaves && , redirections and quoted text alone', () => {
    for (const line of [
      'make && make test',
      'cmd 2>&1',
      'cmd &> out.log',
      "echo 'a & b'",
      'grep -n "nohup" notes.md',
    ]) {
      expect(backgroundsWork(line)).toBe(false);
    }
  });
});

