import { asArray, asRecord, asString } from '../../../utils/json-util';
import type { AcpPermissionDetails, AcpToolCall } from '../../acp/acp.types';

const NO_ARGUMENTS = 'This call has no arguments.';
const NOT_SENT = 'Cursor did not say what arguments this call has.';
const UNREADABLE = 'Geniro could not read the arguments Cursor sent.';

/** The requests whose title is a fixed phrase around the one argument they have. */
const TITLED: readonly { kind: string; title: RegExp; argument: string }[] = [
  { kind: 'execute', title: /^`([\s\S]+)`$/, argument: 'command' },
  { kind: 'edit', title: /^Delete `([\s\S]+)`$/, argument: 'path' },
  { kind: 'read', title: /^Read `([\s\S]+)`$/, argument: 'path' },
  { kind: 'fetch', title: /^Fetch ([\s\S]+)$/, argument: 'url' },
  { kind: 'search', title: /^Web search: ([\s\S]+)$/, argument: 'query' },
];

/** A sub-agent's web requests, which put the argument in the text instead. */
const WORDED: readonly { title: string; text: RegExp; argument: string }[] = [
  {
    title: 'Allow web search?',
    text: /^Search query: ([\s\S]+)$/,
    argument: 'query',
  },
  {
    title: 'Allow web fetch?',
    text: /^URL: ([\s\S]+)$/,
    argument: 'url',
  },
];

/**
 * What a cursor permission request asks to run. cursor never puts the arguments
 * in `rawInput`: an MCP call has them as a fenced JSON text, a file change as a
 * diff, and every other request names its one argument in the title
 * (`formatOperation` and `requestWebPermission`, 2026.12.23-045d656).
 *
 * What it announced for the call before can still be half written, so it stands
 * (null) only where the request itself says nothing.
 */
export function readCursorPermission(
  call: AcpToolCall,
  content: unknown,
): AcpPermissionDetails | null {
  if (call.name === '' || call.kind === null) {
    return null;
  }
  const titled = titledArgument(call);
  if (titled !== null) {
    return { input: titled };
  }
  const blocks = asArray(content).map(asRecord);
  const [block] = blocks;
  if (block === undefined) {
    return call.rawInput === null ? { input: null, inputNote: NOT_SENT } : null;
  }
  const read =
    blocks.length > 1 || block === null
      ? null
      : call.kind === 'edit'
        ? fileChange(block)
        : wordedArguments(call.name, asString(asRecord(block.content)?.text));
  return read ?? { input: null, inputNote: UNREADABLE };
}

function titledArgument(call: AcpToolCall): Record<string, string> | null {
  for (const { kind, title, argument } of TITLED) {
    const value = call.kind === kind ? title.exec(call.name)?.[1] : undefined;
    if (value !== undefined) {
      return {
        [argument]: kind === 'execute' ? value.replaceAll('\\`', '`') : value,
      };
    }
  }
  return null;
}

function fileChange(
  diff: Record<string, unknown>,
): AcpPermissionDetails | null {
  const path = asString(diff.path);
  const oldText = asString(diff.oldText);
  const newText = asString(diff.newText);
  if (diff.type !== 'diff' || path === null || newText === null) {
    return null;
  }
  return oldText === null
    ? { name: 'Write', input: { file_path: path, content: newText } }
    : {
        name: 'Edit',
        input: { file_path: path, old_string: oldText, new_string: newText },
      };
}

function wordedArguments(
  title: string,
  text: string | null,
): AcpPermissionDetails | null {
  if (text === null) {
    return null;
  }
  const worded = WORDED.find((request) => request.title === title);
  if (worded !== undefined) {
    const value = worded.text.exec(text)?.[1];
    return value === undefined ? null : { input: { [worded.argument]: value } };
  }
  const args = parsedRecord(/^```json\n([\s\S]*)\n```$/.exec(text)?.[1]);
  if (args === null) {
    return null;
  }
  return Object.keys(args).length === 0
    ? { input: null, inputNote: NO_ARGUMENTS }
    : { input: args };
}

function parsedRecord(
  json: string | undefined,
): Record<string, unknown> | null {
  if (json === undefined) {
    return null;
  }
  try {
    return asRecord(JSON.parse(json));
  } catch {
    return null;
  }
}
