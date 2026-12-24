import {
  ProtocolError,
  ProtocolErrorCode,
  type Tool,
} from '@modelcontextprotocol/client';

import { jsonSchemaToTypeScript } from '../json-schema-to-ts';

const CLOSEST_SHOWN = 5;
/** Below this a tool shares no more than a verb with the asked name. */
const CLOSE_SCORE = 2;
const DESCRIPTION_CHARS = 160;
const NAMES_CHARS = 3_000;
const SIGNATURE_CHARS = 2_000;

/** Verbs servers use for one another: a renamed tool often keeps the noun and swaps the verb. */
const SAME_VERBS: readonly (readonly string[])[] = [
  ['get', 'retrieve', 'fetch', 'read'],
  ['list', 'search', 'find', 'query'],
  ['create', 'add'],
  ['update', 'edit', 'set', 'save'],
  ['delete', 'remove'],
];

/** What a server says of arguments it will not take, in the wordings the MCP libraries use. */
const ARGUMENTS_REFUSED =
  /invalid[\s_-]+(?:arguments?|params?|parameters?|input|type)\b|(?:input|argument|parameter)s? validation|validation (?:error|failed)|failed validation|missing (?:required )?(?:argument|parameter|property|field)|is a required (?:property|field)|unrecognized[\s_]keys?|unexpected (?:keyword )?argument|-32602/i;

function singular(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) {
    return `${word.slice(0, -3)}y`;
  }
  if (/(?:ss|ch|sh|x|us)es$/.test(word)) {
    return word.slice(0, -2);
  }
  return word.length > 3 && word.endsWith('s') && !/(?:ss|us|is)$/.test(word)
    ? word.slice(0, -1)
    : word;
}

/** `ListIssues`, `list_issues` and `list-issue` all as `list`, `issue`. */
function wordsOf(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '')
    .map(singular);
}

function closeness(asked: readonly string[], tool: Tool): number {
  const named = wordsOf(tool.name);
  const described = new Set(wordsOf(tool.description ?? ''));
  let score = 0;
  for (const word of asked) {
    const verbs = SAME_VERBS.find((same) => same.includes(word));
    if (named.includes(word)) {
      score += verbs === undefined ? 4 : 1.5;
    } else if (verbs !== undefined) {
      score += named.some((other) => verbs.includes(other)) ? 1 : 0;
    } else if (described.has(word)) {
      score += 2;
    }
  }
  return score;
}

/** The tools whose names, or descriptions, share words with a name no tool has; best first. */
function closestTools(asked: string, tools: readonly Tool[]): Tool[] {
  const words = wordsOf(asked);
  return tools
    .map((tool) => ({ tool, score: closeness(words, tool) }))
    .filter(({ score }) => score >= CLOSE_SCORE)
    .sort(
      (a, b) =>
        b.score - a.score ||
        wordsOf(a.tool.name).length - wordsOf(b.tool.name).length ||
        a.tool.name.localeCompare(b.tool.name),
    )
    .slice(0, CLOSEST_SHOWN)
    .map(({ tool }) => tool);
}

function cut(text: string, chars: number): string {
  return text.length > chars ? `${text.slice(0, chars - 1)}…` : text;
}

function firstLine(description: string | undefined): string {
  const line = (description ?? '').trim().split('\n')[0]?.trim() ?? '';
  return line === '' ? '' : ` — ${cut(line, DESCRIPTION_CHARS)}`;
}

/** As many names as fit, with how many more there are. */
function nameList(names: readonly string[]): string {
  let listed = '';
  for (const [index, name] of names.entries()) {
    if (listed.length + name.length > NAMES_CHARS) {
      return `${listed} and ${names.length - index} more`;
    }
    listed += `${index === 0 ? '' : ', '}${name}`;
  }
  return listed;
}

/**
 * The refusal of a tool name a server does not have: the tools closest to it,
 * or every name when none is close. `nameOf` is the name the reader of the
 * refusal calls a tool by.
 */
export function unknownToolText(
  server: string,
  asked: string,
  tools: readonly Tool[],
  nameOf: (tool: Tool) => string = (tool) => tool.name,
): string {
  const head = `${server} has no tool ${asked}`;
  if (tools.length === 0) {
    return `${head}; it lists no tools`;
  }
  const closest = closestTools(asked, tools);
  return closest.length === 0
    ? `${head}. Its tools: ${nameList(tools.map(nameOf))}`
    : `${head}. Closest:\n${closest
        .map((tool) => `- ${nameOf(tool)}${firstLine(tool.description)}`)
        .join('\n')}`;
}

/** A tool's call as `mcp.describe` words it. */
export function toolSignature(server: string, tool: Tool): string {
  return `mcp.${server}.${tool.name}(input: ${jsonSchemaToTypeScript(tool.inputSchema)})`;
}

/** A call's failure followed by the tool's signature, at most 2000 characters of it. */
export function withSignature(
  failure: string,
  server: string,
  tool: Tool,
): string {
  return `${failure}\n\nIts signature:\n${cut(toolSignature(server, tool), SIGNATURE_CHARS)}`;
}

/**
 * Whether a failed call says the server would not take its arguments. The SDK
 * gives its own check of a tool's answer the same code, which is not that.
 */
export function argumentsRefused(failure: string, raised: unknown): boolean {
  if (/structured content/i.test(failure)) {
    return false;
  }
  return (
    ARGUMENTS_REFUSED.test(failure) ||
    (raised instanceof ProtocolError &&
      raised.code === ProtocolErrorCode.InvalidParams)
  );
}
