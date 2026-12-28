import { z } from 'zod';

import { redactSecrets } from '../../diagnostics/utils/redact';
import {
  PLUGIN_RECORD_KEY_MAX,
  PLUGIN_RECORD_VALUE_MAX,
  PLUGIN_RECORDS_MAX,
} from '../plugins.types';

const DAY_MS = 24 * 60 * 60 * 1000;

const LineSchema = z.union([
  z
    .object({
      key: z.string().min(1).max(PLUGIN_RECORD_KEY_MAX),
      remove: z.literal(true),
      shared: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      key: z.string().min(1).max(PLUGIN_RECORD_KEY_MAX),
      value: z.json(),
      days: z.number().positive().max(3650).optional(),
      shared: z.boolean().default(false),
    })
    .strict(),
]);

/** One change a run made to what its plugin keeps; `value` null removes. */
export interface PluginRecordChange {
  key: string;
  shared: boolean;
  /** JSON, or null to remove. */
  value: string | null;
  expiresAt: Date | null;
}

/** What a command left in the save file, whole or not at all. */
export function readSavedRecords(
  text: string,
  now: Date,
): { ok: true; changes: PluginRecordChange[] } | { ok: false; error: string } {
  const changes = new Map<string, PluginRecordChange>();
  const lines = text.split('\n');
  for (const [index, line] of lines.entries()) {
    if (line.trim() === '') {
      continue;
    }
    const refuse = (error: string) =>
      ({ ok: false, error: `line ${index + 1}: ${error}` }) as const;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return refuse('is not JSON');
    }
    const read = LineSchema.safeParse(parsed);
    if (!read.success) {
      return refuse('is not {"key", "value"} or {"key", "remove": true}');
    }
    const { key, shared } = read.data;
    const value =
      'remove' in read.data ? null : JSON.stringify(read.data.value);
    if (value !== null && value.length > PLUGIN_RECORD_VALUE_MAX) {
      return refuse(
        `${key} is longer than ${PLUGIN_RECORD_VALUE_MAX / 1024} KB`,
      );
    }
    if (value !== null && redactSecrets(value) !== value) {
      return refuse(`${key} holds a secret`);
    }
    const days = 'days' in read.data ? read.data.days : undefined;
    changes.set(JSON.stringify([shared, key]), {
      key,
      shared,
      value,
      expiresAt:
        days === undefined ? null : new Date(now.getTime() + days * DAY_MS),
    });
    if (changes.size > PLUGIN_RECORDS_MAX) {
      return refuse(`more than ${PLUGIN_RECORDS_MAX} values`);
    }
  }
  return { ok: true, changes: [...changes.values()] };
}
