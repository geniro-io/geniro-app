import { describe, expect, it } from 'vitest';

import { backgroundsWork } from './shell.capability';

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
