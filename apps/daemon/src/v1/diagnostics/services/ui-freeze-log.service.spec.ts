import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as environments from '../../../environments';
import type { UiFreezeRecord } from '../diagnostics.types';
import { DEBUG_LOG_DIR_NAME } from '../utils/debug-sink';
import { clearSecrets, registerSecret } from '../utils/redact';
import type { DebugLogService } from './debug-log.service';
import {
  summaryOf,
  UI_FREEZE_LOG_MAX_BYTES,
  UI_FREEZE_LOG_NAME,
  UI_FREEZES_PER_MINUTE,
  UiFreezeLogService,
} from './ui-freeze-log.service';

const userData = vi.hoisted(() => ({ dir: '' }));

vi.mock('../../../environments', async (importOriginal) => {
  const actual = await importOriginal<typeof environments>();
  return {
    ...actual,
    environment: {
      ...actual.environment,
      get userDataDir() {
        return userData.dir;
      },
    },
  };
});

const STALL: UiFreezeRecord = {
  kind: 'stall',
  ms: 2310,
  client: 'paired-device',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)',
  viewport: '390x844',
  screen: 'chats',
  domNodes: 1200,
  transcriptRows: 0,
  sinceLoadMs: 600_000,
  sinceForegroundMs: 4_000,
  lastInput: {
    control: 'bottom-tab-bar:chats',
    from: 'chats/:id',
    to: 'chats',
    ms: 40,
    msBefore: 120,
  },
  requests: [
    {
      method: 'GET',
      path: '/v1/teams/runs',
      ms: 2400,
      status: 200,
      bytes: 54_000,
      open: false,
    },
  ],
  socketEvents: [{ name: 'item', count: 31 }],
  droppedBefore: 0,
};

describe('UiFreezeLogService', () => {
  let record: ReturnType<typeof vi.fn>;
  let service: UiFreezeLogService;
  const file = (): string =>
    join(userData.dir, DEBUG_LOG_DIR_NAME, UI_FREEZE_LOG_NAME);

  beforeEach(() => {
    userData.dir = mkdtempSync(join(tmpdir(), 'geniro-ui-freezes-'));
    record = vi.fn();
    service = new UiFreezeLogService({
      record,
    } as unknown as DebugLogService);
  });

  afterEach(() => {
    rmSync(userData.dir, { recursive: true, force: true });
    clearSecrets();
  });

  it('appends one JSON line per freeze, readable by the user only', () => {
    const at = new Date(Date.UTC(2026, 11, 12, 11, 0, 0));
    expect(service.record(STALL, true, at)).toBe(true);
    expect(service.record({ ...STALL, ms: 900 }, true, at)).toBe(true);
    const lines = readFileSync(file(), 'utf8').trim().split('\n');
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
      { at: at.toISOString(), ...STALL },
      { at: at.toISOString(), ...STALL, ms: 900 },
    ]);
    expect(statSync(file()).mode & 0o777).toBe(0o600);
  });

  it('names each freeze in the debug log ui channel', () => {
    service.record(STALL, true);
    expect(record).toHaveBeenCalledWith(
      'ui',
      'warn',
      'ui freeze: the page did not answer for 2310 ms (paired-device, chats)',
      {
        kind: 'stall',
        ms: '2310',
        client: 'paired-device',
        screen: 'chats',
        file: UI_FREEZE_LOG_NAME,
      },
    );
  });

  it('moves a full file to .1 and starts a new one', () => {
    service.record(STALL, true);
    writeFileSync(file(), 'x'.repeat(UI_FREEZE_LOG_MAX_BYTES));
    service.record({ ...STALL, ms: 777 }, true);
    expect(readFileSync(`${file()}.1`, 'utf8')).toHaveLength(
      UI_FREEZE_LOG_MAX_BYTES,
    );
    const lines = readFileSync(file(), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect((JSON.parse(lines[0] ?? '') as UiFreezeRecord).ms).toBe(777);
  });

  it('masks a registered secret that reached a request path', () => {
    registerSecret('launch-token-0123456789abcdef', 'launch token');
    service.record(
      {
        ...STALL,
        requests: [
          {
            method: 'GET',
            path: '/v1/x/launch-token-0123456789abcdef',
            ms: 1,
            status: 200,
            bytes: null,
            open: false,
          },
        ],
      },
      true,
    );
    expect(readFileSync(file(), 'utf8')).not.toContain(
      'launch-token-0123456789abcdef',
    );
  });

  it('answers false and still logs the line when the file cannot be written', () => {
    rmSync(userData.dir, { recursive: true, force: true });
    writeFileSync(userData.dir, 'not a folder');
    expect(service.record(STALL, true)).toBe(false);
    expect(record).toHaveBeenCalledTimes(1);
    expect(existsSync(file())).toBe(false);
    rmSync(userData.dir, { force: true });
  });

  const keptLines = (): UiFreezeRecord[] =>
    existsSync(file())
      ? readFileSync(file(), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as UiFreezeRecord)
      : [];

  it('keeps at most the per-minute cap from one origin and counts the rest into the next kept one', () => {
    const start = Date.UTC(2026, 11, 12, 11, 0, 0);
    for (let index = 0; index < UI_FREEZES_PER_MINUTE; index++) {
      expect(service.record(STALL, true, new Date(start + index))).toBe(true);
    }
    expect(service.record(STALL, true, new Date(start + 10))).toBe(false);
    expect(service.record(STALL, true, new Date(start + 20))).toBe(false);
    expect(keptLines()).toHaveLength(UI_FREEZES_PER_MINUTE);
    expect(record).toHaveBeenCalledTimes(UI_FREEZES_PER_MINUTE);

    expect(
      service.record(
        { ...STALL, droppedBefore: 1 },
        true,
        new Date(start + 60_000),
      ),
    ).toBe(true);
    expect(keptLines().at(-1)?.droppedBefore).toBe(3);
  });

  it('counts the Mac window and the paired devices apart', () => {
    const at = new Date(Date.UTC(2026, 11, 12, 11, 0, 0));
    for (let index = 0; index < UI_FREEZES_PER_MINUTE + 3; index++) {
      service.record(STALL, true, at);
    }
    expect(service.record(STALL, false, at)).toBe(true);
  });

  it('names the client by where the request came from, not by what the body says', () => {
    service.record({ ...STALL, client: 'paired-device' }, false);
    service.record({ ...STALL, client: 'desktop' }, true);
    expect(keptLines().map((line) => line.client)).toEqual([
      'desktop',
      'paired-device',
    ]);
  });

  it('says what each kind of freeze was in one line', () => {
    expect(
      summaryOf({
        ...STALL,
        kind: 'slow-input',
        ms: 1840,
        control: 'bottom-tab-bar:chats',
        from: 'chats/:id',
      }),
    ).toBe(
      'ui freeze: bottom-tab-bar:chats took 1840 ms to show (paired-device, chats/:id → chats)',
    );
    expect(summaryOf({ ...STALL, kind: 'ended-unresponsive', ms: 9000 })).toBe(
      'ui freeze: the page ended without closing, its last heartbeat 9000 ms before the next page loaded (paired-device, chats)',
    );
  });
});
