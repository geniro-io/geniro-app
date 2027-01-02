import type { TerminalWait } from '../chat.types';
import { asNumber, asRecord, asString, parseJsonColumn } from './json-util';

/** `Run.terminalWaits`, by session key; an entry that holds nothing to give is dropped. */
export function readTerminalWaits(
  json: string | null,
): Map<string, TerminalWait> {
  const waits = new Map<string, TerminalWait>();
  const entries = json === null ? null : asRecord(parseJsonColumn(json));
  for (const [key, value] of Object.entries(entries ?? {})) {
    const entry = asRecord(value);
    const prompt = asString(entry?.prompt);
    const messageSeqs = Array.isArray(entry?.messageSeqs)
      ? entry.messageSeqs.filter((seq) => typeof seq === 'number')
      : [];
    if (prompt !== null || messageSeqs.length > 0) {
      waits.set(key, {
        openerSeq: asNumber(entry?.openerSeq),
        prompt,
        messageSeqs,
      });
    }
  }
  return waits;
}

/** The column value — null once no turn waits. */
export function terminalWaitsColumn(
  waits: ReadonlyMap<string, TerminalWait>,
): string | null {
  return waits.size === 0 ? null : JSON.stringify(Object.fromEntries(waits));
}
