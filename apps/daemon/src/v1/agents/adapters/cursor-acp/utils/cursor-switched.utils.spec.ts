import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import cases from '../__tests__/grok-switch-cases.json';
import { isSwitchRecorded, runsGrokHost } from './cursor-switched.utils';

// The UI runs the same cases against its own copy: `main/agents/cursor-agent.spec.ts`.
describe('the Grok Build checks', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cursor-switched-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it.each(cases.binaries)(
    'reads a cursor-agent linked to $file as Grok Build: $grok',
    ({ file, grok }) => {
      writeFileSync(join(dir, file), '', { mode: 0o755 });
      const link = join(dir, 'link', 'cursor-agent');
      mkdirSync(join(dir, 'link'));
      symlinkSync(join(dir, file), link);

      expect(runsGrokHost(link)).toBe(grok);
      expect(runsGrokHost('cursor-agent', join(dir, 'link'))).toBe(grok);
    },
  );

  it.each(cases.records)(
    'reads the switch record $record as switched: $switched',
    ({ record, switched }) => {
      if (record !== null) {
        writeFileSync(join(dir, 'grok-switch.json'), record);
      }

      expect(isSwitchRecorded({ CURSOR_CONFIG_DIR: dir })).toBe(switched);
    },
  );

  it.each(cases.configDirs)(
    'finds the record through $env',
    ({ env, recordDir }) => {
      mkdirSync(join(dir, recordDir), { recursive: true });
      writeFileSync(
        join(dir, recordDir, 'grok-switch.json'),
        '{"schema":1,"state":"active"}',
      );

      expect(isSwitchRecorded({ HOME: '/nowhere', [env]: dir })).toBe(true);
    },
  );
});
