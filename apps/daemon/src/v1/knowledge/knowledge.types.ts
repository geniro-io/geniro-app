import type { EntityManager } from '@mikro-orm/sqlite';
import { z } from 'zod';

import {
  HOST_KNOWLEDGE_READ_TOOL,
  HOST_KNOWLEDGE_SEARCH_TOOL,
} from '../agents/chat.types';
import type { RunPlace } from '../projects/projects.types';
import { type AgentKind, AgentKindSchema } from '../runs/runs.types';

/**
 * `proposed` is an agent's new document waiting on the user, invisible to every
 * agent; `archived` keeps its handle and text out of every agent's reach.
 */
export const KNOWLEDGE_STATUSES = ['proposed', 'active', 'archived'] as const;
export type KnowledgeStatus = (typeof KNOWLEDGE_STATUSES)[number];

/** What the user's list filters on: `waiting` is anything needing a review. */
export const KNOWLEDGE_LIST_STATUSES = [
  'active',
  'waiting',
  'archived',
] as const;

/** When agents last read a document; one nobody read counts as not read in 30 days. */
export const KNOWLEDGE_READ_FILTERS = [
  'last_7_days',
  'not_30_days',
  'never',
] as const;
export type KnowledgeReadFilter = (typeof KNOWLEDGE_READ_FILTERS)[number];

export const KNOWLEDGE_REVISION_STATUSES = [
  'applied',
  'pending',
  'rejected',
] as const;
export type KnowledgeRevisionStatus =
  (typeof KNOWLEDGE_REVISION_STATUSES)[number];

/** `import`: a document that came with a team's file from another Mac. */
export const KNOWLEDGE_ACTOR_KINDS = [
  'user',
  'agent',
  'analysis',
  'import',
] as const;
export type KnowledgeActorKind = (typeof KNOWLEDGE_ACTOR_KINDS)[number];

export const KNOWLEDGE_AGENT_WRITES = ['review', 'direct', 'off'] as const;

/**
 * A level a run may file under; which project or team is the run's own.
 *
 * TWIN PARSER: `PLACE_LEVELS` in `apps/ui/src/renderer/chats/knowledge-tool-row.tsx`.
 */
export const KNOWLEDGE_PLACE_LEVELS = ['project', 'team', 'global'] as const;
export type KnowledgePlaceLevel = (typeof KNOWLEDGE_PLACE_LEVELS)[number];

export const KNOWLEDGE_BODY_MAX_BYTES = 256 * 1024;
export const KNOWLEDGE_HANDLE_MAX_CHARS = 80;
export const KNOWLEDGE_TITLE_MAX_CHARS = 200;
export const KNOWLEDGE_WHEN_MAX_CHARS = 300;
export const KNOWLEDGE_REASON_MAX_CHARS = 300;
export const KNOWLEDGE_INDEX_MAX_BYTES = 2048;
export const KNOWLEDGE_PENDING_MAX = 20;
export const KNOWLEDGE_REVISIONS_KEPT = 50;
export const KNOWLEDGE_SEARCH_DEFAULT = 10;
export const KNOWLEDGE_SEARCH_MAX = 30;
export const KNOWLEDGE_QUERY_MAX_CHARS = 300;
/** How many rows of a filter the page's search ranks. */
export const KNOWLEDGE_LIST_SEARCH_POOL = 2000;
export const KNOWLEDGE_EDITS_MAX = 50;
export const KNOWLEDGE_LIST_LIMIT_DEFAULT = 50;
export const KNOWLEDGE_LIST_LIMIT_MAX = 200;

/** Lowercase words of any script, digits and single hyphens between them. */
export const KNOWLEDGE_HANDLE_PATTERN =
  /^[\p{Ll}\p{Lm}\p{Lo}\p{M}\p{N}]+(?:-[\p{Ll}\p{Lm}\p{Lo}\p{M}\p{N}]+)*$/u;

/** A document's place on the wire: `project:<id>`, `team:<slug>` or `global`. */
const KnowledgePlaceKeySchema = z
  .string()
  .min(1)
  .max(250)
  .regex(/^(global|project:.+|team:.+)$/);

/** The first line of a run's knowledge index, as its agents read it. */
export const KNOWLEDGE_READ_CALL = `${HOST_KNOWLEDGE_READ_TOOL}({handle: "<name>"})`;
export const KNOWLEDGE_INDEX_PREFACE = `Knowledge index (written or approved by the user — read a body with ${KNOWLEDGE_READ_CALL}, find more with ${HOST_KNOWLEDGE_SEARCH_TOOL}):`;

/**
 * The settings Electron main pushes (`PUT /v1/knowledge/config`); replaces
 * whatever the daemon held.
 *
 * TWIN PARSER: `knowledgeSchema` in `apps/ui/src/main/ipc-schemas.ts`.
 */
export const KnowledgeConfigSchema = z
  .object({
    enabled: z.boolean(),
    agentWrites: z.enum(KNOWLEDGE_AGENT_WRITES),
  })
  .meta({ id: 'KnowledgeConfig' });
export type KnowledgeConfig = z.infer<typeof KnowledgeConfigSchema>;

/** Until Electron's first push: on, and agent writes are saved at once. */
export const DEFAULT_KNOWLEDGE_CONFIG: KnowledgeConfig = {
  enabled: true,
  agentWrites: 'direct',
};

/** Who is writing; provenance comes from here, never from a tool's arguments. */
export type KnowledgeActor =
  | {
      kind: 'agent' | 'analysis';
      runId: string;
      memberId: string;
      agentKind: AgentKind | null;
      model: string | null;
    }
  | { kind: 'user' | 'import' };

/** One document without its body: what lists, the index and visibility read. */
export interface KnowledgeHead {
  id: string;
  handle: string;
  placeKey: string;
  projectId: string | null;
  teamSlug: string | null;
  title: string;
  whenToRead: string;
  bodyBytes: number;
  status: KnowledgeStatus;
  rev: number;
  approvedAt: Date | null;
  /** New chats start with its title while it is active (`listedInNewChats`). */
  listed: boolean;
  sourceActor: KnowledgeActorKind;
  sourceRunId: string | null;
  sourceAgentKind: AgentKind | null;
  sourceModel: string | null;
  lastReadAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Where a knowledge call stands: the place it acts in and who is calling. */
export interface KnowledgeCallScope {
  place: RunPlace;
  actor: KnowledgeActor;
  /** The call named another place than the run's own. */
  elsewhere?: true;
  /** A write reaches the named team's own documents alone, never Global. */
  teamOnly?: true;
}

/** The longest project id or team slug a knowledge call may name. */
export const KNOWLEDGE_PLACE_NAME_MAX_CHARS = 200;

const KnowledgeSourceSchema = z.object({
  actor: z.enum(KNOWLEDGE_ACTOR_KINDS),
  runId: z.string().nullable(),
  agentKind: AgentKindSchema.nullable(),
  model: z.string().nullable(),
});

/** One document without its text: what every listing carries. */
export const KnowledgeHeadSchema = z
  .object({
    id: z.string(),
    handle: z.string(),
    place: z.string(),
    projectId: z.string().nullable(),
    teamSlug: z.string().nullable(),
    title: z.string(),
    whenToRead: z.string(),
    bodyBytes: z.number().int(),
    status: z.enum(KNOWLEDGE_STATUSES),
    rev: z.number().int(),
    /** Revisions waiting on the user's review. */
    pending: z.number().int(),
    source: KnowledgeSourceSchema,
    /** Who wrote the newest of the `pending` revisions, and when. */
    proposal: z
      .object({ source: KnowledgeSourceSchema, createdAt: z.string() })
      .nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
    lastReadAt: z.string().nullable(),
    /** When the user took its text as theirs; null while nobody reviewed it. */
    approvedAt: z.string().nullable(),
    /** New chats start with its title while it is active. */
    listed: z.boolean(),
  })
  .meta({ id: 'KnowledgeHead' });
export type KnowledgeHeadDto = z.infer<typeof KnowledgeHeadSchema>;

export const KnowledgeDocumentSchema = z
  .object({ ...KnowledgeHeadSchema.shape, body: z.string() })
  .meta({ id: 'KnowledgeDocument' });
export type KnowledgeDocumentDto = z.infer<typeof KnowledgeDocumentSchema>;

/**
 * The user's list (`GET /v1/knowledge`), newest edit first and never the body.
 * Absent `place` lists every place; absent `status` lists `active`.
 */
export const KnowledgeListQuerySchema = z.object({
  /** Filed in any of these. */
  place: z
    .preprocess(
      (value) => (typeof value === 'string' ? [value] : value),
      z.array(KnowledgePlaceKeySchema).min(1).max(200).optional(),
    )
    .optional(),
  status: z.enum(KNOWLEDGE_LIST_STATUSES).optional(),
  /** `true`: only what new chats start with. */
  listed: z.enum(['true']).optional(),
  read: z.enum(KNOWLEDGE_READ_FILTERS).optional(),
  q: z.string().trim().min(1).max(KNOWLEDGE_QUERY_MAX_CHARS).optional(),
  /** Exactly this handle, in whichever places hold it. */
  handle: z
    .string()
    .trim()
    .min(1)
    .max(KNOWLEDGE_HANDLE_MAX_CHARS * 4)
    .optional(),
  /** Only what this run's places hold, nearest first. */
  runId: z.string().min(1).max(100).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(KNOWLEDGE_LIST_LIMIT_MAX)
    .optional(),
  /** `next` from the previous page. */
  cursor: z.string().min(1).max(300).optional(),
  /** `read`: only what agents have read, latest read first, in one page. */
  sort: z.enum(['edited', 'read']).optional(),
});
export type KnowledgeListQuery = z.infer<typeof KnowledgeListQuerySchema>;

/**
 * What a run's own `knowledge_search` finds now, for a transcript row whose CLI
 * kept no result text. No query lists what the run sees, nearest first.
 */
export const KnowledgeRunSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(KNOWLEDGE_QUERY_MAX_CHARS).optional(),
  status: z.enum(['active', 'archived']).default('active'),
});

export const KnowledgeRunSearchSchema = z.object({
  documents: z.array(KnowledgeHeadSchema),
});
export type KnowledgeRunSearch = z.infer<typeof KnowledgeRunSearchSchema>;

export const KnowledgeListSchema = z.object({
  documents: z.array(KnowledgeHeadSchema),
  next: z.string().nullable(),
  /** With `q`: what the search left to words while search by meaning is on (a source switched off), else null. */
  meaningNote: z.string().nullable(),
});
export type KnowledgeList = z.infer<typeof KnowledgeListSchema>;

const KnowledgeTextFieldsSchema = z.object({
  title: z
    .string()
    .min(1)
    .max(KNOWLEDGE_TITLE_MAX_CHARS * 4),
  whenToRead: z
    .string()
    .min(1)
    .max(KNOWLEDGE_WHEN_MAX_CHARS * 4),
  body: z
    .string()
    .min(1)
    .max(KNOWLEDGE_BODY_MAX_BYTES * 4),
  handle: z
    .string()
    .min(1)
    .max(KNOWLEDGE_HANDLE_MAX_CHARS * 4)
    .optional(),
});

/** The user's own new document; no `handle` derives one from the title. */
export const KnowledgeCreateSchema = KnowledgeTextFieldsSchema.extend({
  place: KnowledgePlaceKeySchema,
});
export type KnowledgeCreateInput = z.infer<typeof KnowledgeCreateSchema>;

/** The user's edit of a document at the `rev` it was read at. */
export const KnowledgePatchSchema = KnowledgeTextFieldsSchema.extend({
  rev: z.number().int().min(1),
});
export type KnowledgePatch = z.infer<typeof KnowledgePatchSchema>;

/** One find-and-replace of an agent's change. */
export interface KnowledgeEdit {
  find: string;
  replace: string;
}

/** What `knowledge_save` was asked for, read from the model's arguments. */
export interface KnowledgeSaveInput {
  handle?: string;
  rev?: number;
  title?: string;
  whenToRead?: string;
  body?: string;
  edits?: KnowledgeEdit[];
  place?: KnowledgePlaceLevel;
  reason: string;
}

/** A recommendation the user applied, as the store writes it. */
export interface KnowledgeItemWrite {
  kind: 'add' | 'update' | 'retire';
  /** The place key: `project:<id>`, `team:<slug>` or `global`. */
  place: string;
  handle?: string;
  rev?: number;
  title?: string;
  whenToRead?: string;
  /** The whole text as it should read; a retire's is only why it goes. */
  body: string;
  reason: string;
}

export const KNOWLEDGE_REFUSAL_CODES = [
  'KNOWLEDGE_DISABLED',
  'KNOWLEDGE_READ_ONLY',
  'INVALID_DOCUMENT',
  'INVALID_EDITS',
  'CONTAINS_SECRET',
  'NOT_FOUND',
  'NOT_EDITABLE',
  'HANDLE_TAKEN',
  'NO_PROJECT',
  'NO_TEAM',
  'PROPOSAL_STALE',
  'TOO_MANY_PROPOSALS',
  'DUPLICATE_DOCUMENT',
  'KNOWLEDGE_CHANGED',
  'PROPOSAL_MOVED',
] as const;
export type KnowledgeRefusalCode = (typeof KNOWLEDGE_REFUSAL_CODES)[number];

export interface KnowledgeRefusal {
  kind: 'refused';
  code: KnowledgeRefusalCode;
  reason: string;
}

/**
 * `applied` reached the document; `proposed` waits on the user and left it as
 * it was, so an agent is told nothing changed yet.
 */
export type KnowledgeSaveOutcome =
  | {
      kind: 'applied';
      document: KnowledgeDocumentDto;
      created: boolean;
      sameTitle?: KnowledgeHeadDto[];
    }
  | {
      kind: 'proposed';
      document: KnowledgeHeadDto;
      created: boolean;
      sameTitle?: KnowledgeHeadDto[];
    }
  | { kind: 'stale'; current: KnowledgeDocumentDto }
  | KnowledgeCopyOutcome
  | KnowledgeRefusal;

/**
 * A write that found its text already there, so nothing was written:
 * `existing` holds it in the place asked for, `duplicate` where that place's
 * readers already see it, `moveInstead` in another place the call reads, so
 * filing it again would be a copy where only a move was meant, `pending` the
 * same change already waits on review.
 */
export type KnowledgeCopyOutcome =
  | { kind: 'existing'; document: KnowledgeHeadDto }
  | { kind: 'duplicate'; document: KnowledgeHeadDto }
  | { kind: 'moveInstead'; document: KnowledgeHeadDto; target: string }
  | { kind: 'pending'; document: KnowledgeHeadDto };

/** A write that went through to a row or was refused: never a copy found first. */
export type KnowledgeWriteOutcome = Exclude<
  KnowledgeSaveOutcome,
  KnowledgeCopyOutcome
>;

/** What writing a recommendation came to. */
export type KnowledgeItemOutcome =
  KnowledgeWriteOutcome | { kind: 'archived'; document: KnowledgeHeadDto };

export type KnowledgeRead =
  | { kind: 'found'; document: KnowledgeDocumentDto }
  | { kind: 'missing'; similar: string[] };

/** One hit an agent reads: never a body. */
export interface KnowledgeHit {
  id: string;
  handle: string;
  title: string;
  whenToRead: string;
  level: KnowledgePlaceLevel;
  rev: number;
  bodyBytes: number;
  reviewed: boolean;
}

export interface KnowledgeSearchResult {
  hits: KnowledgeHit[];
  /** How many documents the run sees, or match; more than `hits` when cut. */
  total: number;
}

export const KnowledgeRevisionHeadSchema = z
  .object({
    id: z.string(),
    documentId: z.string(),
    rev: z.number().int().nullable(),
    status: z.enum(KNOWLEDGE_REVISION_STATUSES),
    baseRev: z.number().int(),
    title: z.string(),
    whenToRead: z.string(),
    bodyBytes: z.number().int(),
    reason: z.string().nullable(),
    source: KnowledgeSourceSchema.extend({ memberId: z.string().nullable() }),
    createdAt: z.string(),
    decidedAt: z.string().nullable(),
  })
  .meta({ id: 'KnowledgeRevisionHead' });
export type KnowledgeRevisionHeadDto = z.infer<
  typeof KnowledgeRevisionHeadSchema
>;

export const KnowledgeRevisionListSchema = z.object({
  revisions: z.array(KnowledgeRevisionHeadSchema),
});
export type KnowledgeRevisionList = z.infer<typeof KnowledgeRevisionListSchema>;

/** The size of each applied version's change; one that cannot be compared is left out. */
export const KnowledgeRevisionFiguresSchema = z.object({
  figures: z.array(
    z.object({
      revisionId: z.string(),
      added: z.number().int(),
      removed: z.number().int(),
    }),
  ),
});
export type KnowledgeRevisionFigures = z.infer<
  typeof KnowledgeRevisionFiguresSchema
>;

/** One revision whole, with the unified diff against what it was made from. */
export const KnowledgeRevisionDetailSchema = z.object({
  ...KnowledgeRevisionHeadSchema.shape,
  body: z.string(),
  diff: z.string(),
  /** A pending change whose base the document has moved past. */
  stale: z.boolean(),
  /**
   * A pending change proposed while the document stood in this other place:
   * approving it reaches the readers of the place it stands in now, so it is
   * approved again for that place.
   */
  movedFrom: z.string().nullable(),
  /** False when the version it was made from is no longer kept, so `diff` is empty. */
  baseKept: z.boolean(),
  document: KnowledgeHeadSchema,
});
export type KnowledgeRevisionDetail = z.infer<
  typeof KnowledgeRevisionDetailSchema
>;

/**
 * Approving a change; `place` confirms it for where the document stands now,
 * after a move. A request with no body approves it where it was proposed.
 */
export const KnowledgeApproveSchema = z
  .object({ place: KnowledgePlaceKeySchema.optional() })
  .default({});

/** Restoring an old version writes it as a new one, at the `rev` read. */
export const KnowledgeRevisionRestoreSchema = z.object({
  rev: z.number().int().min(1),
});

export const KnowledgeCountsSchema = z.object({
  places: z.array(
    z.object({
      place: z.string(),
      active: z.number().int(),
      waiting: z.number().int(),
      /** New documents an agent proposed, part of `waiting`. */
      proposed: z.number().int(),
      /** Every document filed there, whatever its status. */
      documents: z.number().int(),
    }),
  ),
  active: z.number().int(),
  waiting: z.number().int(),
});
export type KnowledgeCounts = z.infer<typeof KnowledgeCountsSchema>;

/** One document, or every active document of one place. */
export const KnowledgeExportQuerySchema = z
  .object({
    id: z.string().min(1).max(200).optional(),
    place: KnowledgePlaceKeySchema.optional(),
  })
  .refine((query) => (query.id === undefined) !== (query.place === undefined), {
    message: 'name one document or one place',
  });
export type KnowledgeExportQuery = z.infer<typeof KnowledgeExportQuerySchema>;

export const KnowledgeExportSchema = z.object({
  markdown: z.string(),
  count: z.number().int(),
  /** A file name that says what was exported. */
  name: z.string(),
});
export type KnowledgeExport = z.infer<typeof KnowledgeExportSchema>;

export const KnowledgeRemovedSchema = z.object({ deleted: z.boolean() });

/** How many documents naming a handle a move's preview reads before it says the list may be incomplete. */
export const KNOWLEDGE_REFERENCE_SCAN = 1000;

/** How many documents one lifecycle card or call acts on at most. */
export const KNOWLEDGE_MANAGE_MAX = 20;

/**
 * What a move does to a text that names a handle: its readers stop finding
 * the document (`loses`), find another document of that handle instead
 * (`redirects`), or find this document instead of the one they found
 * (`captures`).
 */
export const KNOWLEDGE_REFERENCE_EFFECTS = [
  'loses',
  'redirects',
  'captures',
] as const;
export type KnowledgeReferenceEffect =
  (typeof KNOWLEDGE_REFERENCE_EFFECTS)[number];

/**
 * A kind of chat named by where it stands: in every one of `places` (none:
 * every chat), and in none of `except`.
 */
export const KnowledgeAudienceSchema = z
  .object({ places: z.array(z.string()), except: z.array(z.string()) })
  .meta({ id: 'KnowledgeAudience' });
export type KnowledgeAudience = z.infer<typeof KnowledgeAudienceSchema>;

export const KNOWLEDGE_REFERENCE_KINDS = [
  'document',
  'project',
  'team',
  'overlay',
  'agent',
  'label',
  'task_type',
  'instructions',
] as const;
export type KnowledgeReferenceKind = (typeof KNOWLEDGE_REFERENCE_KINDS)[number];

/** A text that names a handle, and the runs that read it. */
export interface KnowledgeReferenceSource {
  kind: KnowledgeReferenceKind;
  /** The name of the project, team, saved agent, label or task type, or the document's title. */
  label: string;
  /** The id or slug of what holds the text. */
  id: string;
  /** The runs that read it; null when a run of any place may. */
  audience: RunPlace | null;
  handle: string;
}

/** The texts outside this module that may name a handle, for a move's preview. */
export interface KnowledgeReferenceTexts {
  sources: KnowledgeReferenceSource[];
  /** What could not be read, in the user's words. */
  unread: string[];
}

/**
 * A text that names the handle and resolves it differently once the move is
 * made, judged chat by chat with the rule search, read and the index use.
 */
export const KnowledgeReferenceSchema = z
  .object({
    kind: z.enum(KNOWLEDGE_REFERENCE_KINDS),
    label: z.string(),
    id: z.string(),
    /**
     * The place keys a chat must be in to read the referring text, every one
     * of them (a team's overlay: its project and its team); empty for every chat.
     */
    readers: z.array(z.string()),
    effect: z.enum(KNOWLEDGE_REFERENCE_EFFECTS),
    /** Whether every chat that reads the text is affected, or only some. */
    reach: z.enum(['some', 'all']),
  })
  .meta({ id: 'KnowledgeReference' });
export type KnowledgeReference = z.infer<typeof KnowledgeReferenceSchema>;

const KnowledgeHandleSchema = z
  .string()
  .trim()
  .min(1)
  .max(KNOWLEDGE_HANDLE_MAX_CHARS * 4);

/** Where a move would file a document, and under which handle. */
export const KnowledgeMovePreviewQuerySchema = z.object({
  to: KnowledgePlaceKeySchema,
  handle: KnowledgeHandleSchema.optional(),
});
export type KnowledgeMovePreviewQuery = z.infer<
  typeof KnowledgeMovePreviewQuerySchema
>;

/** What moving or renaming a document would change, before anything is written. */
export const KnowledgeMovePreviewSchema = z.object({
  document: KnowledgeHeadSchema,
  from: z.string(),
  to: z.string(),
  handle: z.string(),
  /** The document already stands there under that handle. */
  unchanged: z.boolean(),
  /** The handle is taken there; `suggested` is free. Nothing is overwritten. */
  conflict: z.object({ handle: z.string(), suggested: z.string() }).nullable(),
  /**
   * The chats that find the document only after the move, by any handle; for an
   * archived one, those that would once it is restored.
   */
  gains: z.array(KnowledgeAudienceSchema),
  /** The chats that find it now and would not after the move. */
  loses: z.array(KnowledgeAudienceSchema),
  /** Other places holding the same handle, whose readers read their own instead. */
  shadowedBy: z.array(z.string()),
  /** Documents of the same handle the moved one will hide from its new readers. */
  hides: z.array(z.string()),
  references: z.array(KnowledgeReferenceSchema),
  /** What the preview could not check, in the user's words; empty when it checked everything it knows of. */
  incomplete: z.array(z.string()),
  /** The applied versions before the current one, which move with it and its new readers can read. */
  earlierVersions: z.number().int(),
  /**
   * The state and consequences this preview shows, as one token: a move sent
   * with it is refused, with nothing written, once either has changed.
   */
  consent: z.string(),
});
export type KnowledgeMovePreview = z.infer<typeof KnowledgeMovePreviewSchema>;

/**
 * The user's move or rename of a document, bound to the preview they saw, and
 * the text they changed in the same save: one write, all of it or none.
 */
export const KnowledgeMoveSchema = z
  .object({
    to: KnowledgePlaceKeySchema,
    rev: z.number().int().min(0),
    consent: z.string().min(1).max(128),
    handle: KnowledgeHandleSchema.optional(),
    title: z.string().optional(),
    whenToRead: z.string().optional(),
    body: z.string().optional(),
  })
  .refine(
    (move) =>
      [move.title, move.whenToRead, move.body].every(
        (part) => part === undefined,
      ) ||
      [move.title, move.whenToRead, move.body].every(
        (part) => part !== undefined,
      ),
    { message: 'title, whenToRead and body go together' },
  );

/** The active document the user saw as they confirmed its delete; one that stands otherwise is left alone. */
export const KnowledgeShownSchema = z.object({
  rev: z.number().int().min(0),
  place: KnowledgePlaceKeySchema,
  handle: z.string().min(1).max(KNOWLEDGE_HANDLE_MAX_CHARS),
  indexed: z.boolean(),
});
export type KnowledgeShown = z.infer<typeof KnowledgeShownSchema>;

/** The lifecycle steps the user's card or screen takes on documents. */
export const KNOWLEDGE_MANAGE_ACTIONS = [
  'move',
  'rename',
  'archive',
  'restore',
  'delete',
  'index',
  'search_only',
  'restore_version',
] as const;
export type KnowledgeManageAction = (typeof KNOWLEDGE_MANAGE_ACTIONS)[number];

/**
 * One step on documents, each pinned at the `rev` it was read at (none: as
 * it stands); all of them or none.
 */
export interface KnowledgeManageInput {
  action: KnowledgeManageAction;
  /** `consent`: the token of the state and consequences the user approved (`consentOf`). */
  documents: { id: string; rev?: number; consent?: string }[];
  /** `move`: the place key. */
  to?: string;
  /** `move` or `rename` of one document: the handle it takes. */
  handle?: string;
  /** `restore_version` of one active document: the applied version whose text becomes the newest. */
  version?: number;
  /** `delete` of an active document archives it in the same step. */
  archiveFirst?: true;
  /** `move` or `rename` of one document by the user: its new text, written in the same step. */
  text?: KnowledgeText;
  /** A press on an agent's card: taken only while the user lets agents change knowledge. */
  byAgent?: true;
}

/** A document an agent names by handle in the places its call reaches. */
export interface KnowledgeNamedDocument {
  handle: string;
  status: 'active' | 'archived';
  /** The rev the agent read it at. */
  rev?: number;
}

/** The texts that find a document by its handle, and what of them could not be read. */
export interface KnowledgeMentions {
  references: KnowledgeReference[];
  incomplete: string[];
}

/**
 * What a step on named documents would do, or the first document that is not
 * there (`missing`) or has moved past the rev the agent read (`stale`).
 */
export type KnowledgeNamedPlan =
  | {
      kind: 'plan';
      steps: {
        head: KnowledgeHead;
        changes: boolean;
        /** A move's or a rename's; null for any other step. */
        preview: KnowledgeMovePreview | null;
        /**
         * An archive's or a delete's: the texts that stop finding the document
         * with it, and for one already archived those that would find it again
         * once restored; null for any other step.
         */
        mentions: KnowledgeMentions | null;
        /** The applied versions kept before the current one. */
        earlierVersions: number;
        consent: string;
      }[];
    }
  | { kind: 'missing'; handle: string; status: 'active' | 'archived' }
  | { kind: 'stale'; handle: string; rev: number }
  | KnowledgeRefusal;

/** What a write stores, whoever writes it. */
export interface KnowledgeText {
  title: string;
  whenToRead: string;
  body: string;
}

/** What `knowledge_manage` asks for: documents by handle in the places the call reaches. */
export interface KnowledgeManageArgs {
  action: KnowledgeManageAction;
  /** `archived`: the archived document of that handle, not the active one. */
  documents: { handle: string; rev?: number; archived?: boolean }[];
  /** `move`: `global`, `team:<slug>` or `project:<id>`. */
  to?: string;
  /** `move` or `rename` of one document: the handle it takes. */
  handle?: string;
  /** `restore_version`: the applied version to bring back. */
  version?: number;
  /** Why the step is worth taking, in the agent's words, for the card. */
  reason: string;
  /** `archive` and `delete`: what agents use instead, a file path or the handle of a document; absent, nothing does. */
  replacedBy?: string;
  /** `archive` and `delete`: what of the document nothing else holds. */
  lost?: string;
  /** Another project or team whose documents the call acts on, where the chat may name one. */
  project?: string;
  team?: string;
  /** The places the call reads, set by the tool from the run or the place it named; never an argument. */
  scope?: RunPlace;
}

/**
 * How the teams module lets the store name a team and find the references
 * its library holds.
 */
export interface KnowledgeTeamTexts {
  nameOf(slug: string): Promise<string | null>;
  /** The library's texts naming any of `handles`, and in general words what could not be read. */
  referencesTo(handles: readonly string[]): Promise<KnowledgeReferenceTexts>;
}

/** How the tasks module lets the store find the references its labels' and task types' instructions hold. */
export type KnowledgeLabelTexts = (
  handles: readonly string[],
  em: EntityManager,
) => Promise<KnowledgeReferenceSource[]>;

/**
 * What a lifecycle step came to. `done` names each document as it stands now
 * and where it stood; `unchanged` found every one already so; `stale` names
 * a document that moved past the rev it was pinned at. Nothing is written
 * unless every document can take the step.
 */
export type KnowledgeManageOutcome =
  | {
      kind: 'done';
      documents: { head: KnowledgeHeadDto; from: string; fromHandle: string }[];
      deleted: boolean;
    }
  | {
      kind: 'unchanged';
      documents: KnowledgeHeadDto[];
      /** A delete's documents already gone, by id: an earlier press deleted them. */
      gone: string[];
    }
  | { kind: 'stale'; document: KnowledgeHeadDto }
  | KnowledgeRefusal;

export const KNOWLEDGE_CHANGES = [
  'created',
  'updated',
  'proposed',
  'approved',
  'rejected',
  'archived',
  'restored',
  'deleted',
  'moved',
  'bulk',
] as const;
export type KnowledgeChange = (typeof KNOWLEDGE_CHANGES)[number];

/**
 * One knowledge write, for the gateway's `knowledge_changed` broadcast. Ids and
 * place only: every client re-reads what it shows.
 *
 * TWIN PARSER: `parseKnowledgeChanged` in `apps/ui/src/renderer/daemon-client.ts`.
 */
export interface KnowledgeChangedEvent {
  /** Null for a change to many documents at once (`bulk`). */
  documentId: string | null;
  change: KnowledgeChange;
  place: string | null;
}

/** `knowledge_documents`, its revisions and its FTS table, as Kysely reads them. */
export interface KnowledgeTextDatabase {
  knowledge_documents: {
    rowid: number;
    id: string;
    handle: string;
    place_key: string;
    project_id: string | null;
    team_slug: string | null;
    title: string;
    when_to_read: string;
    body: string;
    body_bytes: number;
    status: KnowledgeStatus;
    rev: number;
    approved_at: number | null;
    search_only: number;
    source_actor: KnowledgeActorKind;
    source_run_id: string | null;
    source_agent_kind: AgentKind | null;
    source_model: string | null;
    last_read_at: number | null;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
  };
  knowledge_revisions: {
    id: string;
    document_id: string;
    rev: number | null;
    status: KnowledgeRevisionStatus;
    place_key: string | null;
    source_actor: KnowledgeActorKind;
    source_run_id: string | null;
    source_agent_kind: AgentKind | null;
    source_model: string | null;
    created_at: number;
  };
  knowledge_fts: {
    rowid: number;
    document_id: string;
    title: string;
    when_to_read: string;
    body: string;
    knowledge_fts: string;
    rank: number;
  };
  sqlite_master: { type: string; name: string };
}
