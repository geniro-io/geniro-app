import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  absentAgentBinary,
  CLI_PATHS_ENV,
  registerForeignBinaryCheck,
  resolveAgentBinary,
} from './agent-binary';

describe('resolveAgentBinary', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'agent-binary-pinned-'));
    vi.stubEnv('PATH', join(root, 'path'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  function program(path: string, mode = 0o755): string {
    const at = join(root, path);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, '');
    chmodSync(at, mode);
    return at;
  }

  it('falls back to the bare binary name when no override is set', () => {
    vi.stubEnv(CLI_PATHS_ENV, '');
    expect(resolveAgentBinary('claude')).toBe('claude');
    expect(resolveAgentBinary('cursor-agent')).toBe('cursor-agent');
  });

  it('returns the per-kind override path when set', () => {
    vi.stubEnv(
      CLI_PATHS_ENV,
      JSON.stringify({
        claude: '/opt/tools/claude',
        'cursor-agent': '/opt/tools/cursor-agent',
      }),
    );
    expect(resolveAgentBinary('claude')).toBe('/opt/tools/claude');
    expect(resolveAgentBinary('cursor-agent')).toBe('/opt/tools/cursor-agent');
  });

  it('never crosses overrides between kinds and ignores blank values', () => {
    vi.stubEnv(
      CLI_PATHS_ENV,
      JSON.stringify({ claude: '/opt/tools/claude', 'cursor-agent': '   ' }),
    );
    expect(resolveAgentBinary('cursor-agent')).toBe('cursor-agent');
    expect(resolveAgentBinary('claude')).toBe('/opt/tools/claude');
  });

  it('reads a malformed map as no override rather than throwing', () => {
    vi.stubEnv(CLI_PATHS_ENV, '{not json');
    expect(resolveAgentBinary('claude')).toBe('claude');
    vi.stubEnv(CLI_PATHS_ENV, JSON.stringify(['/opt/tools/claude']));
    expect(resolveAgentBinary('claude')).toBe('claude');
    vi.stubEnv(CLI_PATHS_ENV, JSON.stringify({ claude: 42 }));
    expect(resolveAgentBinary('claude')).toBe('claude');
  });

  it('runs the CLI PATH has once the override’s file is gone or no longer runs', () => {
    const moved = program('path/codex');

    vi.stubEnv(
      CLI_PATHS_ENV,
      JSON.stringify({ codex: join(root, 'old-node/bin/codex') }),
    );
    expect(resolveAgentBinary('codex')).toBe(moved);

    vi.stubEnv(
      CLI_PATHS_ENV,
      JSON.stringify({ codex: program('not-runnable/codex', 0o644) }),
    );
    expect(resolveAgentBinary('codex')).toBe(moved);
  });

  it('prefers an override that runs over the CLI on PATH', () => {
    program('path/codex');
    const pinned = program('pinned/codex');
    vi.stubEnv(CLI_PATHS_ENV, JSON.stringify({ codex: pinned }));

    expect(resolveAgentBinary('codex')).toBe(pinned);
  });
});

describe('resolveAgentBinary with another program under the name', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'agent-binary-'));
    registerForeignBinaryCheck('grok', (path) => path.includes('/foreign/'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  function binary(folder: string, name = 'grok'): string {
    mkdirSync(join(root, folder), { recursive: true });
    const path = join(root, folder, name);
    writeFileSync(path, '');
    chmodSync(path, 0o755);
    return path;
  }

  const onPath = (...folders: string[]): void => {
    vi.stubEnv('PATH', folders.map((folder) => join(root, folder)).join(':'));
  };

  it('reads as not installed when only the foreign program holds the name', () => {
    binary('foreign');
    onPath('foreign');

    expect(resolveAgentBinary('grok')).toBe(absentAgentBinary('grok'));
  });

  it('runs the real CLI that sits later on PATH', () => {
    binary('foreign');
    const real = binary('real');
    onPath('foreign', 'real');

    expect(resolveAgentBinary('grok')).toBe(real);
  });

  it('passes a foreign override over, so a CLI installed since is found', () => {
    const real = binary('real');
    vi.stubEnv(CLI_PATHS_ENV, JSON.stringify({ grok: binary('foreign') }));
    onPath('real');

    expect(resolveAgentBinary('grok')).toBe(real);
  });

  it('leaves a real first binary and a real override as they were', () => {
    binary('real');
    onPath('real', 'foreign');

    expect(resolveAgentBinary('grok')).toBe('grok');

    symlinkSync(binary('real'), join(root, 'pinned'));
    vi.stubEnv(CLI_PATHS_ENV, JSON.stringify({ grok: join(root, 'pinned') }));

    expect(resolveAgentBinary('grok')).toBe(join(root, 'pinned'));
  });
});
