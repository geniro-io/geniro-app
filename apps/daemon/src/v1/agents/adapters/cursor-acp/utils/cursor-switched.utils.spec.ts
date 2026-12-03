import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isSwitchedToGrok } from './cursor-switched.utils';

describe('isSwitchedToGrok', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cursor-switched-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('is true for a cursor-agent linked into Grok Build’s agent host (documented shape)', () => {
    const host = join(dir, 'agent-host-2.0.9-macos-aarch64');
    writeFileSync(host, '');
    const link = join(dir, 'cursor-agent');
    symlinkSync(host, link);
    expect(isSwitchedToGrok(link)).toBe(true);
  });

  it('is false for a cursor-agent that is a binary of its own (documented shape)', () => {
    const binary = join(dir, 'cursor-agent');
    writeFileSync(binary, '');
    expect(isSwitchedToGrok(binary)).toBe(false);
  });

  it('is false for a path that does not exist (documented shape)', () => {
    expect(isSwitchedToGrok(join(dir, 'cursor-agent'))).toBe(false);
  });
});
