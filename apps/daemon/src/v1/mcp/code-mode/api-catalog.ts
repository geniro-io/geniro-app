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

/**
 * How a function's index line names its input: the keys it cannot do
 * without, and the entry keys of each list of objects it takes — or `input`.
 */
function indexInput(inputSchema: Record<string, unknown>): string {
  const properties = (inputSchema.properties ?? {}) as Record<string, unknown>;
  const required = requiredKeys(inputSchema);
  const parts = Object.entries(properties).flatMap(([key, property]) => {
    const shape = entryShape(property);
    if (required.includes(key)) {
      return [shape === null ? key : `${key}: ${shape}`];
    }
    return shape === null ? [] : [`${key}?: ${shape}`];
  });
  return parts.length === 0 ? 'input' : `{${parts.join(', ')}}`;
}

/**
 * One line per function, as `execute`'s description lists them: its name and
 * the keys its input needs, short enough that the whole index stays inside
 * the part of the description every CLI passes on. A tool's own hint
 * (`McpTool.indexHint`) widens its line only while `room` characters remain
 * for it, in listing order: a line cut off by the CLI loses the contract
 * after it, so a hint never costs the index its fit.
 */
export function apiIndex(
  functions: ReadonlyMap<string, ApiFunction>,
  room = Number.POSITIVE_INFINITY,
): string {
  let left = room;
  return [...functions.entries()]
    .map(([name, { tool, listing }]) => {
      const plain = `geniro.${name}(${indexInput(listing.inputSchema)})`;
      const hint = tool.indexHint?.(name) ?? null;
      if (hint === null) {
        return plain;
      }
      const hinted = `geniro.${name}(${hint.input ?? indexInput(listing.inputSchema)})${hint.note === undefined ? '' : ` — ${hint.note}`}`;
      const extra = hinted.length - plain.length;
      if (extra > left) {
        return plain;
      }
      left -= extra;
      return hinted;
    })
    .join('\n');
}

/** What `geniro.describe(name)` answers: the function's TypeScript signature and what it resolves with, then the tool's whole description. */
export function describeFunction(name: string, fn: ApiFunction): string {
  const input = jsonSchemaToTypeScript(fn.listing.inputSchema);
  return `geniro.${name}(input: ${input}): Promise<unknown>\n${SCRIPT_RESULT_FORMAT}\n\n${fn.listing.description}`;
}
