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

describe('ShellCapability — what the agent is told about work a command leaves', () => {
  const shell = new ShellCapability(
    new GeniroToolsModeService(),
    new ProcessRegistry(),
  );

  it('says a detached program is not stopped and servers and daemons go elsewhere, in the namespace text and in sh.run', () => {
    expect(shell.instructions()).toContain(
      'a program that detaches itself (`setsid`, a daemon that forks away) leaves that group, and Geniro does not stop it',
    );
    expect(shell.instructions()).toContain(
      'never start a server, a daemon or a watcher through `sh.run`',
    );
    expect(shell.functions.get('run')?.description).toContain(
      'a program that detaches itself is not stopped, so never start a server or a daemon with it',
    );
  });
});
