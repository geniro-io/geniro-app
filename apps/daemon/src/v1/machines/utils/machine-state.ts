import { z } from 'zod';

import { DAEMON_STOP_CAUSES } from '../../../utils/stop-cause';
import type { RunWire } from '../../agents/chat.types';
import {
  BroughtCodeSchema,
  type MachineLink,
  type RunMachine,
} from '../machines.types';

/** Where a chat's code came from. */
const codeSourceSchema = z.object({
  /** The folder of this Mac it was started in. */
  folder: z.string(),
  /** Which folder stood there then, in the words of that process: another at the same path is not written to. */
  checkout: z.string().nullable().default(null),
  /** What its folder there was cut from, in the words of the process that runs git. */
  place: z.record(z.string(), z.unknown()),
  /** The branch its folder there has out, for a folder that is a repository here. */
  branch: z.string().nullable().default(null),
});
export type CodeSource = z.infer<typeof codeSourceSchema>;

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
  /** Kept to cut the chat's folder again after an archive, and to bring its work back. */
  source: codeSourceSchema.nullable().default(null),
  brought: BroughtCodeSchema.nullable().default(null),
  /** Members the user of this Mac let work without a question. Never taken from what the machine says. */
  unattended: z.array(z.string()).default([]),
  /** The flag the user put away here, by its row: the machine is told until it has lowered it. */
  loweredFlag: z.number().int().nullable().default(null),
  /** What was ended there for a finished card: its processes, or its folder with them. */
  ended: z.enum(['processes', 'folder']).nullable().default(null),
  /** Why the machine holds it for the user's choice to continue it. */
  held: z
    .enum([...DAEMON_STOP_CAUSES, 'unknown'])
    .nullable()
    .default(null),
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

/** The folder of this Geniro's own computer a chat stands for: where it works, or where one on another machine was started. */
export function folderHere(run: {
  cwd: string | null;
  remoteState?: string | null;
}): string | null {
  return (
    run.cwd ?? readMachineState(run.remoteState ?? null)?.source?.folder ?? null
  );
}

/** What a chat of another machine was last said to wait on, or to have still running outside a turn. */
export function liveOnItsMachine(
  state: MachineState | null,
): 'waiting' | 'working' | null {
  if (state === null || state.gone) {
    return null;
  }
  const {
    awaiting,
    monitorsOpen = 0,
    shellsOpen = 0,
    subagentsOut = 0,
    scriptWaits = [],
  } = state.wire as Partial<RunWire>;
  if ((awaiting ?? null) !== null) {
    return 'waiting';
  }
  return monitorsOpen + shellsOpen + subagentsOut + scriptWaits.length > 0
    ? 'working'
    : null;
}

/** The branch the folder of a copied chat had out when it was made; null for a chat of this Mac. */
export function branchThere(stored: string | null): string | null {
  return readMachineState(stored)?.source?.branch ?? null;
}

/** Since when the machine of a chat has not answered; null while it does. TWIN: `silentSinceOf` in the renderer's `machine-places.ts`. */
export function machineSilentSince(
  machine: RunMachine,
  links: readonly MachineLink[],
): string | null {
  const link = links.find(({ id }) => id === machine.id);
  if (
    machine.gone ||
    link === undefined ||
    link.state === 'ready' ||
    link.state === 'connecting'
  ) {
    return null;
  }
  return link.silentSince !== null && link.silentSince > machine.heardAt
    ? link.silentSince
    : machine.heardAt;
}

export function machineOf(state: MachineState): RunMachine {
  return {
    id: state.machine.id,
    name: state.machine.name,
    heardAt: state.heardAt,
    gone: state.gone,
    folder: state.source?.folder ?? null,
    brought: state.brought,
    ...(state.held === null ? {} : { held: true }),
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

/** What a machine said of a chat that holds only while the chat stands there. */
const LIVE_FIELDS: readonly string[] = [
  'status',
  'awaiting',
  'holdingFor',
  'holdingUnit',
  'activity',
  'awaitingCalls',
  'rootsWorking',
  'shellsOpen',
  'newestShellOpenedAt',
  'subagentsOut',
  'monitorsOpen',
  'scriptWaits',
  'callsWaiting',
];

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

/** What a machine said of a chat without what holds only while it stands there. */
export function withoutLive(wire: MachineState['wire']): MachineState['wire'] {
  return Object.fromEntries(
    Object.entries(wire).filter(([field]) => !LIVE_FIELDS.includes(field)),
  );
}

/** The row of a copied chat as its machine last said it; this Mac's own word on what is live in one deleted there. */
export function machineWire<Wire extends object>(
  own: Wire,
  state: MachineState,
): Wire {
  return overMachine(
    { ...own, machine: machineOf(state) },
    state.gone ? withoutLive(state.wire) : state.wire,
  );
}
