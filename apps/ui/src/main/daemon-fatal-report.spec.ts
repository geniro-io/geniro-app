import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DAEMON_FATAL_LOG_NAME,
  DaemonFatalReport,
  writeFatalReport,
} from './daemon-fatal-report';

const LIBRARY =
  '/Users/someone/Geniro.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework';

/** What Electron's Node wrote as it ran past --max-old-space-size. */
const HEAP_OOM = [
  '',
  '<--- Last few GCs --->',
  '',
  '[97978:0x10800530000]      282 ms: Mark-Compact (reduce) 53.1 (56.5) -> 53.1 (56.5) MB, pooled: 0.0 MB, last resort; GC in old space requested',
  '',
  'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory',
  '----- Native stack trace -----',
  '',
  ` 1: 0x1101e7230 node::SetAbortHandler(void (*)(char const*, char const*)) [${LIBRARY}]`,
  ` 2: 0x1101e74f8 node::OOMErrorHandler(char const*, v8::OOMDetails const&) [${LIBRARY}]`,
  '15: 0x1501002f4 ',
  '',
].join('\n');

describe('DaemonFatalReport', () => {
  it('reads a heap limit failure however the chunks split it', () => {
    for (const size of [1, 7, 64, HEAP_OOM.length]) {
      const report = new DaemonFatalReport();
      for (let at = 0; at < HEAP_OOM.length; at += size) {
        report.hear(HEAP_OOM.slice(at, at + size));
      }

      expect(report.outOfMemory).toBe(true);
      expect(report.text()?.split('\n')).toEqual([
        '<--- Last few GCs --->',
        '[97978:0x10800530000]      282 ms: Mark-Compact (reduce) 53.1 (56.5) -> 53.1 (56.5) MB, pooled: 0.0 MB, last resort; GC in old space requested',
        'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory',
        '----- Native stack trace -----',
        ' 1: 0x1101e7230 node::SetAbortHandler(void (*)(char const*, char const*))',
        ' 2: 0x1101e74f8 node::OOMErrorHandler(char const*, v8::OOMDetails const&)',
        '15: 0x1501002f4',
        '',
      ]);
    }
  });

  it('reads an allocation failure outside the heap as out of memory too', () => {
    const report = new DaemonFatalReport();
    report.hear(
      'FATAL ERROR: Zone Allocation failed - process out of memory\n',
    );

    expect(report.outOfMemory).toBe(true);
  });

  it('keeps nothing else the daemon wrote', () => {
    const report = new DaemonFatalReport();
    report.hear(
      [
        'the user asked: what is my password',
        'sk-ant-api03-secret',
        '    at handle (/Users/someone/app.js:1:1)',
        '1: grow (file:///Users/someone/hog.js:2:3)',
        'a message that quotes FATAL ERROR: Allocation failed - JavaScript heap out of memory',
        HEAP_OOM,
        'the user said thanks',
        '',
      ].join('\n'),
    );

    const kept = report.text() ?? '';
    expect(kept).not.toMatch(/password|sk-ant|handle|grow|quotes|thanks/);
  });

  it('keeps nothing when no fatal error was written', () => {
    const report = new DaemonFatalReport();
    report.hear('<--- Last few GCs --->\n(node:1) Warning: something\n');

    expect(report.outOfMemory).toBe(false);
    expect(report.text()).toBeNull();
  });

  it('names a fatal error that is not about memory as neither', () => {
    const report = new DaemonFatalReport();
    report.hear('FATAL ERROR: v8::ToLocalChecked Empty MaybeLocal\n');

    expect(report.outOfMemory).toBe(false);
    expect(report.text()).toBe(
      'FATAL ERROR: v8::ToLocalChecked Empty MaybeLocal\n',
    );
  });

  it('stays bounded whatever is written', () => {
    const report = new DaemonFatalReport();
    report.hear('x'.repeat(1_000_000));
    report.hear('\n');
    for (let line = 0; line < 500; line += 1) {
      report.hear(`[1:0x1] ${line} ms: Scavenge ${'y'.repeat(1_000)}\n`);
    }
    report.hear(HEAP_OOM);
    for (let frame = 0; frame < 500; frame += 1) {
      report.hear(` ${frame}: 0xabc frame\n`);
    }

    const lines = (report.text() ?? '').split('\n');
    expect(report.outOfMemory).toBe(true);
    expect(lines.length).toBeLessThanOrEqual(41);
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(
      300,
    );
  });
});

describe('writeFatalReport', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'geniro-fatal-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('replaces the last report, owner-only, and leaves nothing beside it', () => {
    const path = join(dir, 'logs', DAEMON_FATAL_LOG_NAME);

    writeFatalReport(path, 'a long earlier report\n');
    writeFatalReport(path, 'next\n');

    expect(readFileSync(path, 'utf8')).toBe('next\n');
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(join(dir, 'logs'))).toEqual([DAEMON_FATAL_LOG_NAME]);
  });
});
