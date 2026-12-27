import { REQUIRED_WITH_SYNONYM } from '../../../utils/tool-arg-synonyms';
import { HOST_EXECUTE_TOOL } from '../../agents/chat.types';
import type { McpListContext, McpTool, McpToolListing } from '../mcp.types';
import { jsonSchemaToTypeScript } from './json-schema-to-ts';
import { SCRIPT_RESULT_FORMAT } from './script-result';

/** One function of the `geniro` object: the tool that serves it and what it is listed as. */
export interface ApiFunction {
  tool: McpTool;
  listing: McpToolListing;
}

/**
 * Every tool this asker is offered right now, by name, in listing order —
 * read off each tool's own `list`, so a script reaches exactly what the
 * classic listing would have shown, no more.
 */
export function offeredFunctions(
  tools: readonly McpTool[],
  context: McpListContext,
): Map<string, ApiFunction> {
  const functions = new Map<string, ApiFunction>();
  for (const tool of tools) {
    for (const listing of tool.list(context)) {
      if (listing.name !== HOST_EXECUTE_TOOL) {
        functions.set(listing.name, { tool, listing });
      }
    }
  }
  return functions;
}

/** The keys a schema cannot do without, a key a synonym may stand in for included. */
function requiredKeys(schema: Record<string, unknown>): string[] {
  const listed = new Set(Array.isArray(schema.required) ? schema.required : []);
  const properties = (schema.properties ?? {}) as Record<
    string,
    { description?: unknown }
  >;
  return Object.entries(properties)
    .filter(
      ([key, property]) =>
        listed.has(key) ||
        String(property.description ?? '').includes(REQUIRED_WITH_SYNONYM),
    )
    .map(([key]) => key);
}

/** How many of an entry's required keys an index line names before `…`; `describe` gives the rest. */
const ENTRY_KEYS_SHOWN = 4;

/** A list of objects as `[{its required keys}]`, or null for anything else. */
function entryShape(property: unknown): string | null {
  const items =
    typeof property === 'object' && property !== null
      ? (property as { type?: unknown; items?: unknown }).items
      : undefined;
  if (typeof items !== 'object' || items === null) {
    return null;
  }
  const keys = requiredKeys(items as Record<string, unknown>);
  if (keys.length === 0) {
    return null;
  }
  const shown =
    keys.length > ENTRY_KEYS_SHOWN
      ? [...keys.slice(0, ENTRY_KEYS_SHOWN), '…']
      : keys;
  return `[{${shown.join(', ')}}]`;
}

/** A schema's allowed values as an index line prints them: `"a"|"b"`. */
export function enumChoices(values: readonly unknown[]): string {
  return values.map((value) => JSON.stringify(value)).join('|');
}

/**
 * How a function's index line names its input: the keys it cannot do
 * without, and the entry keys of each list of objects it takes — or `input`.
 */
function indexInput(
  inputSchema: Record<string, unknown>,
  inlineEnums: readonly string[],
): string {
  const properties = (inputSchema.properties ?? {}) as Record<string, unknown>;
  const required = requiredKeys(inputSchema);
  const parts = Object.entries(properties).flatMap(([key, property]) => {
    const shape = entryShape(property);
    if (required.includes(key)) {
      const values = (property as { enum?: unknown }).enum;
      if (inlineEnums.includes(key) && Array.isArray(values)) {
        return [`${key}: ${enumChoices(values)}`];
      }
      return [shape === null ? key : `${key}: ${shape}`];
    }
    return shape === null ? [] : [`${key}?: ${shape}`];
  });
  return parts.length === 0 ? 'input' : `{${parts.join(', ')}}`;
}

/**
 * One line per function of `geniro`, as `execute`'s description lists them:
 * its bare name and the keys its input needs, short enough that the whole
 * index stays inside the part of the description every CLI passes on. A
 * tool's own hint (`McpTool.indexHint`) widens its line.
 */
export function apiIndex(functions: ReadonlyMap<string, ApiFunction>): string {
  return [...functions.entries()]
    .map(([name, { tool, listing }]) => {
      const hint = tool.indexHint?.(name) ?? null;
      const input =
        hint?.input ?? indexInput(listing.inputSchema, hint?.inlineEnums ?? []);
      return `${name}(${input})${hint?.note === undefined ? '' : ` — ${hint.note}`}`;
    })
    .join('\n');
}

/** What `geniro.describe(name)` answers: the function's TypeScript signature and what it resolves with, then the tool's whole description. */
export function describeFunction(name: string, fn: ApiFunction): string {
  const input = jsonSchemaToTypeScript(fn.listing.inputSchema);
  return `geniro.${name}(input: ${input}): Promise<unknown>\n${SCRIPT_RESULT_FORMAT}\n\n${fn.listing.description}`;
}
