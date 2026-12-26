import { asRecord, asString } from '../../../utils/json-util';
import type { AgentPlainAnswer, AgentPlainFailure } from '../../adapter.types';
import { readTitleAnswer } from '../../utils/title-prompt.utils';
import { CLAUDE_CONNECTION_FAILED } from '../claude.const';
import type { ClaudeListPrices } from './claude-delegate-cost.utils';
import { ClaudeSessionCostLedger, readClaudeUsage } from './claude-usage.utils';

/**
 * The title this CLI wrote, read back out of its `--output-format json` reply.
 *
 * One object, not a stream: `{ …, "subtype": "success", "result": "<text>" }`,
 * with the model's answer in `result` and an `is_error` sibling on the failure
 * arm. Probed on 2.1.237.
 *
 * Every unreadable shape answers null rather than throwing — this feeds a
 * fallback that is already correct, so a CLI that changed its reply costs the
 * better title and nothing else.
 */
export function readClaudeTitleReply(stdout: string | null): string | null {
  const result = readClaudeResultText(stdout);
  // What counts as an ANSWER is the shared prompt's business, not this CLI's:
  // the two are one contract, and a model that explains itself instead of
  // naming the chat does it on every transport.
  return result === null ? null : readTitleAnswer(result);
}

/**
 * The model's answer in a `--output-format json` reply, or null for a failed
 * turn, an empty answer or an unreadable reply.
 */
export function readClaudeResultText(stdout: string | null): string | null {
  return resultTextOf(readResultRow(stdout));
}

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
    asRecord(row?.usage) === null
      ? null
      : readClaudeUsage(row!, new ClaudeSessionCostLedger(prices));
  const text = resultTextOf(row);
  if (text !== null) {
    return { text, usage, failure: null };
  }
  return {
    text,
    usage,
    failure:
      row?.api_error === CLAUDE_CONNECTION_FAILED
        ? 'unreachable'
        : failureFrom(asString(row?.result) ?? ''),
  };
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
