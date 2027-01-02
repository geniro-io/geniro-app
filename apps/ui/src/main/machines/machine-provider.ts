import type { Machine, MachineKind } from '../../shared/machines';
import type { ServerSignIns } from './machine-answers';
import type { MachineWay } from './machine-way';

export type NewMachine = Omit<Machine, 'id'>;

export interface MachineWork {
  /** Ends it when the app closes. */
  signal: AbortSignal;
}

/** What an access that was taken back left behind. */
export interface AccessLeft {
  /** The machine did not say that it lets this Mac in no more: what ends that, run there. */
  command: string | null;
  /** The key of this Mac could not be erased here. */
  keyKept: boolean;
  /** What the machine said of the sign-ins it was given; null when it did not say. */
  signIns: ServerSignIns | null;
}

/**
 * One way a machine comes to this app: how it is added, reached and let go of.
 * All that is known of it stands in a folder of its own beside this file; the
 * list and the connections know a machine by these three alone.
 */
export abstract class MachineProvider<Request> {
  abstract readonly kind: MachineKind;

  /** Ends with a machine whose Geniro answered. A failure leaves nothing behind. */
  abstract add(request: Request, work: MachineWork): Promise<NewMachine>;

  /** The machine `add` found stands in the list now. */
  kept(_machine: Pick<Machine, 'access'>): void {}

  /** The app started: what an earlier run began and never finished is finished or taken back. */
  resume(_machines: readonly Machine[]): void {}

  abstract wayTo(machine: Pick<Machine, 'address' | 'access'>): MachineWay;

  /**
   * Takes back what `add` left, there and here, and answers what it could not.
   * Done twice, it is done once, and a machine that does not answer never fails
   * it. `through` is a later access to the same machine, when this one may not
   * work any more.
   */
  abstract remove(
    machine: Pick<Machine, 'id' | 'address' | 'access'>,
    work: MachineWork & { through?: MachineWay },
  ): Promise<AccessLeft>;
}
