import { withoutCallerHints } from '../../teams/utils/callee-failure';
import type { RunWorkStatus } from '../chat.types';
import { asRecord, payloadString } from './json-util';

export const RESULT_LINE_MAX = 160;

const HEADING = /^\s*#{1,6}\s+/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const RULE_OR_FENCE = /^\s*(?:```.*|~~~.*|[-*_=|:\s]+)$/;

function plain(line: string): string {
  return line
    .replace(HEADING, '')
    .replace(/^\s*(?:>\s*)+/, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/^\[[ xX]\]\s+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_]+)[*_](?=[\s).,:;!?]|$)/g, '$1$2')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function cut(line: string): string {
  const chars = Array.from(line);
  if (chars.length <= RESULT_LINE_MAX) {
    return line;
  }
  const head = chars.slice(0, RESULT_LINE_MAX - 1).join('');
  const space = head.lastIndexOf(' ');
  return `${(space > RESULT_LINE_MAX / 2 ? head.slice(0, space) : head).replace(/[\s,;:.]+$/, '')}…`;
}

/** The first line of `text` that says something, unmarked; a heading only when no words follow it. A table is passed over, and stands by its first row when there is nothing else. */
export function resultLine(text: string): string | null {
  let heading: string | null = null;
  const table: string[] = [];
  for (const line of text.split('\n')) {
    if (RULE_OR_FENCE.test(line)) {
      continue;
    }
    if (TABLE_ROW.test(line)) {
      table.push(line);
      continue;
    }
    const words = plain(line);
    if (words === '') {
      continue;
    }
    if (!HEADING.test(line)) {
      return cut(words);
    }
    heading ??= words;
  }
  const row = table[1] ?? table[0];
  const said =
    heading ??
    (row === undefined
      ? null
      : row.split('|').map(plain).filter(Boolean).join(' · '));
  return said === null || said === '' ? null : cut(said);
}

/** How a settled call ended, read off its `call_result` payload: its report in one line, or its error with its code, which the clients word (`callErrorOf`). Null for one that was stopped. */
export function callResultLine(
  payload: unknown,
  status: RunWorkStatus,
): string | null {
  if (status === 'cancelled') {
    return null;
  }
  if (status === 'completed') {
    const report = payloadString(asRecord(payload)?.result, 'text');
    return report === null ? null : resultLine(report);
  }
  const error = payloadString(payload, 'error');
  return error === null ? null : withoutCallerHints(error);
}
