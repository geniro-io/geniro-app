import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';

import { environment } from '../../../environments';
import type { UiFreezeRecord } from '../diagnostics.types';
import { DEBUG_LOG_DIR_NAME } from '../utils/debug-sink';
import { redactSecrets } from '../utils/redact';
import { DebugLogService } from './debug-log.service';

/** The file every window's freezes are kept in, under `<userData>/logs/`. */
export const UI_FREEZE_LOG_NAME = 'ui-freezes.jsonl';

/** Past this the file moves to `.1`, replacing the one before. */
export const UI_FREEZE_LOG_MAX_BYTES = 1024 * 1024;

/**
 * Keeps the freezes the windows report — the desktop window's and a paired
 * device's — in a file of their own, one JSON line each, and names each one in
 * the debug log's `ui` channel.
 *
 * Their own file because the debug log is sized for the last hour: on a busy
 * Mac its five 8 MB files turn over in under one, and a freeze is read when
 * someone gets round to it.
 */
@Injectable()
export class UiFreezeLogService {
  private readonly logger = new Logger(UiFreezeLogService.name);
  private failing = false;

  constructor(private readonly log: DebugLogService) {}

  record(record: UiFreezeRecord, now: Date = new Date()): boolean {
    this.log.record('ui', 'warn', summaryOf(record), {
      kind: record.kind,
      ms: String(record.ms),
      client: record.client,
      screen: record.screen,
      file: UI_FREEZE_LOG_NAME,
    });
    try {
      const dir = join(environment.userDataDir, DEBUG_LOG_DIR_NAME);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const path = join(dir, UI_FREEZE_LOG_NAME);
      if (sizeOf(path) >= UI_FREEZE_LOG_MAX_BYTES) {
        renameSync(path, `${path}.1`);
      }
      appendFileSync(
        path,
        `${redactSecrets(JSON.stringify({ at: now.toISOString(), ...record }))}\n`,
        { mode: 0o600 },
      );
      this.failing = false;
      return true;
    } catch (err) {
      if (!this.failing) {
        this.logger.warn(
          `could not write ${UI_FREEZE_LOG_NAME}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      this.failing = true;
      return false;
    }
  }
}

function sizeOf(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

/** The debug log's one line for a freeze; the file holds the rest. */
export function summaryOf(record: UiFreezeRecord): string {
  const where = `${record.client}, ${record.screen}`;
  switch (record.kind) {
    case 'stall':
      return `ui freeze: the page did not answer for ${record.ms} ms (${where})`;
    case 'slow-input':
      return `ui freeze: ${record.control ?? 'a press'} took ${record.ms} ms to show (${record.client}, ${record.from ?? '?'} → ${record.screen})`;
    case 'ended-unresponsive':
      return `ui freeze: the page ended without closing, its last heartbeat ${record.ms} ms before the next page loaded (${where})`;
  }
}
