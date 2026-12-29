import { z } from 'zod';

import type { RunMachine } from '../machines.types';

const placeSourceSchema = z.object({
  repositoryUrl: z.string(),
  ref: z.string(),
  folder: z.string(),
});
export type PlaceSource = z.infer<typeof placeSourceSchema>;

/**
 * What this Geniro holds beside its copy of a chat of another machine
 * (`Run.remoteState`). The machine's own row, as its list answered it last, is
 * kept whole: what is live there has no column here.
 */
const MachineStateSchema = z.object({
  machine: z.object({ id: z.string(), name: z.string(), geniroId: z.string() }),
  /** `RunWire` as the machine said it. */
  wire: z.record(z.string(), z.unknown()),
  heardAt: z.string(),
  gone: z.boolean().default(false),
  /** What the machine cut the chat's folder from, to cut it again after an archive. */
  source: placeSourceSchema.nullable().default(null),
  /** A digest of each table besides the rows, as last copied. */
  tables: z.record(z.string(), z.string()).default({}),
});
export type MachineState = z.infer<typeof MachineStateSchema>;

/** Null for a chat of this Mac, and for a column that cannot be read. */
export function readMachineState(stored: string | null): MachineState | null {
  if (stored === null) {
    return null;
  }
  try {
    return MachineStateSchema.parse(JSON.parse(stored));
  } catch {
    return null;
  }
}

export function machineOf(state: MachineState): RunMachine {
  return {
    id: state.machine.id,
    name: state.machine.name,
    heardAt: state.heardAt,
    gone: state.gone,
  };
}

/** What a chat's row says of this Mac alone, whatever machine it runs on. The archive is on both, and here also without its machine once that was removed. */
export const MAC_FIELDS = [
  'location',
  'project',
  'taskId',
  'taskIdentifier',
  'workplace',
  'scheduleId',
  'groupId',
  'pinnedPosition',
  'color',
  'notes',
  'seenAt',
  'lastReadRootSeq',
  'archivedAt',
] as const;

/** What a machine said of a chat, under what this Mac keeps of it. */
export function overMachine<Wire extends object>(
  own: Wire,
  said: object,
): Wire {
  const kept = Object.fromEntries(
    [...MAC_FIELDS, 'machine'].map((field) => [
      field,
      (own as Record<string, unknown>)[field],
    ]),
  );
  return { ...own, ...said, ...kept };
}

/** The row of a copied chat as its machine last said it. */
export function machineWire<Wire extends object>(
  own: Wire,
  state: MachineState,
): Wire {
  return overMachine({ ...own, machine: machineOf(state) }, state.wire);
}
