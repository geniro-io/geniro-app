import { asRecord, asString } from '../../../utils/json-util';
import type { AgentPlainAnswer, AgentPlainFailure } from '../../adapter.types';
import { CLAUDE_CONNECTION_FAILED } from '../claude.const';
import type { ClaudeListPrices } from './claude-delegate-cost.utils';
import { readClaudeOneShotUsage } from './claude-usage.utils';

/**
 * What an `askPlain` reply said, and what the CLI says it spent, failed or not.
 * `output` holds what the CLI wrote to stderr too, after its one line of reply.
 */
export function readClaudePlainAnswer(
  output: string | null,
  prices: ClaudeListPrices,
  failureFrom: (message: string) => AgentPlainFailure,
): AgentPlainAnswer {
  const row = readResultRow(
    output?.split('\n').find((line) => line.startsWith('{')) ?? null,
  );
  const usage =
    asRecord(row?.usage) === null ? null : readClaudeOneShotUsage(row!, prices);
  const text = resultTextOf(row);
  if (text !== null) {
    return { text, usage, failure: null };
  }
  const said = asString(row?.result) ?? '';
  const failure =
    row?.api_error === CLAUDE_CONNECTION_FAILED
      ? 'unreachable'
      : failureFrom(said);
  return { text, usage, failure, ...(failure === 'limited' ? { said } : {}) };
}

function readResultRow(stdout: string | null): Record<string, unknown> | null {
  if (stdout === null) {
    return null;
  }
  try {
    return asRecord(JSON.parse(stdout.trim()));
  } catch {
    return null;
  }
}

function resultTextOf(row: Record<string, unknown> | null): string | null {
  if (row === null) {
    return null;
  }
  // A failed turn still answers 200-shaped JSON with its error text in the very
  // same field, so the flag is what tells an answer from a complaint.
  if (row.is_error === true) {
    return null;
  }
  const result = typeof row.result === 'string' ? row.result : '';
  return result.trim() === '' ? null : result;
}
