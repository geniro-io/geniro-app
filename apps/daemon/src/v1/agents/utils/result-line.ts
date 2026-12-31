import { withoutCallerHints } from '../../teams/utils/callee-failure';
import type { RunWorkStatus } from '../chat.types';
import { asRecord, payloadString } from './json-util';

export const RESULT_LINE_MAX = 160;

const HEADING = /^\s*#{1,6}\s+/;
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

/** The first line of `text` that says something, unmarked; a heading only when nothing follows it. */
export function resultLine(text: string): string | null {
  let heading: string | null = null;
  for (const line of text.split('\n')) {
    if (RULE_OR_FENCE.test(line)) {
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
  return heading === null ? null : cut(heading);
}

/** How a settled call ended in one line, read off its `call_result` payload; null for one that was stopped. */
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
  return error === null
    ? null
    : resultLine(
        withoutCallerHints(error).replace(/^[A-Z_]+(?:\[[^\]]*\])?:\s*/, ''),
      );
}
