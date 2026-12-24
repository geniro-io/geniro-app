import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isGrokHost } from '../../agents/adapters/cursor-acp/utils/cursor-switched.utils';
import { registerForeignBinaryCheck } from '../../agents/utils/agent-binary';
import { DiagnosticsReportService } from './diagnostics-report.service';

describe('DiagnosticsReportService agents', () => {
  let root: string;
  const resolve = vi.fn<() => Promise<string | null>>();

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'diagnostics-'));
    registerForeignBinaryCheck('cursor-agent', isGrokHost);
    resolve.mockReset().mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  function program(name: string): string {
    mkdirSync(join(root, 'bin'), { recursive: true });
    const path = join(root, 'bin', name);
    writeFileSync(path, '');
    chmodSync(path, 0o755);
    return path;
  }

  function service(): DiagnosticsReportService {
    return new DiagnosticsReportService(
      { version: '1.0.0', port: 1, startedAt: 0 } as never,
      { fork: () => ({}) } as never,
      { count: async () => 0 } as never,
      { all: () => new Map([['cursor-agent', {}]]) } as never,
      { resolve } as never,
      { activeCount: 0, register: () => {} } as never,
      { liveCount: 0 } as never,
      { filePath: () => '', page: () => ({ entries: [] }) } as never,
    );
  }

  it('names the CLI, not the stand-in binary, when only another program holds the name', async () => {
    symlinkSync(
      program('agent-host-2.0.9-macos-aarch64'),
      join(root, 'bin', 'cursor-agent'),
    );
    vi.stubEnv('PATH', join(root, 'bin'));

    const report = await service().build();

    expect(report.agents).toEqual([
      {
        kind: 'cursor-agent',
        binary: 'cursor-agent',
        version: null,
        unavailableReason: expect.stringContaining('another program'),
      },
    ]);
    expect(JSON.stringify(report.agents)).not.toContain('not-installed');
    expect(resolve).not.toHaveBeenCalled();
  });

  it('keeps probing a CLI that is the name’s own program', async () => {
    program('cursor-agent');
    vi.stubEnv('PATH', join(root, 'bin'));
    resolve.mockResolvedValue('2026.12.15');

    const report = await service().build();

    expect(report.agents[0]).toEqual({
      kind: 'cursor-agent',
      binary: 'cursor-agent',
      version: '2026.12.15',
      unavailableReason: null,
    });
    expect(resolve).toHaveBeenCalledTimes(1);
  });
});
