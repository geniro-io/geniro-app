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
  close: () => void;
}

/** How this app talks to one machine, whoever made it. */
export interface MachineWay {
  /** Names this Mac's access there, so its sessions go with it; null when the machine keeps no such list. */
  readonly accessId: string | null;
  /**
   * A failure that ends once `command` was run on the machine, with the command as this user can type it.
   * `ownUser` for one that must run as the user Geniro works as there, whoever types it.
   */
  asks: (
    problem: string,
    command: string,
    options?: { ownUser: boolean },
  ) => MachineError;
  /** `input` goes to the command's stdin, never onto a command line. */
  run: (
    command: string,
    options: { signal: AbortSignal; input?: string },
  ) => Promise<string>;
  tunnel: (
    remotePort: number,
    onClosed: () => void,
    signal: AbortSignal,
  ) => Promise<Tunnel>;
}
