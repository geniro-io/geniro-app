import { z } from 'zod';

import {
  SAVED_AGENT_ID_RE,
  SavedAgentChangesSchema,
  SavedAgentSchema,
} from '../agent-library/agent-library.types';
import {
  BasedTeamDefinitionSchema,
  OwnTeamDefinitionSchema,
} from './teams.types';

const EntryIdSchema = z.string().regex(SAVED_AGENT_ID_RE);

/** An agent of its own in a file for another Mac: without the mode, which starts at Ask there. */
export const ExchangedOwnAgentSchema = SavedAgentSchema.omit({
  approval: true,
  configDir: true,
  commitEmail: true,
  mcpRegistryDisabled: true,
}).extend({ id: EntryIdSchema.optional() });
export type ExchangedOwnAgent = z.infer<typeof ExchangedOwnAgentSchema>;

export const ExchangedBasedAgentSchema = z.object({
  id: EntryIdSchema.optional(),
  name: SavedAgentSchema.shape.name,
  basedOn: EntryIdSchema,
  changes: SavedAgentChangesSchema,
});
export type ExchangedBasedAgent = z.infer<typeof ExchangedBasedAgentSchema>;
export type ExchangedAgent = ExchangedOwnAgent | ExchangedBasedAgent;

export const ExchangedOwnTeamSchema = OwnTeamDefinitionSchema.omit({
  project: true,
  insteadOf: true,
}).extend({ id: EntryIdSchema.optional() });
export type ExchangedOwnTeam = z.infer<typeof ExchangedOwnTeamSchema>;

export const ExchangedBasedTeamSchema = BasedTeamDefinitionSchema.omit({
  project: true,
  unread: true,
});
export type ExchangedBasedTeam = z.infer<typeof ExchangedBasedTeamSchema>;

export const ExchangedDocumentSchema = z.object({
  handle: z.string().min(1),
  title: z.string().min(1),
  whenToRead: z.string(),
  body: z.string(),
});
export type ExchangedDocument = z.infer<typeof ExchangedDocumentSchema>;

export const LIBRARY_EXCHANGE_KINDS = ['agent', 'team'] as const;
export const LibraryExchangeKindSchema = z.enum(LIBRARY_EXCHANGE_KINDS);
export type LibraryExchangeKind = z.infer<typeof LibraryExchangeKindSchema>;

export const LibraryExportOptionsSchema = z.object({
  kind: LibraryExchangeKindSchema,
  name: z.string(),
  fileName: z.string(),
  agents: z
    .array(z.object({ id: z.string(), name: z.string(), base: z.boolean() }))
    .describe('Every agent the file holds; base = there only as a base'),
  baseTeam: z.string().nullable(),
  documents: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      bodyBytes: z.number().int(),
      place: z.enum(['team', 'project', 'global']),
      placeName: z.string(),
      reviewed: z.boolean(),
      ticked: z.boolean().describe('Goes with the file unless it is unticked'),
    }),
  ),
});
export type LibraryExportOptions = z.infer<typeof LibraryExportOptionsSchema>;

export const ExportLibrarySchema = z.object({
  kind: LibraryExchangeKindSchema,
  id: z.string().min(1),
  path: z.string().min(1),
  documentIds: z.array(z.string()).default([]),
});
export type ExportLibraryInput = z.infer<typeof ExportLibrarySchema>;

export const LibraryImportItemSchema = z
  .object({
    key: z.string(),
    kind: LibraryExchangeKindSchema,
    main: z.boolean().describe('What the file was exported for'),
    name: z.string().describe('Its name in the file'),
    state: z
      .enum(['same', 'new', 'renamed', 'mine'])
      .describe(
        "same: yours is identical and is used; renamed: added under another name, yours of that name differs; mine: yours is used on the user's word",
      ),
    as: z.string().describe('The name it ends up under in this library'),
    mine: z
      .object({
        id: z.string(),
        name: z.string(),
        refusal: z
          .string()
          .nullable()
          .describe('Why yours cannot be used instead; null when it can'),
      })
      .nullable()
      .describe('Yours of the same name, when it differs'),
    text: z.string().describe('It as the file holds it, YAML'),
  })
  .meta({ id: 'LibraryImportItem' });
export type LibraryImportItem = z.infer<typeof LibraryImportItemSchema>;

export const LibraryImportPreviewSchema = z.object({
  kind: LibraryExchangeKindSchema,
  name: z.string(),
  hash: z.string().describe('The file as read; an import of another refuses'),
  items: z.array(LibraryImportItemSchema),
  documents: z.array(
    z.object({
      title: z.string(),
      whenToRead: z.string(),
      handle: z.string().describe('Its handle in the file'),
      as: z
        .string()
        .describe('The handle it gets here: its own unless that one is taken'),
    }),
  ),
  documentsPlace: z
    .string()
    .nullable()
    .describe('The team its documents land in; null when it carries none'),
  notApplied: z
    .array(z.string())
    .describe('Differences for agents the base team does not have here'),
});
export type LibraryImportPreview = z.infer<typeof LibraryImportPreviewSchema>;

export const PreviewLibraryImportSchema = z.object({
  path: z.string().min(1),
  use: z
    .array(z.string())
    .default([])
    .describe('Keys of the items to replace with yours of the same name'),
});
export const ImportLibrarySchema = PreviewLibraryImportSchema.extend({
  hash: z.string().optional(),
});
export type ImportLibraryInput = z.infer<typeof ImportLibrarySchema>;

export const LibraryImportedSchema = z.object({
  kind: LibraryExchangeKindSchema,
  id: z.string(),
  name: z.string(),
  agents: z.number().int().describe('Agents added'),
  documents: z.number().int(),
});
export type LibraryImported = z.infer<typeof LibraryImportedSchema>;
