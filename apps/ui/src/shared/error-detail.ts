/**
 * The technical text a daemon refusal carries beside its sentence — the file
 * to fix and the parser's first line — read from the `fields` of its error
 * body, or null when it sent none.
 *
 * TWIN PARSER: `detailField` in apps/daemon/src/utils/error-detail.ts, which
 * writes the `detail` field.
 */
export function detailOfFields(fields: unknown): string | null {
  if (!Array.isArray(fields)) {
    return null;
  }
  for (const field of fields as unknown[]) {
    if (typeof field !== 'object' || field === null) {
      continue;
    }
    const { name, message } = field as { name?: unknown; message?: unknown };
    if (name === 'detail' && typeof message === 'string') {
      return message;
    }
  }
  return null;
}
