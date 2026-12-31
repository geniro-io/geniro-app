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

/** Whether Geniro wrote this user row itself, for a card the user pressed. */
export function isGeniroWritten(row: { payload: string }): boolean {
  return asRecord(parseJsonColumn(row.payload))?.byGeniro === true;
}
