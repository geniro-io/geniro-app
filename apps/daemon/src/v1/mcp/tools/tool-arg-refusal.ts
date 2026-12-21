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

const LINE_BREAK_ESCAPES: Readonly<Record<string, string>> = {
  '\r': '\\r',
  '\n': '\\n',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/** A name a caller chose, kept on one line however it was spelt. */
const oneLine = (text: string): string =>
  text.replace(/[\r\n\u2028\u2029]/g, (char) => LINE_BREAK_ESCAPES[char]!);

const quoted = (names: readonly string[]): string =>
  names.map((name) => `'${oneLine(name)}'`).join(', ');

/**
 * A union fails once per branch. The branch the input got furthest into (the
 * deepest failing path) is the one it was meant for, so only its problems are
 * worded; branches that fail equally deep are all named.
 */
function unionProblem(
  issue: z.core.$ZodIssueInvalidUnion,
  schema: unknown,
  path: readonly PropertyKey[],
): string | null {
  const branches = issue.errors
    .filter((issues) => issues.length > 0)
    .map((issues) => ({
      depth: Math.max(...issues.map((inner) => inner.path.length)),
      text: issues.map((inner) => problemOf(inner, schema, path)).join('; '),
    }));
  if (branches.length === 0) {
    return null;
  }
  const deepest = Math.max(...branches.map((branch) => branch.depth));
  return [
    ...new Set(
      branches
        .filter((branch) => branch.depth === deepest)
        .map((branch) => branch.text),
    ),
  ].join(' or ');
}

function problemOf(
  issue: z.core.$ZodIssue,
  schema: unknown,
  base: readonly PropertyKey[] = [],
): string {
  const path = [...base, ...issue.path];
  const where = oneLine(path.join('.'));
  if (issue.code === 'invalid_union') {
    const union = unionProblem(issue, schema, path);
    if (union !== null) {
      return union;
    }
  }
  if (issue.code === 'unrecognized_keys') {
    const names = issue.keys;
    const accepted = acceptedKeysAt(schema, path);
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
