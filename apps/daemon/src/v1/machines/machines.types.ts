import { z } from 'zod';

import { AgentKindSchema } from '../runs/runs.types';

/**
 * The language two Geniros speak about a chat one of them keeps a copy of.
 * Raised when an older side could not read a newer one's answer.
 */
export const MACHINE_EXCHANGE_FORMAT = 1;

export const MACHINE_LOCATION_PREFIX = 'machine:';

/** Whether chats can be started on a machine and followed now, as Electron main last saw it. */
export const MachineLinkStateSchema = z
  .enum(['ready', 'connecting', 'no-answer', 'needs-update'])
  .meta({ id: 'MachineLinkState' });
export type MachineLinkState = z.infer<typeof MachineLinkStateSchema>;

/**
 * One machine as Electron main holds it. The port is of this Mac's loopback,
 * and every connection to it is recognised before a byte goes on; the session
 * is the one the machine's window uses. Neither is written anywhere.
 */
export const MachineLinkSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  geniroId: z.string().min(1).max(200),
  state: MachineLinkStateSchema,
  silentSince: z.iso.datetime().nullable(),
  port: z.number().int().min(1).max(65_535).nullable(),
  session: z.string().min(20).max(200).nullable(),
});
export type MachineLink = z.infer<typeof MachineLinkSchema>;

export const MachineLinksConfigSchema = z.object({
  machines: z.array(MachineLinkSchema).max(100),
});
export type MachineLinksConfig = z.infer<typeof MachineLinksConfigSchema>;

export const MachinePlaceSchema = z
  .object({
    location: z
      .string()
      .describe('What a start is given to run there: `machine:<id>`'),
    name: z.string(),
    state: MachineLinkStateSchema,
    silentSince: z
      .string()
      .nullable()
      .describe('Its last answer, while it does not answer'),
    agents: z
      .array(AgentKindSchema)
      .describe('CLIs installed there, as last read'),
  })
  .meta({ id: 'MachinePlace' });
export type MachinePlace = z.infer<typeof MachinePlaceSchema>;

export const MachinePlacesSchema = z.object({
  machines: z.array(MachinePlaceSchema),
});
export type MachinePlaces = z.infer<typeof MachinePlacesSchema>;

/** The machine a chat runs on, on the chat's own row: it names one that was removed since. */
export const RunMachineSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    heardAt: z
      .string()
      .describe('When the machine last said how this chat stands'),
    gone: z
      .boolean()
      .describe('The chat was deleted there; this copy can only be read'),
  })
  .meta({ id: 'RunMachine' });
export type RunMachine = z.infer<typeof RunMachineSchema>;
