export function recordOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * The text of a result that arrives bare, as MCP content blocks, or wrapped.
 *
 * TWIN PARSER: `resultTextOf` in `apps/daemon/src/v1/memory/utils/memory-usage-history.ts`.
 */
export function resultTextOf(result: unknown): string | null {
  if (typeof result === 'string') {
    return result;
  }
  if (Array.isArray(result)) {
    const texts = result.flatMap((block) => {
      const text = recordOf(block)?.text;
      return typeof text === 'string' ? [text] : [];
    });
    return texts.length > 0 ? texts.join('\n') : null;
  }
  const record = recordOf(result);
  return record === null ? null : resultTextOf(record.content);
}

/**
 * Whether a call's result row says the call never went out: its script stopped
 * first, so nothing of it ran.
 *
 * TWIN PARSER: `NOT_SENT` in
 * `apps/daemon/src/v1/mcp/code-mode/code-mode.service.ts`.
 */
export function saysNotSent(payload: unknown): boolean {
  const record = recordOf(payload);
  return (
    record?.isError === true &&
    (resultTextOf(record.result) ?? '').startsWith(
      'not sent: the script stopped',
    )
  );
}

/**
 * A tool call's arguments. A CLI may wrap an MCP call's as
 * `{toolName, args}`, keeping the tool's own one level down.
 */
export function toolCallArgsOf(
  payload: unknown,
): Record<string, unknown> | null {
  const input = recordOf(recordOf(payload)?.input);
  return (
    (typeof input?.toolName === 'string' ? recordOf(input.args) : null) ?? input
  );
}

const REFUSAL_CODE = /^[A-Z][A-Z_]+: /;

/**
 * The problems of a validation refusal, which the daemon words as the JSON list
 * zod made of them under its code: each as the argument it names and what is
 * wrong with it. Null for text that is not such a list.
 */
function validationProblems(text: string): string | null {
  let issues: unknown;
  try {
    issues = JSON.parse(text.replace(REFUSAL_CODE, ''));
  } catch {
    return null;
  }
  if (!Array.isArray(issues)) {
    return null;
  }
  const problems = issues.flatMap((issue): string[] => {
    const record = recordOf(issue);
    if (typeof record?.message !== 'string') {
      return [];
    }
    const path = Array.isArray(record.path)
      ? record.path
          .filter(
            (step) => typeof step === 'string' || typeof step === 'number',
          )
          .join('.')
      : '';
    return [path === '' ? record.message : `${path}: ${record.message}`];
  });
  return problems.length > 0 ? problems.join('; ') : null;
}

/**
 * The reason after a refusal's `CODE: ` prefix, or the line itself. A
 * validation refusal opens a multi-line JSON list on its first line, so that
 * line is only a bracket; it reads as the problems the list holds, or as the
 * text on one line when the list cannot be parsed.
 */
export function refusalReason(text: string): string {
  const line = text.split('\n', 1)[0]?.trim() ?? '';
  const match = /^[A-Z][A-Z_]+: (.+)$/.exec(line);
  const reason = match?.[1] ?? line;
  if (!/^[[{]$/.test(reason)) {
    return reason;
  }
  return (
    validationProblems(text) ??
    text.replace(REFUSAL_CODE, '').replace(/\s+/g, ' ').trim()
  );
}

/**
 * The line a failed call's row leads with: its first line, except when that
 * line only opens a validation list (`INVALID_ARGS: [`), which reads as what
 * the list says. The whole text stays under the row's fold.
 */
export function failureLine(text: string | null): string | null {
  const line = (text ?? '').split('\n', 1)[0]?.trim() ?? '';
  if (line === '') {
    return null;
  }
  return /^(?:[A-Z][A-Z_]+: )?[[{]$/.test(line)
    ? refusalReason(text ?? '')
    : line;
}

/** A call's string argument, trimmed; null when absent, not a string or blank. */
export function textArg(
  args: Record<string, unknown>,
  key: string,
): string | null {
  const value = args[key];
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** The document a `knowledge_read` named, under any of the names the daemon takes for its handle. */
export function knowledgeHandleArg(
  args: Record<string, unknown>,
): string | null {
  return (
    textArg(args, 'handle') ??
    textArg(args, 'name') ??
    textArg(args, 'id') ??
    textArg(args, 'slug')
  );
}
