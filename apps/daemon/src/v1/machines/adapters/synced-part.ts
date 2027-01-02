import type { z } from 'zod';

/** A machine that works for this Mac, and what of this Mac's its chats see. */
export interface SyncedMachine {
  readonly id: string;
  /** The Geniro there. */
  readonly geniroId: string;
  /** For the words the user reads. */
  readonly name: string;
  /** The projects of this Mac its chats there are of, and the one about to start. */
  readonly projects: readonly { id: string; name: string }[];
  readonly teams: readonly string[];
  /** The places of every chat this Mac has or had there, the archived ones too: what was written for one is still taken in. */
  readonly known: {
    readonly projectIds: readonly string[];
    readonly teams: readonly string[];
  };
  /** How many chats of this Mac's are there, the one about to start among them. */
  readonly chats: number;
}

export interface SyncAnswer<Given> {
  /** Taken there one after another; none when nothing differs. */
  readonly gives: readonly Given[];
  /** What the machine has now, for the user: "12 notes". Null when there is nothing. */
  readonly holds: string | null;
  /** What stayed on this Mac, each with why, in a sentence. */
  readonly stayed: readonly string[];
  /** When to look again though nothing changed, epoch ms: something given ends. */
  readonly again?: number | null;
}

/**
 * One kind of what the user keeps on their Mac and works with on a machine
 * too. The same class runs on both ends: the machine says what it has of a
 * Mac's (`read`), the Mac takes in what was changed there and answers with
 * what differs (`answer`), and the machine takes that (`take`). `home` is the
 * Mac's own Geniro: a machine may work for several, and what one gave no other
 * sees.
 */
export abstract class SyncedPart<There, Given> {
  /** As it stands in a path. */
  abstract readonly id: string;
  /** What the setup of a machine calls it; parts of one title are one line there. */
  abstract readonly title: string;
  abstract readonly thereSchema: z.ZodType<There>;
  abstract readonly givenSchema: z.ZodType<Given>;
  /** What the user forbade: no turn is begun from this Mac on a machine that has an older one. */
  readonly mustHold: boolean = false;

  // On the machine.

  abstract read(home: string): Promise<There>;
  /** Done twice, it is done once. */
  abstract take(home: string, given: Given): Promise<void>;
  /** What chats here wrote and that Mac was not heard to have, in words: "2 notes". */
  async unreturned(_home: string): Promise<string[]> {
    return [];
  }
  /** That Mac works with this machine no more: takes out what lies outside its store, which goes after. Answers what it could not put back, in words. */
  async erase(_home: string): Promise<string[]> {
    return [];
  }

  // On the Mac.

  abstract answer(
    there: There,
    machine: SyncedMachine,
  ): Promise<SyncAnswer<Given>>;
  /** Tells of every change here that a machine may have to hear of. */
  abstract onChanged(listener: () => void): () => void;
}

const BATCH_CHARS = 2_000_000;

/** `items` in lots one request carries; one empty lot when there are none. */
export function inLots<Item>(items: readonly Item[]): Item[][] {
  const lots: Item[][] = [[]];
  let size = 0;
  for (const item of items) {
    const chars = JSON.stringify(item).length;
    if (size > 0 && size + chars > BATCH_CHARS) {
      lots.push([]);
      size = 0;
    }
    lots.at(-1)!.push(item);
    size += chars;
  }
  return lots;
}

/** What the machine wrote and this Mac does not take in now, for the user; it stays there. */
export function waiting(
  refused: number,
  one: string,
  where: string,
  mayWrite: boolean,
): string[] {
  return refused === 0
    ? []
    : [
        `${counted(refused, one)} written by chats there ${refused === 1 ? 'waits' : 'wait'} on ${where}: ${
          mayWrite
            ? 'this Mac has no place for it.'
            : 'agents may not write here now.'
        }`,
      ];
}

/** "1 note", "3 notes". */
export function counted(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? '' : 's'}`;
}
