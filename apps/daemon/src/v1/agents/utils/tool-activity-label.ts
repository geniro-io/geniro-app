import { HOST_EXECUTE_TOOL } from '../chat.types';
import { isHostExecuteCall } from './host-execute';
import { hostToolArguments } from './host-tool';
import { asRecord } from './json-util';
import { bareToolName, mcpToolName } from './mcp-tool-name';

/** The most characters of a script's own description the Working row shows. */
export const MAX_ACTIVITY_DESCRIPTION_LENGTH = 80;

/**
 * The phrase the Working row names one of the chat's own tool calls with, for as
 * long as the call is out.
 *
 * geniro's script tool is named by the description its caller wrote for the
 * user to read, one line of it; another geniro tool by its own short name, not
 * the per-run server it is served from; every other tool keeps the name its CLI
 * gave it.
 */
export function toolActivityLabel(
  name: string,
  input: unknown,
  hostServerName: string | null,
): string {
  if (isHostExecuteCall(hostServerName, name)) {
    return (
      scriptDescription(hostToolArguments(input, HOST_EXECUTE_TOOL)) ??
      `running ${HOST_EXECUTE_TOOL}`
    );
  }
  if (
    hostServerName !== null &&
    name.startsWith(mcpToolName(hostServerName, ''))
  ) {
    return `running ${bareToolName(name)}`;
  }
  return `running ${name}`;
}

/** A tool's name where it is an identifier; null for a title, which can be the command itself. */
export function toolIdentifier(name: string | null): string | null {
  return name !== null && /^[\w.:-]+$/.test(name) ? name : null;
}

function scriptDescription(input: unknown): string | null {
  const raw = asRecord(input)?.description;
  if (typeof raw !== 'string') {
    return null;
  }
  const line = raw.replace(/\s+/g, ' ').trim();
  if (line === '') {
    return null;
  }
  return line.length <= MAX_ACTIVITY_DESCRIPTION_LENGTH
    ? line
    : `${line.slice(0, MAX_ACTIVITY_DESCRIPTION_LENGTH - 1).trimEnd()}…`;
}
