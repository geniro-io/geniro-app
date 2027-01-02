import { plural } from '../plural';

/** TWIN: the caption `shutdownStoppedNote` writes. */
export const COMMANDS_STOPPED_CAPTION = 'commands stopped';
/** TWIN: the caption `terminalStoppedNote` writes. */
export const TERMINAL_STOPPED_CAPTION = 'background work stopped';

export interface StoppedCommands {
  /** What happened, which the row says first. */
  cause: string;
  /** What that stopped, counted in words. */
  what: string;
  commands: string[];
}

function namedCommands(list: string): string[] {
  return list
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2));
}

/**
 * TWIN PARSER: `shutdownStoppedNote`'s transcript line in the daemon's
 * `session-replacement-notes.ts`. Rows already stored carry only these words.
 */
export function readStoppedCommands(message: string): StoppedCommands | null {
  const head = /, which stopped (\d+) background commands?:/.exec(message);
  if (head === null) {
    return null;
  }
  const count = Number(head[1]);
  return {
    cause: 'Geniro restarted',
    what: ` and stopped ${plural(count, 'running command', 'running commands')}`,
    commands: namedCommands(message.slice(head.index + head[0].length)),
  };
}

/** TWIN PARSER: `terminalStoppedNote`'s transcript line, beside {@link readStoppedCommands}'s. */
export function readTerminalStopped(message: string): StoppedCommands | null {
  const head =
    /^(.+ was opened in a terminal), (so Geniro stopped [^:\n]+?)[:.](?:\n|$)/.exec(
      message,
    );
  return head === null
    ? null
    : {
        cause: head[1]!,
        what: `, ${head[2]!}`,
        commands: namedCommands(message.slice(head[0].length)),
      };
}
