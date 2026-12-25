import { asRecord, parseJsonColumn } from './json-util';

/** A stored reading without its breakdown, which described the previous model. */
export function withoutBreakdown(raw: string | null): string | null {
  const reading = asRecord(parseJsonColumn(raw));
  return reading === null
    ? null
    : JSON.stringify({ ...reading, context: null });
}
