import type { Tool } from '@modelcontextprotocol/client';

/**
 * The `Mcp-Param-*` headers of one `tools/call` (SEP-2243), built as the
 * SDK's `callTool` builds them, for a call that has to go through
 * `request()` to receive an McpTask. A tool whose `x-mcp-header`
 * annotations break the spec's rules gets none, as there.
 */
export function mcpParamHeaders(
  tool: Pick<Tool, 'inputSchema'> | undefined,
  args: Record<string, unknown>,
): Record<string, string> {
  const declarations =
    tool === undefined ? undefined : headerDeclarations(tool.inputSchema);
  const headers: Record<string, string> = {};
  for (const { path, name } of declarations ?? []) {
    const text = primitiveText(valueAt(args, path));
    if (text !== undefined) {
      headers[`Mcp-Param-${name}`] = fieldValue(text);
    }
  }
  return headers;
}

interface HeaderDeclaration {
  path: string[];
  name: string;
}

const HEADER_KEY = 'x-mcp-header';
const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const HEADER_TYPES = new Set(['string', 'integer', 'boolean']);
const UNREACHABLE_KEYWORDS = [
  'items',
  'prefixItems',
  'contains',
  'additionalProperties',
  'unevaluatedProperties',
  'unevaluatedItems',
  'propertyNames',
  'patternProperties',
  'dependentSchemas',
  'oneOf',
  'anyOf',
  'allOf',
  'not',
  'if',
  'then',
  'else',
  '$defs',
  'definitions',
];
const NAMED_SUBSCHEMA_KEYWORDS = new Set([
  'patternProperties',
  'dependentSchemas',
  '$defs',
  'definitions',
]);

function headerDeclarations(schema: unknown): HeaderDeclaration[] | undefined {
  const found: HeaderDeclaration[] = [];
  const names = new Set<string>();
  const visit = (
    node: unknown,
    path: string[],
    reachable: boolean,
  ): boolean => {
    if (node === null || typeof node !== 'object') {
      return true;
    }
    const record = node as Record<string, unknown>;
    if (HEADER_KEY in record) {
      const name = record[HEADER_KEY];
      if (
        !reachable ||
        path.length === 0 ||
        typeof name !== 'string' ||
        !TOKEN.test(name) ||
        typeof record.type !== 'string' ||
        !HEADER_TYPES.has(record.type) ||
        names.has(name.toLowerCase())
      ) {
        return false;
      }
      names.add(name.toLowerCase());
      found.push({ path, name });
    }
    const properties = record.properties;
    if (properties !== null && typeof properties === 'object') {
      for (const [key, child] of Object.entries(properties)) {
        if (!visit(child, [...path, key], reachable)) {
          return false;
        }
      }
    }
    for (const keyword of UNREACHABLE_KEYWORDS) {
      const sub = record[keyword];
      if (sub === undefined) {
        continue;
      }
      const branches = Array.isArray(sub)
        ? sub
        : sub !== null &&
            typeof sub === 'object' &&
            NAMED_SUBSCHEMA_KEYWORDS.has(keyword)
          ? Object.values(sub)
          : [sub];
      if (!branches.every((branch) => visit(branch, path, false))) {
        return false;
      }
    }
    return true;
  };
  return visit(schema, [], true) ? found : undefined;
}

function valueAt(root: unknown, path: string[]): unknown {
  let node = root;
  for (const key of path) {
    if (node === null || typeof node !== 'object') {
      return undefined;
    }
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

function primitiveText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    (!Number.isInteger(value) || Number.isSafeInteger(value))
  ) {
    return String(value);
  }
  return undefined;
}

/** A plain-ASCII field value as is; anything else as `=?base64?…?=` of its UTF-8. */
function fieldValue(text: string): string {
  const plain =
    text.length > 0 &&
    text === text.trim() &&
    !(text.startsWith('=?base64?') && text.endsWith('?=')) &&
    [...text].every((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code === 9 || (code >= 32 && code <= 126);
    });
  return plain
    ? text
    : `=?base64?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}
