import type { AgentWithheldCommand } from '../adapter.types';

const LEADING_COMMAND = /^\/([^\s/]+)(?:\s|$)/;

/**
 * The withheld command a text opens with, or null. Matched without regard to
 * letter case, so no spelling of the name gets past it.
 */
export function withheldCommandIn(
  text: string,
  withheld: readonly AgentWithheldCommand[],
): AgentWithheldCommand | null {
  const name = LEADING_COMMAND.exec(text.trimStart())?.[1]?.toLowerCase();
  if (name === undefined) {
    return null;
  }
  return withheld.find((command) => command.name === name) ?? null;
}

/**
 * `text` with a leading withheld command turned into prose: a line from
 * Geniro goes first, so the CLI no longer reads the message as that command.
 */
export function withWithheldCommandDefused(
  text: string,
  withheld: readonly AgentWithheldCommand[],
): string {
  const command = withheldCommandIn(text, withheld);
  return command === null
    ? text
    : `Geniro did not run /${command.name} as a command. ${command.reason}\n\n${text}`;
}
