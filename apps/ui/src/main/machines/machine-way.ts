import type { Socket } from 'node:net';

/** Why a machine could not be reached: a sentence, and the command that fixes it when one does. */
export class MachineError extends Error {
  constructor(
    message: string,
    readonly fix: string | null = null,
  ) {
    super(message);
  }
}

/** Silence, which the machine's state already says in full. */
export class NoAnswerError extends MachineError {}

/** The connection was there and broke: what was asked of the machine may have been done. */
export class AnswerLostError extends NoAnswerError {}

/** The machine is known, and not where it is reached from here: only the user can say. */
export class AddressNeededError extends MachineError {}

export interface Tunnel {
  /** Whether requests may still go through it. */
  isOpen: () => boolean;
  /** A new connection to the port the tunnel was opened to. */
  connect: () => Socket;
  /** A new connection to another port of the machine's own `localhost`. */
  dial: (port: number) => Socket;
  close: () => void;
}

/** A program of this Mac, to be started in a terminal. */
export interface TerminalProgram {
  file: string;
  args: string[];
}

/** How this app talks to one machine, whoever made it. */
export interface MachineWay {
  /** Names this Mac's access there, so its session goes with it; null for one of the user's own SSH, where the machine's id in the list names it. */
  readonly accessId: string | null;
  /** A failure that ends once `command` was run on the machine, with the command as this user can type it. */
  asks: (problem: string, command: string) => MachineError;
  /** `input` goes to the command's stdin, never onto a command line. */
  run: (
    command: string,
    options: { signal: AbortSignal; input?: string; timeoutMs?: number },
  ) => Promise<string>;
  /** What shows a terminal of the machine with `command` in it. Good for a start within a minute. */
  terminal: (command: string, signal: AbortSignal) => Promise<TerminalProgram>;
  tunnel: (
    remotePort: number,
    onClosed: () => void,
    signal: AbortSignal,
  ) => Promise<Tunnel>;
}
