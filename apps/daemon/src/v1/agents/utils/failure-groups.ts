import type { FailureRetry } from './failure-retry';

/** How long an error signature is kept. */
const SIGNATURE_CHARS = 120;

/** How many of a group's calls it names. */
export const FAILURE_GROUP_EXAMPLES = 3;

/** Keys a JSON error body names its message under, most telling first. */
const ERROR_KEYS = ['error', 'message', 'code', 'reason'] as const;

/** A bare error code (`INVALID_ARGS`), which says why only with the message beside it. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]*$/;

/**
 * What a failed call's error says, with the parts that differ between two
 * calls failing for one reason masked: ids, paths, quoted text and numbers.
 * A JSON body is read for its error message first; otherwise the first line
 * that says anything.
 */
export function errorSignature(text: string): string {
  const stripped = text.replace(/<\/?tool_use_error>/g, '').trim();
  const firstLine =
    stripped
      .split('\n')
      .map((part) => part.trim())
      .find((part) => part.length > 0) ?? '';
  const line =
    jsonErrorOf(stripped) ?? issuesLineOf(stripped, firstLine) ?? firstLine;
  const masked = line
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      '<id>',
    )
    .replace(/\b[0-9a-f]{12,}\b/gi, '<id>')
    .replace(/(?:~|\.{1,2})?\/[^\s'"`:,)\]]+/g, '<path>')
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '<q>')
    .replace(/\d+/g, '#');
  return masked.length > SIGNATURE_CHARS
    ? `${masked.slice(0, SIGNATURE_CHARS)}…`
    : masked;
}

/**
 * A first line that opens a JSON body (`INVALID_ARGS: [`, a list of
 * validation issues), signed by what each issue says and where, since the
 * line alone is the same for every malformed call of a tool.
 */
function issuesLineOf(text: string, firstLine: string): string | null {
  if (!/[[{]$/.test(firstLine)) {
    return null;
  }
  const open = text.indexOf(firstLine) + firstLine.length - 1;
  const body = balancedJsonAt(text, open);
  if (body === null) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  const said = (Array.isArray(parsed) ? parsed : [parsed]).flatMap((issue) => {
    if (issue === null || typeof issue !== 'object') {
      return [];
    }
    const { message, path } = issue as Record<string, unknown>;
    if (typeof message !== 'string' || message.trim().length === 0) {
      return [];
    }
    const where = Array.isArray(path) ? path.join('.') : '';
    return [where.length > 0 ? `${where}: ${message.trim()}` : message.trim()];
  });
  return said.length === 0
    ? null
    : `${firstLine.slice(0, -1).trim()} ${said.join('; ')}`;
}

/** The JSON value that opens at `open`, up to its matching close; null when it never closes. */
function balancedJsonAt(text: string, open: number): string | null {
  let depth = 0;
  let inString = false;
  for (let at = open; at < text.length; at += 1) {
    const char = text[at];
    if (inString) {
      if (char === '\\') {
        at += 1;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
    } else if (char === '[' || char === '{') {
      depth += 1;
    } else if (char === ']' || char === '}') {
      depth -= 1;
      if (depth === 0) {
        return text.slice(open, at + 1);
      }
    }
  }
  return null;
}

/** The JSON object a body is, or the first of the list it is; null for anything else. */
function jsonRecordOf(text: string): Record<string, unknown> | null {
  if (!text.startsWith('{') && !text.startsWith('[')) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const first = Array.isArray(parsed) ? (parsed as unknown[])[0] : parsed;
  return first === null || typeof first !== 'object'
    ? null
    : (first as Record<string, unknown>);
}

/** A code that opens a plain-text error (`NO_SUCH_CALL: call 7`). */
const LEADING_ERROR_CODE = /^([A-Z][A-Z0-9_]+):/;

/**
 * The bare error code a failed call names: a JSON body's `error` or `code`, or
 * a code that opens the text; null when its error is only words.
 */
export function errorCodeOf(text: string): string | null {
  const stripped = text.replace(/<\/?tool_use_error>/g, '').trim();
  const record = jsonRecordOf(stripped);
  if (record === null) {
    return LEADING_ERROR_CODE.exec(stripped)?.[1] ?? null;
  }
  const code = [record.error, record.code]
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .find((value) => ERROR_CODE.test(value));
  return code ?? null;
}

function jsonErrorOf(text: string): string | null {
  const record = jsonRecordOf(text);
  if (record === null) {
    return null;
  }
  const said = ERROR_KEYS.map((key) => record[key])
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim().split('\n')[0]!)
    .filter((value) => value.length > 0);
  const [head, next] = said;
  if (head === undefined) {
    return null;
  }
  return ERROR_CODE.test(head) && next !== undefined
    ? `${head}: ${next}`
    : head;
}

/** One failed call as the groups count it. */
export interface FailedCall {
  runId: string;
  /** The call's own row. */
  seq: number;
  /** The row of the result that failed. */
  resultSeq: number;
  at: string;
  tool: string;
  error: string;
  /** `errorSignature` of the whole error, when `error` holds only its start. */
  signature?: string;
  /** What began it, when it is a script's failure: grouped apart from the same words of another cause. */
  cause?: FailureCause;
}

/** The tool a script's failure began at and the code it ended in. */
export interface FailureCause {
  /** The call whose error the script handed on, or `execute` for the script's own error; null when that call is not known. */
  rootTool: string | null;
  errorCode: string | null;
}

/** Every failed call of one tool failing for one reason. */
export interface FailureGroup {
  tool: string;
  signature: string;
  count: number;
  threads: number;
  firstAt: string;
  lastAt: string;
  /** At most {@link FAILURE_GROUP_EXAMPLES} of its calls, from as many threads as it has. */
  examples: { runId: string; seq: number; retry?: FailureRetry | null }[];
  /** The first call's error text, clipped, naming the row that holds it whole. */
  error: string;
  rootTool?: string | null;
  errorCode?: string | null;
}

/** A failed call's error text cut to `errorChars`, naming the row that holds it whole. */
export function clippedError(
  call: Pick<FailedCall, 'error' | 'runId' | 'resultSeq'>,
  errorChars: number,
): string {
  return call.error.length <= errorChars
    ? call.error
    : `${call.error.slice(0, errorChars)}… [view=item runId=${call.runId} seq=${call.resultSeq}]`;
}

/**
 * The calls grouped by tool, error signature and, for a script's failure, its
 * cause, largest group first; ties by tool, then signature, then root tool. Every call is counted; only the examples are capped,
 * and they come from as many threads as the group has.
 */
export function groupFailures(
  calls: readonly FailedCall[],
  errorChars: number,
): FailureGroup[] {
  const groups = new Map<
    string,
    {
      group: FailureGroup;
      runs: Set<string>;
      spare: { runId: string; seq: number }[];
    }
  >();
  for (const call of calls) {
    const signature = call.signature ?? errorSignature(call.error);
    const key = [
      call.tool,
      signature,
      ...(call.cause === undefined
        ? []
        : [call.cause.rootTool ?? '', call.cause.errorCode ?? '']),
    ].join('\u0000');
    const entry = groups.get(key) ?? {
      group: {
        tool: call.tool,
        signature,
        count: 0,
        threads: 0,
        firstAt: call.at,
        lastAt: call.at,
        examples: [],
        error: clippedError(call, errorChars),
        ...call.cause,
      },
      runs: new Set<string>(),
      spare: [],
    };
    const { group } = entry;
    group.count += 1;
    group.firstAt = call.at < group.firstAt ? call.at : group.firstAt;
    group.lastAt = call.at > group.lastAt ? call.at : group.lastAt;
    const ref = { runId: call.runId, seq: call.seq };
    if (!entry.runs.has(call.runId)) {
      entry.runs.add(call.runId);
      if (group.examples.length < FAILURE_GROUP_EXAMPLES) {
        group.examples.push(ref);
      }
    } else if (entry.spare.length < FAILURE_GROUP_EXAMPLES) {
      entry.spare.push(ref);
    }
    groups.set(key, entry);
  }
  return [...groups.values()]
    .map(({ group, runs, spare }) => ({
      ...group,
      threads: runs.size,
      examples: [...group.examples, ...spare].slice(0, FAILURE_GROUP_EXAMPLES),
    }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        a.tool.localeCompare(b.tool) ||
        a.signature.localeCompare(b.signature) ||
        (a.rootTool ?? '').localeCompare(b.rootTool ?? ''),
    );
}
