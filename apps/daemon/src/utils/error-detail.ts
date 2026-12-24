import { BaseException } from '@packages/common';

const DETAIL_FIELD = 'detail';

/**
 * The field that carries the technical text beside an exception's sentence —
 * the file to fix and the parser's first line — for a Details press.
 *
 * TWIN PARSER: `detailOfFields` in apps/ui/src/shared/error-detail.ts, read
 * in the UI without the generated client.
 */
export function detailField(message: string): {
  name: string;
  path: string;
  message: string;
} {
  return { name: DETAIL_FIELD, path: DETAIL_FIELD, message };
}

/**
 * A number a refusal names beside its sentence. The HTTP edge sends `fields`
 * and drops `customData`. TWIN PARSER: `daemonErrorNumber` in
 * apps/ui/src/renderer/daemon-api.ts.
 */
export function numberField(
  name: string,
  value: number,
): { name: string; path: string; message: string } {
  return { name, path: name, message: String(value) };
}

/** The technical text an exception carries beside its sentence, or null. */
export function detailOf(error: unknown): string | null {
  if (!(error instanceof BaseException)) {
    return null;
  }
  const found = error.data.fields?.find((field) => field.name === DETAIL_FIELD);
  return found === undefined || found.message === '' ? null : found.message;
}
