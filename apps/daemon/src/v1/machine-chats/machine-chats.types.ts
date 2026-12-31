import { z } from 'zod';

import { createChatSchema } from '../agents/dto/chat.dto';
import { ChatAskSchema } from '../machines/machines.types';
import { AgentKindSchema, RunHomeSchema } from '../runs/runs.types';
import { runTeamSchema } from '../teams/dto/teams.dto';
import { TeamSchema } from '../teams/teams.types';

/** What passes between two Geniros of the user's own about one chat. Both sides are this daemon; the format says whether they are close enough. */

export const MachineFactsSchema = z.object({
  format: z.number().int(),
  agents: z.array(AgentKindSchema).describe('CLIs installed on this machine'),
});
export type MachineFacts = z.infer<typeof MachineFactsSchema>;

const rawRowSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.null()]),
);
const digestSchema = z.string().max(64);
const seqSchema = z.number().int().min(0);

export const CopyRequestSchema = z.object({
  format: z.number().int(),
  afterSeq: z.number().int().min(-1),
  messages: digestSchema.describe(
    'Digest of the user’s messages up to afterSeq, as the copy holds them',
  ),
  rows: z
    .array(seqSchema)
    .max(2_000)
    .optional()
    .describe('Rows asked for again, by number'),
  tables: z
    .record(z.string(), digestSchema)
    .nullable()
    .describe(
      'Digests of the tables beside the rows; null asks for the rows alone',
    ),
});
export type CopyRequest = z.infer<typeof CopyRequestSchema>;

const copyFileSchema = z.object({
  path: z.string(),
  size: z.number().int().min(0),
  stamp: z.string(),
});
export type CopyFile = z.infer<typeof copyFileSchema>;

export const CopyPageSchema = z.object({
  format: z.number().int(),
  items: z.array(rawRowSchema),
  more: z.boolean().describe('Rows after these are written already'),
  rewritten: z.array(rawRowSchema).describe('The rows asked for again'),
  messages: z
    .array(z.object({ seq: seqSchema, digest: digestSchema }))
    .nullable()
    .describe('The user’s messages when the two copies differ, else null'),
  run: rawRowSchema,
  wire: z.record(z.string(), z.unknown()).describe('The chat’s row as listed'),
  tables: z
    .array(
      z.object({
        name: z.string(),
        digest: digestSchema,
        rows: z.array(rawRowSchema),
      }),
    )
    .nullable()
    .describe('Tables that differ from the digests given'),
  files: z.array(copyFileSchema).nullable(),
});
export type CopyPage = z.infer<typeof CopyPageSchema>;

const extrasSchema = z.object({
  title: z.string().max(500).optional(),
  taskInstructions: z.string().optional(),
  startedUnattended: z.boolean().optional(),
  openingNote: z.string().optional(),
  startedBy: z
    .object({ keyId: z.string(), keyName: z.string(), digest: z.string() })
    .optional()
    .describe('The access key of a program that asked for the chat'),
});

export const MachineStartSchema = z.object({
  format: z.number().int(),
  home: RunHomeSchema.describe(
    'Whose chat it is: its memory, knowledge and MCP servers are what that Geniro shares',
  ),
  projectInstructions: z
    .string()
    .nullable()
    .describe('The project’s instructions where the chat was started'),
  note: z
    .string()
    .nullable()
    .describe(
      'What the user reads as the chat begins: what of theirs is not there',
    ),
  chat: createChatSchema.and(extrasSchema).optional(),
  team: runTeamSchema
    .and(extrasSchema)
    .and(
      z.object({
        slug: z.string().min(1).max(200),
        typedAt: z.iso
          .datetime()
          .optional()
          .describe('When a person typed its prompt; left out for any other'),
        name: z.string().min(1),
        agentId: z.string().nullable(),
        commitIdentity: z
          .string()
          .nullable()
          .describe('How its members mark their commits, as settled there'),
        team: TeamSchema,
      }),
    )
    .optional(),
});
export type MachineStart = z.infer<typeof MachineStartSchema>;

export const AskedOfChatSchema = z.object({
  id: z.uuid().describe('The same id asked again is answered, not done again'),
  ask: ChatAskSchema,
});
export type AskedOfChat = z.infer<typeof AskedOfChatSchema>;
export const SaidOfChatSchema = z.object({
  said: z.unknown().describe('The answer of whichever service does it'),
});

export const FinishedChatsQuerySchema = z.object({
  runIds: z.array(z.string().min(1).max(200)).max(1_000),
});
export const FinishedChatsSchema = z.object({
  archived: z.array(z.string()),
  unknown: z.array(z.string()).describe('No chat here has this number'),
});
export type FinishedChats = z.infer<typeof FinishedChatsSchema>;

export const OwnChatsSchema = z.object({
  runIds: z
    .array(z.string())
    .describe('Chats begun in the window of this Geniro itself'),
});
export type OwnChats = z.infer<typeof OwnChatsSchema>;

export const CopyFileQuerySchema = z.object({ path: z.string().min(1) });
