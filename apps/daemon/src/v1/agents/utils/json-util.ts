import type { z } from 'zod';

/**
 * Tiny defensive accessors for parsing untrusted/version-volatile JSON from a
 * CLI's stream-json output. Each returns a typed value or a safe fallback
 * instead of throwing — the adapters lean on these so a missing or wrong-typed
 * field degrades gracefully rather than crashing the turn.
 */

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function asBoolean(value: unknown): boolean {
  return value === true;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** A payload's non-empty string field, or null — an empty string names nothing. */
export function payloadString(payload: unknown, key: string): string | null {
  const value = asString(asRecord(payload)?.[key]);
  return value === null || value === '' ? null : value;
}

/**
 * An item's `payload` column read back as the value it was written from — the
 * column holds JSON text, and a row that does not parse is handed back as-is
 * so a reader degrades on it instead of throwing.
 */
export function parseJsonColumn(raw: unknown): unknown {
  if (typeof raw !== 'string') {
    return raw;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** A JSON column read whole through its schema; null when it is empty, unreadable or another shape. */
export function readColumn<T>(
  column: string | null,
  schema: z.ZodType<T>,
): T | null {
  if (column === null) {
    return null;
  }
  const parsed = schema.safeParse(parseJsonColumn(column));
  return parsed.success ? parsed.data : null;
}

/** A JSON column holding a list of strings, entries of another type left out; empty when it holds no list. */
export function readStringList(column: string | null): string[] {
  return asArray(parseJsonColumn(column)).filter(
    (entry): entry is string => typeof entry === 'string',
  );
}
