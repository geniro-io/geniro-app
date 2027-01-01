import type { PressTrace } from '../chat.types';
import { asRecord, asString, parseJsonColumn } from './json-util';

/** When the composer's Send was pressed, for a message a person sends now ({@link SendExtras.typedAt}). */
export function typedAtOf(press: PressTrace | undefined): string {
  const now = Date.now();
  const pressed = press === undefined ? now : Date.parse(press.pressedAt);
  return new Date(Math.min(pressed, now)).toISOString();
}

/** When a person typed the message this payload holds, or null for one nobody typed here. */
export function typedAt(payload: unknown): number | null {
  const at = Date.parse(asString(asRecord(payload)?.typedAt) ?? '');
  return Number.isNaN(at) ? null : at;
}

/** The newest of these user rows a person typed. */
export function newestTyped<T extends { payload: string }>(
  rows: readonly T[],
): (T & { typedAt: number }) | null {
  for (const row of rows) {
    const at = typedAt(parseJsonColumn(row.payload));
    if (at !== null) {
      return { ...row, typedAt: at };
    }
  }
  return null;
}

/**
 * When a person typed the message a retry sends again, so it still proves what
 * they asked for; undefined once anything in it was not typed, or its words
 * have started agents already.
 */
export function retypedAt(
  asked: readonly { id: string; payload: string }[],
  spent: readonly { rowId: string }[],
): string | undefined {
  const times = asked.map(({ payload }) => typedAt(parseJsonColumn(payload)));
  return times.length === 0 ||
    times.includes(null) ||
    asked.some(({ id }) => spent.some(({ rowId }) => rowId === id))
    ? undefined
    : new Date(Math.max(...times.map(Number))).toISOString();
}

/** Whether Geniro wrote this user row itself, for a card the user pressed. */
export function isGeniroWritten(row: { payload: string }): boolean {
  return asRecord(parseJsonColumn(row.payload))?.byGeniro === true;
}
