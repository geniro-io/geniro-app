import type { z } from 'zod';

import { listProblems } from '../../agents/utils/schema-limits';

const ZOD_PREFIXES = /^Invalid (?:input|option): /;

function recordOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null;
}

/** The object or array a schema stands for under its optional, nullable, default and pipe wrappers. */
function bareSchema(schema: unknown): Record<string, unknown> | null {
  let current = recordOf(recordOf(schema)?.def);
  for (let depth = 0; current !== null && depth < 8; depth += 1) {
    if (current.type === 'object' || current.type === 'array') {
      return current;
    }
    const inner = current.innerType ?? current.in;
    current = recordOf(recordOf(inner)?.def);
  }
  return null;
}

/** The argument names the object at `path` of the schema takes; null when the schema does not say. */
function acceptedKeysAt(
  schema: unknown,
  path: readonly PropertyKey[],
): string[] | null {
  let current: unknown = schema;
  for (const step of path) {
    const bare = bareSchema(current);
    if (bare === null) {
      return null;
    }
    current =
      bare.type === 'array'
        ? bare.element
        : recordOf(bare.shape)?.[String(step)];
  }
  const shape = recordOf(bareSchema(current)?.shape);
  return shape === null ? null : Object.keys(shape);
}

const quoted = (names: readonly string[]): string =>
  names.map((name) => `'${name}'`).join(', ');

function problemOf(issue: z.core.$ZodIssue, schema: unknown): string {
  const where = issue.path.join('.');
  if (issue.code === 'unrecognized_keys') {
    const names = issue.keys;
    const accepted = acceptedKeysAt(schema, issue.path);
    const unknown = `unknown argument${names.length === 1 ? '' : 's'} ${quoted(names)}`;
    if (accepted === null) {
      return where === '' ? unknown : `${where}: ${unknown}`;
    }
    return where === ''
      ? `${unknown} — this tool takes ${quoted(accepted)}`
      : `${where}: ${unknown} — each takes ${quoted(accepted)}`;
  }
  const said = issue.message.replace(ZOD_PREFIXES, '');
  if (issue.code === 'invalid_type' && /received undefined$/.test(said)) {
    return `${where === '' ? 'the arguments are' : `${where} is`} required — ${said.replace(/, received undefined$/, '')}`;
  }
  return where === '' ? said : `${where}: ${said}`;
}

/**
 * A failed read of a tool's arguments as one line a model can act on: each
 * problem as the argument it names and what was expected, an unknown argument
 * with the names the tool takes, and a correct call when the reader has one.
 */
export function argumentRefusal(
  error: z.ZodError,
  schema: unknown,
  example?: string,
): string {
  const problems = listProblems(
    error.issues.map((issue) => problemOf(issue, schema)),
  );
  return example === undefined
    ? problems
    : `${problems}; for example ${example}`;
}
