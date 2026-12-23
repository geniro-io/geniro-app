import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CURSOR_AGENT_DESCRIPTOR } from './cursor-agent';

// The daemon runs the same cases against its own copy of these checks.
const CASES = JSON.parse(
  readFileSync(
    join(
      __dirname,
      '../../../../daemon/src/v1/agents/adapters/cursor-acp/__tests__/grok-switch-cases.json',
    ),
    'utf8',
  ),
) as {
  binaries: { file: string; grok: boolean }[];
  records: { record: string | null; switched: boolean }[];
  configDirs: { env: string; recordDir: string }[];
};

describe('how main tells Grok’s cursor-agent from Cursor’s (twin of the daemon)', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cursor-agent-spec-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const switched = (env: NodeJS.ProcessEnv): boolean =>
    CURSOR_AGENT_DESCRIPTOR.foreignNotice!(env) !== null;

  it.each(CASES.binaries)(
    'reads a cursor-agent linked to $file as another program: $grok',
    ({ file, grok }) => {
      writeFileSync(join(dir, file), '');
      mkdirSync(join(dir, 'link'));
      symlinkSync(join(dir, file), join(dir, 'link', 'cursor-agent'));

      expect(
        CURSOR_AGENT_DESCRIPTOR.isForeignBinary!(
          join(dir, 'link', 'cursor-agent'),
        ),
      ).toBe(grok);
    },
  );

  it.each(CASES.records)(
    'reads the switch record $record as switched: $switched',
    ({ record, switched: expected }) => {
      if (record !== null) {
        writeFileSync(join(dir, 'grok-switch.json'), record);
      }

      expect(switched({ CURSOR_CONFIG_DIR: dir })).toBe(expected);
    },
  );

  it.each(CASES.configDirs)(
    'finds the record through $env',
    ({ env, recordDir }) => {
      mkdirSync(join(dir, recordDir), { recursive: true });
      writeFileSync(
        join(dir, recordDir, 'grok-switch.json'),
        '{"schema":1,"state":"active"}',
      );

      expect(switched({ HOME: '/nowhere', [env]: dir })).toBe(true);
    },
  );
});
