/** TWIN: the caption `shutdownStoppedNote` writes. */
export const COMMANDS_STOPPED_CAPTION = 'commands stopped';

export interface StoppedCommands {
  count: number;
  commands: string[];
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
  return {
    count: Number(head[1]),
    commands: message
      .slice(head.index + head[0].length)
      .split('\n')
      .filter((line) => line.startsWith('- '))
      .map((line) => line.slice(2)),
  };
}
