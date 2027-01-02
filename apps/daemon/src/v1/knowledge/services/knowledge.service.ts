import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import { overLimit } from '../../../utils/over-limit';
import {
  madeByEarlierPress,
  type RepeatedCreate,
} from '../../../utils/repeated-create';
import {
  anyWordMatchQuery,
  chatTextMatchQuery,
  matchEveryWordElseAny,
} from '../../agents/utils/chat-text-query';
import { eventLoopSlicer } from '../../agents/utils/event-loop-slices';
import {
  hasHiddenText,
  withoutHiddenText,
} from '../../agents/utils/hidden-text';
import { redactSecrets } from '../../diagnostics/utils/redact';
import {
  type DocumentSourceProvider,
  EMBEDDING_MEANING_CANDIDATES,
} from '../../embeddings/embeddings.types';
import { EmbeddingIndexService } from '../../embeddings/services/embedding-index.service';
import { fuseRanks } from '../../embeddings/utils/rrf';
import { MemoryService } from '../../memory/services/memory.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type {
  KnowledgeFate,
  KnowledgeRenamed,
  ProjectKnowledgeRemoval,
  RunPlace,
  RunPlaceFacts,
} from '../../projects/projects.types';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import {
  KnowledgeDocumentDao,
  type KnowledgePageFilter,
} from '../dao/knowledge-document.dao';
import {
  KnowledgeRevisionDao,
  type PendingRevisions,
} from '../dao/knowledge-revision.dao';
import { KnowledgeAddress } from '../entity/knowledge-address.entity';
import { KnowledgeDocument } from '../entity/knowledge-document.entity';
import { KnowledgeRevision } from '../entity/knowledge-revision.entity';
import {
  DEFAULT_KNOWLEDGE_CONFIG,
  KNOWLEDGE_BODY_MAX_BYTES,
  KNOWLEDGE_HANDLE_MAX_CHARS,
  KNOWLEDGE_HANDLE_PATTERN,
  KNOWLEDGE_LIST_LIMIT_DEFAULT,
  KNOWLEDGE_LIST_SEARCH_POOL,
  KNOWLEDGE_MANAGE_MAX,
  KNOWLEDGE_PENDING_MAX,
  KNOWLEDGE_REASON_MAX_CHARS,
  KNOWLEDGE_REFERENCE_SCAN,
  KNOWLEDGE_REVISIONS_KEPT,
  KNOWLEDGE_SEARCH_DEFAULT,
  KNOWLEDGE_SEARCH_MAX,
  KNOWLEDGE_TITLE_MAX_CHARS,
  KNOWLEDGE_WHEN_MAX_CHARS,
  type KnowledgeActor,
  type KnowledgeCallScope,
  type KnowledgeChange,
  type KnowledgeConfig,
  type KnowledgeCopyOutcome,
  type KnowledgeCounts,
  type KnowledgeCreateInput,
  type KnowledgeDocumentDto,
  type KnowledgeExport,
  type KnowledgeExportQuery,
  type KnowledgeHead,
  type KnowledgeHeadDto,
  type KnowledgeHit,
  type KnowledgeItemOutcome,
  type KnowledgeItemWrite,
  type KnowledgeLabelTexts,
  type KnowledgeList,
  type KnowledgeListQuery,
  type KnowledgeManageAction,
  type KnowledgeManageInput,
  type KnowledgeManageOutcome,
  type KnowledgeMentions,
  type KnowledgeMovePreview,
  type KnowledgeMovePreviewQuery,
  type KnowledgeNamedDocument,
  type KnowledgeNamedPlan,
  type KnowledgePatch,
  type KnowledgeRead,
  type KnowledgeReadFilter,
  type KnowledgeReference,
  type KnowledgeReferenceSource,
  type KnowledgeReferenceTexts,
  type KnowledgeRefusal,
  type KnowledgeRefusalCode,
  type KnowledgeRevisionDetail,
  type KnowledgeRevisionFigures,
  type KnowledgeRevisionHeadDto,
  type KnowledgeRevisionList,
  type KnowledgeRunSearch,
  type KnowledgeSaveInput,
  type KnowledgeSaveOutcome,
  type KnowledgeSearchResult,
  type KnowledgeShown,
  type KnowledgeStatus,
  type KnowledgeTeamTexts,
  type KnowledgeText,
  type KnowledgeWriteOutcome,
} from '../knowledge.types';
import {
  audienceChange,
  conditionsOf,
  consentToken,
  mentionsHandle,
  readerContexts,
  readsText,
  referenceEffects,
  resolvedIn,
} from '../utils/knowledge-audience';
import {
  knowledgeEmbeddingChunks,
  knowledgeTextHash,
} from '../utils/knowledge-embedding';
import {
  knowledgeDiff,
  knowledgeDiffFigures,
  knowledgeExportMarkdown,
} from '../utils/knowledge-export';
import { firstHeadOf } from '../utils/knowledge-outcome';
import {
  applyEdits,
  firstHiddenLine,
  freeHandle,
  GLOBAL_PLACE_KEY,
  handleFromTitle,
  importedHandles,
  knowledgeIndexText,
  knowledgePlaceWords,
  levelOfKey,
  listedInNewChats,
  nearestOf,
  placeKeyOf,
  placeKeysOf,
  placeOfKey,
  readersPlaceKeysOf,
} from '../utils/knowledge-text';
import { KnowledgeEventBus } from './knowledge-events.bus';

const USER: KnowledgeActor = { kind: 'user' };

/** The places a call can file a new document in, and who reads each: "A", "A or B", "A, B or C". */
function placeLevels(place: RunPlace, elsewhere: boolean): string {
  const levels = [
    ...(place.projectId === null
      ? []
      : [
          elsewhere
            ? `"project" (whoever works in ${knowledgePlaceWords(placeKeyOf({ projectId: place.projectId, teamSlug: null }))})`
            : `"project" (whoever works in this run's project)`,
        ]),
    ...(place.teamSlug === null
      ? []
      : [
          elsewhere
            ? `"team" (${knowledgePlaceWords(placeKeyOf({ projectId: null, teamSlug: place.teamSlug }))} in every project)`
            : `"team" (this run's team in every project)`,
        ]),
    '"global" (every agent everywhere)',
  ];
  return levels.length === 1
    ? (levels[0] ?? '')
    : `${levels.slice(0, -1).join(', ')} or ${levels.at(-1) ?? ''}`;
}

/** Why a new document that names no place is refused. */
function placeRequired(place: RunPlace, elsewhere: boolean): string {
  return `say who reads it — place: ${placeLevels(place, elsewhere)}. Moving it later takes the user's approval.`;
}

/** A title as two documents are compared by: case and spacing aside. */
function titleKey(title: string): string {
  return title.trim().replace(/\s+/gu, ' ').toLowerCase();
}

/** Why a document that would repeat another is refused, naming the one it repeats. */
function copyReason(document: KnowledgeHeadDto): string {
  if (document.status === 'proposed') {
    return `\`${document.handle}\` in ${knowledgePlaceWords(document.place)} (rev ${document.rev}) already holds this text and waits for the user's review: no agent can read or change it until they approve it. Add no copy and name it in no instruction yet; say in your reply that it waits for the user.`;
  }
  return `\`${document.handle}\` in ${knowledgePlaceWords(document.place)} (rev ${document.rev}) already holds this text: change that document instead of adding a copy.`;
}

/** Similar handles a failed read names. */
const SIMILAR_NAMED = 3;

/** What one lifecycle step writes on one document. */
interface KnowledgeStepChange {
  placeKey?: string;
  handle?: string;
  status?: Exclude<KnowledgeStatus, 'proposed'>;
  indexed?: boolean;
  /** `restore_version`: the applied version whose text becomes the newest. */
  version?: number;
  event: KnowledgeChange;
}

/** What a step does to one document, with the consent a press is held to. */
interface KnowledgeStepPlan {
  row: KnowledgeDocument;
  change: KnowledgeStepChange | null;
  /** A move's or a rename's; null for any other step. */
  preview: KnowledgeMovePreview | null;
  consent: string;
}

/** One document's move or rename, checked against the place it goes to. */
interface KnowledgePlannedMove {
  head: KnowledgeHead;
  to: string;
  handle: string;
  unchanged: boolean;
  conflict: KnowledgeMovePreview['conflict'];
}

/** What the documents moved together are judged against. */
interface KnowledgeMoveSurroundings {
  before: readonly KnowledgeHead[];
  after: readonly KnowledgeHead[];
  sources: readonly KnowledgeReferenceSource[];
  unread: string[];
}

/** A one-document step as the user's single-document routes answer it. */
function headOf1(
  outcome: KnowledgeManageOutcome,
): { kind: 'changed'; head: KnowledgeHeadDto } | KnowledgeRefusal {
  if (outcome.kind === 'refused') {
    return outcome;
  }
  const head = firstHeadOf(outcome);
  return head === null
    ? refused('NOT_FOUND', 'no document')
    : { kind: 'changed', head };
}

/** What settling a removed place did. */
interface PlaceSettled {
  moved: number;
  deleted: number;
  renamed: KnowledgeRenamed[];
}

/**
 * The knowledge store. Every write is made here — the user's and an agent's —
 * and each is serialized, so a handle is taken and a rev compared against a
 * table no other write is changing. What an agent may read goes through
 * {@link visibleHeads}, the one visibility rule.
 */
@Injectable()
export class KnowledgeService implements OnModuleInit {
  private readonly logger = new Logger(KnowledgeService.name);
  private config: KnowledgeConfig = DEFAULT_KNOWLEDGE_CONFIG;
  private configured = false;
  private teamPlace: ((slug: string) => Promise<string | null>) | null = null;
  private teamTexts: KnowledgeTeamTexts | null = null;
  private labelTexts: KnowledgeLabelTexts | null = null;
  private instructionTexts: (() => string | null) | null = null;
  private writes: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly em: EntityManager,
    private readonly documents: KnowledgeDocumentDao,
    private readonly revisionRows: KnowledgeRevisionDao,
    private readonly projects: ProjectDao,
    private readonly scope: ProjectScopeService,
    private readonly memory: MemoryService,
    private readonly events: KnowledgeEventBus,
    @Optional() private readonly embeddings?: EmbeddingIndexService,
  ) {}

  onModuleInit(): void {
    this.embeddings?.registerDocuments(this.embeddingSource());
  }

  async destinationAvailable(
    write: KnowledgeItemWrite,
    reader: RunPlace,
  ): Promise<boolean> {
    if (!this.enabled || write.kind === 'retire') {
      return false;
    }
    const em = this.em.fork();
    const candidates = (await this.visibleHeads(reader, em)).filter(
      (head) =>
        head.placeKey === write.place &&
        (write.handle === undefined || head.handle === write.handle) &&
        (write.title === undefined || head.title === write.title) &&
        (write.whenToRead === undefined ||
          head.whenToRead === write.whenToRead),
    );
    for (const candidate of candidates) {
      const row = await this.documents.getById(candidate.id, em);
      if (
        row?.status === 'active' &&
        row.placeKey === write.place &&
        row.body === write.body
      ) {
        return true;
      }
    }
    return false;
  }

  async activitySince(since: Date) {
    return this.enabled ? this.documents.activitySince(since) : null;
  }

  get enabled(): boolean {
    return this.config.enabled;
  }

  /** Whether `knowledge_save` is on the tool list at all. */
  get agentsMayWrite(): boolean {
    return this.config.enabled && this.config.agentWrites !== 'off';
  }

  setConfig(config: KnowledgeConfig): KnowledgeConfig {
    this.config = { ...config };
    this.configured = true;
    return this.config;
  }

  /**
   * The team a name's documents are kept with: itself, the team it is based
   * on, or null for one the library does not hold. Registered by the teams
   * module, which this module may not import.
   */
  useTeamPlace(lookup: (slug: string) => Promise<string | null>): void {
    this.teamPlace = lookup;
  }

  /** `place` with a team that is based on another put as that other one. */
  private async onBaseTeam<T extends RunPlace>(place: T): Promise<T> {
    const base =
      place.teamSlug === null
        ? null
        : ((await this.teamPlace?.(place.teamSlug)) ?? null);
    return base === null ? place : { ...place, teamSlug: base };
  }

  private async baseKeyOf(key: string): Promise<string> {
    const place = placeOfKey(key);
    return place === null ? key : placeKeyOf(await this.onBaseTeam(place));
  }

  /** Where a tool call on this run stands; a run's place is never an argument. */
  async callScope(
    runId: string,
    memberId: string,
  ): Promise<KnowledgeCallScope> {
    const [place, actor] = await Promise.all([
      this.memory.scopeOf(runId),
      this.memory.actorOf(runId, memberId),
    ]);
    if (actor.kind !== 'agent' && actor.kind !== 'analysis') {
      throw new BadRequestException(
        'KNOWLEDGE_ACTOR',
        `a tool call cannot write as ${actor.kind}`,
      );
    }
    return { place, actor: { ...actor, memberId } };
  }

  /** A place a chat named instead of its own, or why there is no such place. */
  async placeNamed(place: RunPlace): Promise<RunPlace | KnowledgeRefusal> {
    return (
      (await this.refuseUnknownPlace(place, this.em.fork())) ??
      this.onBaseTeam(place)
    );
  }

  /**
   * What a new run keeps of the store for its whole life. Taken once, at
   * creation: it reaches `AgentAdapter.sessionKey`, so a live read would
   * respawn a kept CLI whenever a document changed. Until Electron's first
   * push the daemon holds only the default, which may not be the user's, so a
   * run is created without an index rather than with a setting nobody chose.
   */
  async runSnapshot(
    facts: RunPlaceFacts,
  ): Promise<{ knowledgeIndex: string | null }> {
    if (!this.configured || !this.enabled) {
      return { knowledgeIndex: null };
    }
    try {
      const heads = await this.visibleHeads(await this.scope.placeFor(facts));
      return { knowledgeIndex: knowledgeIndexText(heads) };
    } catch (error) {
      this.logger.warn(
        `knowledge index not read: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { knowledgeIndex: null };
    }
  }

  /** The active documents a run in `place` sees: per handle, the nearest. */
  async visibleHeads(
    place: RunPlace,
    em: EntityManager = this.em.fork(),
  ): Promise<KnowledgeHead[]> {
    return this.nearestHeads(place, 'active', em);
  }

  /** The documents of one status a run in `place` reaches: per handle, the nearest. */
  private async nearestHeads(
    place: RunPlace,
    status: 'active' | 'archived',
    em: EntityManager,
  ): Promise<KnowledgeHead[]> {
    const placeKeys = placeKeysOf(place);
    return nearestOf(
      await this.documents.heads({ placeKeys, statuses: [status] }, em),
      placeKeys,
    );
  }

  /**
   * What a run in `place` sees: everything nearest first with no query, else
   * the best matches. When every term together finds nothing, any term will
   * do, since FTS5 has no Russian stemmer and a form may not match as a prefix.
   */
  async search(
    place: RunPlace,
    query: string | undefined,
    limit: number = KNOWLEDGE_SEARCH_DEFAULT,
    status: 'active' | 'archived' = 'active',
  ): Promise<KnowledgeSearchResult> {
    const em = this.em.fork();
    const cap = Math.min(Math.max(limit, 1), KNOWLEDGE_SEARCH_MAX);
    const hits = await this.visibleMatches(place, query, em, status);
    return { hits: hits.slice(0, cap).map(toHit), total: hits.length };
  }

  /** {@link search} for the run itself, as the transcript reads it back. */
  async runSearch(
    runId: string,
    query: string | undefined,
    status: 'active' | 'archived' = 'active',
  ): Promise<KnowledgeRunSearch> {
    const em = this.em.fork();
    const hits = await this.visibleMatches(
      await this.memory.scopeOf(runId),
      query,
      em,
      status,
    );
    return {
      documents: await this.toHeads(hits.slice(0, KNOWLEDGE_SEARCH_MAX), em),
    };
  }

  private async visibleMatches(
    place: RunPlace,
    query: string | undefined,
    em: EntityManager,
    status: 'active' | 'archived' = 'active',
  ): Promise<KnowledgeHead[]> {
    const heads = await this.nearestHeads(place, status, em);
    const text = query?.trim() ?? '';
    if (text.length === 0) {
      return heads;
    }
    if (status === 'archived') {
      return this.metadataMatches(text, heads, em);
    }
    return this.rankedMatches(text, heads, em);
  }

  /** Of `heads`, what `text` finds, best first: see {@link matchingIds}. */
  private async rankedMatches(
    text: string,
    heads: readonly KnowledgeHead[],
    em: EntityManager,
  ): Promise<KnowledgeHead[]> {
    return inOrder(heads, await this.matchingIds(text, heads, em));
  }

  /**
   * Of archived `heads`, those whose title or when-to-read line `text` finds:
   * an archived text is closed to agents, so neither its words nor their
   * meaning may decide what a search answers.
   */
  private async metadataMatches(
    text: string,
    heads: readonly KnowledgeHead[],
    em: EntityManager,
  ): Promise<KnowledgeHead[]> {
    const ids = heads.map((head) => head.id);
    return inOrder(
      heads,
      await matchEveryWordElseAny(text, (query) =>
        this.documents.matchIds(onlyMetadata(query), ids, em),
      ),
    );
  }

  /**
   * One active document a run in `place` sees, by handle; live, so an edit
   * reaches the next read. Reading stamps `lastReadAt`.
   */
  async read(place: RunPlace, handle: string): Promise<KnowledgeRead> {
    const read = await this.inOneRead(async (em): Promise<KnowledgeRead> => {
      const heads = await this.visibleHeads(place, em);
      const wanted = handle.trim();
      const head =
        heads.find((row) => row.handle === wanted) ?? onlyTitled(heads, wanted);
      const row = head ? await this.documents.getById(head.id, em) : null;
      return row
        ? { kind: 'found', document: await this.toDocument(row, em) }
        : {
            kind: 'missing',
            similar: await this.similar(wanted, heads, em),
          };
    });
    if (read.kind === 'found') {
      await this.documents.touch([read.document.id], new Date());
    }
    return read;
  }

  /**
   * One state of the store for a read that finds a document and then its text:
   * no write lands between the two, so what is returned is what the place
   * allowed. Every statement inside is built on `em`.
   */
  private inOneRead<T>(work: (em: EntityManager) => Promise<T>): Promise<T> {
    return this.em.fork().transactional(work);
  }

  /** An agent's write: see the status rules in `.claude/rules/daemon-knowledge.md`. */
  save(
    actor: KnowledgeActor,
    input: KnowledgeSaveInput,
    place: RunPlace,
    {
      teamOnly = false,
      elsewhere = false,
    }: { teamOnly?: boolean; elsewhere?: boolean } = {},
  ): Promise<KnowledgeSaveOutcome> {
    return this.serialize(() =>
      this.saveNow(actor, input, place, teamOnly, elsewhere),
    );
  }

  /**
   * Whether a recommendation could be written as it stands: its text, its place
   * and the document it acts on. Asked before a card goes up, so the user never
   * applies what the write would refuse.
   */
  async checkRecommended(
    write: KnowledgeItemWrite,
  ): Promise<KnowledgeRefusal | null> {
    const checked = await this.readyToWrite(write, this.em.fork());
    return 'code' in checked ? checked : null;
  }

  /**
   * A recommendation the user applied. Pressing Apply on the card that showed
   * this text is their review, so it is written whatever `agentWrites` says of an
   * agent's own write, and stands approved; only a read-only store refuses it.
   * Its author stays the agent that filed it.
   */
  applyRecommended(
    actor: KnowledgeActor,
    write: KnowledgeItemWrite,
  ): Promise<KnowledgeItemOutcome> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const ready = await this.readyToWrite(write, em);
      if ('code' in ready) {
        return ready;
      }
      const reason = write.reason.slice(0, KNOWLEDGE_REASON_MAX_CHARS);
      if (write.kind === 'add') {
        const taken = new Set([
          ...(await this.documents.handlesIn(ready.key, em)),
          ...(await this.visibleHeads(ready.place, em)).map(
            (head) => head.handle,
          ),
        ]);
        return this.createRow(
          actor,
          ready.text,
          ready.key,
          freeHandle(handleFromTitle(ready.text.title), taken),
          reason,
          em,
          true,
        );
      }
      if (ready.row === null) {
        return refused('NOT_FOUND', `no document ${write.handle} there`);
      }
      if (write.kind === 'update') {
        return this.applyToRow(
          ready.row,
          actor,
          ready.text,
          reason,
          em,
          null,
          true,
        );
      }
      ready.row.status = 'archived';
      await em.flush();
      this.publish(ready.row, 'archived');
      return {
        kind: 'archived',
        document: await this.toHeadDto(ready.row, em),
      };
    });
  }

  private async readyToWrite(
    asked: KnowledgeItemWrite,
    em: EntityManager,
  ): Promise<
    | KnowledgeRefusal
    | {
        key: string;
        place: RunPlace;
        row: KnowledgeDocument | null;
        text: KnowledgeText;
      }
  > {
    if (!this.agentsMayWrite) {
      return refused(
        'KNOWLEDGE_READ_ONLY',
        'the user has knowledge off or read-only for agents',
      );
    }
    const write = { ...asked, place: await this.baseKeyOf(asked.place) };
    const place = placeOfKey(write.place);
    if (place === null) {
      return refused('INVALID_DOCUMENT', `no place ${write.place}`);
    }
    const unknown = await this.refuseUnknownPlace(place, em);
    if (unknown) {
      return unknown;
    }
    if (write.kind === 'add') {
      const text = {
        title: write.title ?? '',
        whenToRead: write.whenToRead ?? '',
        body: write.body,
      };
      const invalid = refuseInvalid(text);
      if (invalid) {
        return invalid;
      }
      const copy = await this.copyOf(text.body, write.place, em);
      return copy
        ? refused('DUPLICATE_DOCUMENT', copyReason(copy.document))
        : { key: write.place, place, row: null, text };
    }
    const head = (
      await this.documents.heads(
        { placeKeys: [write.place], statuses: ['active'] },
        em,
      )
    ).find((entry) => entry.handle === write.handle);
    const row = head ? await this.documents.getById(head.id, em) : null;
    if (!row) {
      return refused('NOT_FOUND', `no document ${write.handle} there`);
    }
    if (write.rev !== row.rev) {
      return refused(
        'INVALID_DOCUMENT',
        `${row.handle} is at rev ${row.rev} now, not ${write.rev} — read it again`,
      );
    }
    const text = {
      title: write.title ?? row.title,
      whenToRead: write.whenToRead ?? row.whenToRead,
      body: write.kind === 'update' ? write.body : row.body,
    };
    return refuseInvalid(text) ?? { key: write.place, place, row, text };
  }

  /** One page of the user's list. */
  async list(query: KnowledgeListQuery): Promise<KnowledgeList> {
    const em = this.em.fork();
    const limit = query.limit ?? KNOWLEDGE_LIST_LIMIT_DEFAULT;
    const status = query.status ?? 'active';
    const runKeys =
      query.runId === undefined
        ? undefined
        : placeKeysOf(await this.memory.scopeOf(query.runId));
    const named = query.place;
    const filter = {
      placeKeys:
        runKeys === undefined || named === undefined
          ? (runKeys ?? named)
          : runKeys.filter((key) => named.includes(key)),
      listed: query.listed === 'true',
      ...readWindow(query.read),
      handle: query.handle,
      statuses:
        query.handle !== undefined && query.status === undefined
          ? (['active', 'proposed', 'archived'] as const)
          : status === 'waiting'
            ? []
            : [status],
      waitingIds:
        status === 'waiting'
          ? [...(await this.revisionRows.pendingCounts(null, em)).keys()]
          : undefined,
    };
    if (query.q !== undefined) {
      const pool = await this.documents.page(
        { ...filter, limit: KNOWLEDGE_LIST_SEARCH_POOL },
        em,
      );
      const ranked = await this.rankedMatches(query.q, pool, em);
      return {
        documents: await this.toHeads(ranked.slice(0, limit), em),
        next: null,
        meaningNote: this.meaningNote(),
      };
    }
    if (query.sort === 'read') {
      const read = await this.documents.page(
        { ...filter, byRead: true, limit },
        em,
      );
      return {
        documents: await this.toHeads(read, em),
        next: null,
        meaningNote: null,
      };
    }
    const heads = await this.documents.page(
      { ...filter, before: parseCursor(query.cursor), limit },
      em,
    );
    const last = heads.at(-1);
    const ordered = runKeys
      ? heads.toSorted(
          (a, b) => runKeys.indexOf(a.placeKey) - runKeys.indexOf(b.placeKey),
        )
      : heads;
    return {
      documents: await this.toHeads(ordered, em),
      next:
        heads.length === limit && last
          ? `${last.updatedAt.getTime()}_${last.id}`
          : null,
      meaningNote: null,
    };
  }

  /** What a search leaves to words while search by meaning is on, or null. */
  meaningNote(): string | null {
    return this.embeddings?.meaningNote('knowledge') ?? null;
  }

  /** One document by id, whatever its status or place — the user's read. */
  async get(id: string): Promise<KnowledgeDocumentDto | null> {
    const em = this.em.fork();
    const row = await this.documents.getById(id, em);
    return row ? this.toDocument(row, em) : null;
  }

  async counts(): Promise<KnowledgeCounts> {
    const em = this.em.fork();
    const rows = await this.documents.countsByPlace(em);
    const pending = await this.revisionRows.pendingCounts(null, em);
    const heads =
      pending.size === 0
        ? []
        : await this.documents.heads({ statuses: ['active'] }, em);
    const places = new Map<
      string,
      Omit<KnowledgeCounts['places'][number], 'place'>
    >();
    const entry = (place: string) => {
      const held = places.get(place) ?? {
        active: 0,
        waiting: 0,
        proposed: 0,
        documents: 0,
      };
      places.set(place, held);
      return held;
    };
    for (const row of rows) {
      const held = entry(row.placeKey);
      held.documents += row.count;
      if (row.status === 'active') {
        held.active += row.count;
      } else if (row.status === 'proposed') {
        held.waiting += row.count;
        held.proposed += row.count;
      }
    }
    for (const head of heads) {
      if (pending.has(head.id)) {
        entry(head.placeKey).waiting += 1;
      }
    }
    const list = [...places].map(([place, counts]) => ({ place, ...counts }));
    return {
      places: list,
      active: list.reduce((sum, row) => sum + row.active, 0),
      waiting: list.reduce((sum, row) => sum + row.waiting, 0),
    };
  }

  /**
   * The user's own new document, filed where the user chose. The press may be
   * repeated: the document one of its presses already made is the answer, as it stands.
   */
  create(
    raw: KnowledgeCreateInput & RepeatedCreate,
    origin?: 'user',
  ): Promise<KnowledgeWriteOutcome>;
  create(
    raw: KnowledgeCreateInput,
    origin: 'lesson',
  ): Promise<KnowledgeSaveOutcome>;
  create(
    raw: KnowledgeCreateInput,
    origin: 'import',
  ): Promise<KnowledgeWriteOutcome>;
  create(
    { id, earlierIds, ...raw }: KnowledgeCreateInput & RepeatedCreate,
    origin: 'user' | 'lesson' | 'import' = 'user',
  ): Promise<KnowledgeSaveOutcome> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const before = await madeByEarlierPress({ id, earlierIds }, (sent) =>
        this.documents.getOne({ id: sent }, { filters: false }, em),
      );
      if (before.made !== null) {
        return {
          kind: 'applied',
          document: await this.toDocument(before.made, em),
          created: false,
        };
      }
      const input = {
        ...withoutHiddenCharacters(raw),
        place: await this.baseKeyOf(raw.place),
      };
      const invalid = refuseInvalid(input);
      if (invalid) {
        return invalid;
      }
      const place = placeOfKey(input.place);
      if (place === null) {
        return refused('INVALID_DOCUMENT', `no place ${input.place}`);
      }
      // An import files its documents before the team they come with.
      const unknown =
        origin === 'import' ? null : await this.refuseUnknownPlace(place, em);
      if (unknown) {
        return unknown;
      }
      if (origin === 'lesson') {
        const copy = await this.copyOf(input.body, input.place, em);
        if (copy) {
          return copy;
        }
      }
      const taken = await this.documents.handlesIn(input.place, em);
      const asked = input.handle?.trim();
      // An import's handle is a wish: a taken one gets the next free one.
      const handle = origin === 'import' ? undefined : asked;
      if (handle !== undefined) {
        const bad = refuseBadHandle(handle, taken);
        if (bad) {
          return bad;
        }
      }
      return this.createRow(
        origin === 'import' ? { kind: 'import' } : USER,
        input,
        input.place,
        handle ?? importedHandles([asked ?? input.title], taken)[0]!,
        null,
        em,
        false,
        before.id,
      );
    });
  }

  /** The handles an import into `place` gives these, as {@link create} will. */
  async importHandles(
    place: string,
    wanted: readonly string[],
  ): Promise<string[]> {
    const key = await this.baseKeyOf(place);
    return importedHandles(
      wanted,
      await this.documents.handlesIn(key, this.em.fork()),
    );
  }

  /**
   * The user's edit at the `rev` it was read at. A proposed document is
   * approved or rejected first, and an archived one restored first.
   */
  edit(id: string, raw: KnowledgePatch): Promise<KnowledgeWriteOutcome> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const patch = withoutHiddenCharacters(raw);
      const row = await this.documents.getById(id, em);
      if (!row) {
        return refused('NOT_FOUND', `no document ${id}`);
      }
      if (row.status !== 'active') {
        return refused(
          'NOT_EDITABLE',
          row.status === 'archived'
            ? 'restore the document before editing it'
            : 'approve or reject the proposal before editing it',
        );
      }
      if (patch.rev !== row.rev) {
        return { kind: 'stale', current: await this.toDocument(row, em) };
      }
      const invalid = refuseInvalid(patch);
      if (invalid) {
        return invalid;
      }
      const handle = patch.handle?.trim();
      if (handle !== undefined && handle !== row.handle) {
        const bad = refuseBadHandle(
          handle,
          await this.documents.handlesIn(row.placeKey, em),
        );
        if (bad) {
          return bad;
        }
        await this.leaveAddress(row, em);
        row.handle = handle;
      }
      return this.applyToRow(row, USER, patch, null, em);
    });
  }

  /** Archive or restore; the user's only, and never on a proposed document. */
  async setStatus(
    id: string,
    status: 'active' | 'archived',
  ): Promise<{ kind: 'changed'; head: KnowledgeHeadDto } | KnowledgeRefusal> {
    return headOf1(
      await this.manage({
        action: status === 'archived' ? 'archive' : 'restore',
        documents: [{ id }],
      }),
    );
  }

  /**
   * Put an active document into every new run's knowledge index, or keep it
   * to search only. The index lists only documents the user wrote or took in.
   */
  async setIndexed(
    id: string,
    indexed: boolean,
  ): Promise<{ kind: 'changed'; head: KnowledgeHeadDto } | KnowledgeRefusal> {
    return headOf1(
      await this.manage({
        action: indexed ? 'index' : 'search_only',
        documents: [{ id }],
      }),
    );
  }

  /** Permanently delete an archived document and its revisions. */
  remove(id: string): Promise<KnowledgeManageOutcome> {
    return this.manage({ action: 'delete', documents: [{ id }] });
  }

  /**
   * Archive an active document and delete it for good in one step, as the
   * user saw it when they confirmed; one that stands otherwise is left alone.
   */
  archiveAndDelete(
    id: string,
    { rev, place, handle, indexed }: KnowledgeShown,
  ): Promise<KnowledgeManageOutcome> {
    return this.manage({
      action: 'delete',
      archiveFirst: true,
      documents: [
        {
          id,
          rev,
          consent: stepConsent(
            {
              id,
              rev,
              place,
              currentHandle: handle,
              status: 'active',
              indexed,
            },
            'delete',
          ),
        },
      ],
    });
  }

  /**
   * One lifecycle step on documents, each pinned at the `rev` it was read at
   * (none pinned reads it as it stands) and, where it carries one, at the
   * `consent` the user approved — its state and what the step does to it:
   * every document takes it, or none does. The one way the user's screen and
   * an agent's pressed card move, rename, archive, restore, delete or index a
   * document. `archiveFirst` lets a delete take an active document, archiving
   * it in the same step; `text` writes the user's own text change in the same
   * write as their move; `byAgent` is taken only while the user lets agents
   * change knowledge, read here after the step's turn in the queue came. A
   * delete of a document already gone answers `unchanged`, so a press repeated
   * after a lost answer deletes nothing else. Everything the step writes and
   * the answer it gives are one transaction: a failure means nothing changed.
   */
  manage(input: KnowledgeManageInput): Promise<KnowledgeManageOutcome> {
    return this.serialize(async () => {
      const em = this.em.fork();
      if (
        input.documents.length === 0 ||
        input.documents.length > KNOWLEDGE_MANAGE_MAX
      ) {
        return refused(
          'INVALID_DOCUMENT',
          `name 1–${KNOWLEDGE_MANAGE_MAX} documents`,
        );
      }
      const pinned: {
        row: KnowledgeDocument;
        consent: string | undefined;
      }[] = [];
      const gone: string[] = [];
      for (const pin of input.documents) {
        const row = await this.documents.getById(pin.id, em);
        if (!row) {
          if (input.action === 'delete') {
            gone.push(pin.id);
            continue;
          }
          return refused('NOT_FOUND', `no document ${pin.id}`);
        }
        if (row.status === 'proposed') {
          return refused(
            'NOT_EDITABLE',
            'approve or reject the proposal instead',
          );
        }
        if (pin.rev !== undefined && pin.rev !== row.rev) {
          return { kind: 'stale', document: await this.toHeadDto(row, em) };
        }
        pinned.push({ row, consent: pin.consent });
      }
      const rows = pinned.map(({ row }) => row);
      const plan = await this.planOf(input, rows, em);
      if ('code' in plan) {
        return plan;
      }
      const changed = plan.find(
        ({ consent }, index) =>
          pinned[index]?.consent !== undefined &&
          pinned[index].consent !== consent,
      );
      if (changed !== undefined) {
        return refused(
          'KNOWLEDGE_CHANGED',
          `${changed.row.handle} or what this step does to it changed since it was shown; nothing was written — check it again`,
        );
      }
      const text = await this.stepText(input, rows, em);
      if (text !== null && 'code' in text) {
        return text;
      }
      if (input.byAgent === true && !this.agentsMayWrite) {
        return refused(
          'KNOWLEDGE_READ_ONLY',
          'the user no longer lets agents change knowledge',
        );
      }
      const changing = plan.flatMap(({ row, change }) =>
        change === null
          ? []
          : [{ row, change, from: row.placeKey, fromHandle: row.handle }],
      );
      if (changing.length === 0 && text === null) {
        return {
          kind: 'unchanged',
          documents: await this.toHeads(rows.map(headOf), em),
          gone,
        };
      }
      const planned = rows.map(headOf);
      const targets = [
        ...new Set(changing.flatMap(({ change }) => change.placeKey ?? [])),
      ];
      if (input.action === 'delete') {
        const deletedHeads = await this.toHeads(
          changing.map(({ row }) => headOf(row)),
          em,
        );
        const ids = changing.map(({ row }) => row.id);
        const outdated = await em.transactional(async (tx) => {
          const drift = await this.driftSince(planned, targets, tx);
          if (drift !== null) {
            return drift;
          }
          await this.revisionRows.deleteForDocuments(ids, tx);
          await this.dropAddresses(planned, tx);
          for (const id of ids) {
            await this.documents.hardDeleteById(id, tx);
          }
          return null;
        });
        if (outdated !== null) {
          return outdated;
        }
        for (const { row } of changing) {
          this.publish(row, 'deleted');
        }
        await this.forgetVectors(ids);
        return {
          kind: 'done',
          documents: changing.map(({ from, fromHandle }, index) => ({
            from,
            fromHandle,
            head: deletedHeads[index] as KnowledgeHeadDto,
          })),
          deleted: true,
        };
      }
      const rewritten = text === null ? undefined : rows[0];
      const written =
        changing.length > 0
          ? changing
          : rows.map((row) => ({
              row,
              from: row.placeKey,
              fromHandle: row.handle,
            }));
      const rewrote = new Set([
        ...(rewritten === undefined ? [] : [rewritten]),
        ...changing
          .filter(({ change }) => change.version !== undefined)
          .map(({ row }) => row),
      ]);
      const heads = await em.transactional(async (tx) => {
        const drift = await this.driftSince(planned, targets, tx);
        if (drift !== null) {
          return drift;
        }
        for (const { row, change } of changing) {
          await this.applyStep(row, change, tx);
        }
        if (rewritten !== undefined && text !== null) {
          this.stageText(rewritten, USER, text, null, tx);
        }
        await tx.flush();
        for (const { row } of written) {
          if (rewrote.has(row)) {
            await this.revisionRows.trim(row.id, KNOWLEDGE_REVISIONS_KEPT, tx);
          }
        }
        return this.toHeads(
          written.map(({ row }) => headOf(row)),
          tx,
        );
      });
      if ('code' in heads) {
        return heads;
      }
      for (const { row, change } of changing) {
        this.publish(row, change.event);
      }
      if (rewritten !== undefined) {
        this.publish(rewritten, 'updated');
      }
      return {
        kind: 'done',
        documents: written.map(({ from, fromHandle }, index) => ({
          from,
          fromHandle,
          head: heads[index] as KnowledgeHeadDto,
        })),
        deleted: false,
      };
    });
  }

  /**
   * What moving (or renaming in place) a document to `to` would change:
   * who gains and loses it, a handle conflict with a free one to take
   * instead, the documents of the same handle that win or lose against it,
   * the references that resolve differently, what could not be checked, and
   * the consent token a move must be sent with.
   */
  async movePreview(
    id: string,
    query: KnowledgeMovePreviewQuery,
  ): Promise<KnowledgeMovePreview | KnowledgeRefusal> {
    const em = this.em.fork();
    const head = await this.documents.headById(id, em);
    if (head === null) {
      return refused('NOT_FOUND', `no document ${id}`);
    }
    const target = await this.targetOf(head, query.to, query.handle, em);
    if ('code' in target) {
      return target;
    }
    const [preview] = await this.previewsOf(
      [{ head, to: query.to, ...target }],
      em,
    );
    return preview as KnowledgeMovePreview;
  }

  /**
   * The document a run in `place` reaches by handle: the nearest of
   * `status`, or with none named the nearest active one, else the nearest
   * archived one. Never a proposed one.
   */
  async reachable(
    place: RunPlace,
    handle: string,
    status?: 'active' | 'archived',
    em: EntityManager = this.em.fork(),
  ): Promise<KnowledgeHead | null> {
    const wanted = handle.trim();
    for (const each of status === undefined
      ? (['active', 'archived'] as const)
      : [status]) {
      const found = (await this.nearestHeads(place, each, em)).find(
        (head) => head.handle === wanted,
      );
      if (found) {
        return found;
      }
    }
    return null;
  }

  /**
   * What an agent's step would do to the documents it names from `place`,
   * writing nothing: each document found, what the step makes of it and the
   * consent a card pins, all read in one turn of the write queue, so a card's
   * words and its consent tell of the same state.
   */
  planNamed(
    place: RunPlace,
    named: readonly KnowledgeNamedDocument[],
    step: Omit<KnowledgeManageInput, 'documents'>,
  ): Promise<KnowledgeNamedPlan> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const rows: KnowledgeDocument[] = [];
      for (const { handle, status, rev } of named) {
        const head = await this.reachable(place, handle, status, em);
        const row = head && (await this.documents.getById(head.id, em));
        if (!row) {
          return { kind: 'missing', handle, status };
        }
        if (rev !== undefined && rev !== row.rev) {
          return { kind: 'stale', handle, rev: row.rev };
        }
        rows.push(row);
      }
      const plan = await this.planOf({ ...step, documents: [] }, rows, em);
      if ('code' in plan) {
        return plan;
      }
      const mentions =
        step.action === 'archive' || step.action === 'delete'
          ? await this.mentionsOf(
              plan.flatMap(({ row, change }) =>
                change === null ? [] : [headOf(row)],
              ),
              em,
            )
          : null;
      const steps = [];
      for (const { row, change, preview, consent } of plan) {
        const head = headOf(row);
        steps.push({
          head,
          changes: change !== null,
          preview,
          mentions: mentions?.get(head.id) ?? null,
          earlierVersions: await this.earlierVersionsOf(head, em),
          consent,
        });
      }
      return { kind: 'plan', steps };
    });
  }

  /**
   * Which texts find each of `leaving` by its handle and would not once all of
   * them are gone; an archived one is judged as if it were active. A text that
   * leaves with them counts for none.
   */
  private async mentionsOf(
    leaving: readonly KnowledgeHead[],
    em: EntityManager,
  ): Promise<Map<string, KnowledgeMentions>> {
    const ids = new Set(leaving.map((head) => head.id));
    const handles = [...new Set(leaving.map((head) => head.handle))];
    if (handles.length === 0) {
      return new Map();
    }
    const active = await this.documents.heads(
      { handles, statuses: ['active'] },
      em,
    );
    const staying = active.filter((head) => !ids.has(head.id));
    const { sources, unread } = await this.referenceSourcesOf(handles, em);
    return new Map(
      leaving.map((head) => {
        const naming = sources.filter(
          (source) => source.handle === head.handle && !ids.has(source.id),
        );
        const before = head.status === 'active' ? active : [...staying, head];
        return [
          head.id,
          {
            references: referencesAmong(
              naming,
              contextsOf([head.placeKey], [head.handle], before, naming),
              head.id,
              before,
              staying,
            ),
            incomplete: unread,
          },
        ];
      }),
    );
  }

  private async earlierVersionsOf(
    head: KnowledgeHead,
    em: EntityManager,
  ): Promise<number> {
    return (await this.revisionRows.heads(head.id, em)).filter(
      (revision) =>
        revision.status === 'applied' &&
        revision.rev !== null &&
        revision.rev < head.rev,
    ).length;
  }

  /** How a card names a place: Global, a team or a project by its name. */
  async placeLabel(key: string): Promise<string> {
    const place = placeOfKey(key);
    if (place?.projectId) {
      const project = await this.projects.getById(
        place.projectId,
        this.em.fork(),
      );
      return `project ${project?.name ?? place.projectId}`;
    }
    if (place?.teamSlug) {
      const name = await this.teamTexts?.nameOf(place.teamSlug);
      return `team ${name ?? place.teamSlug}`;
    }
    return 'Global';
  }

  /**
   * How the teams module lets a move name a team and find the references its
   * library holds; this module may not import it.
   */
  useTeamTexts(source: KnowledgeTeamTexts): void {
    this.teamTexts = source;
  }

  /** How the tasks module lets a step find the references its labels and task types hold. */
  useLabelTexts(source: KnowledgeLabelTexts): void {
    this.labelTexts = source;
  }

  /**
   * How the app-settings module lets a move find the user's own instructions,
   * from the copy Electron main pushed; null until it has pushed one.
   */
  useInstructionTexts(source: () => string | null): void {
    this.instructionTexts = source;
  }

  /**
   * What a step does to each of its documents, or why it is refused: the one
   * reading behind a card's words, the consent it pins and the check a press
   * is held to.
   */
  private async planOf(
    input: KnowledgeManageInput,
    rows: readonly KnowledgeDocument[],
    em: EntityManager,
  ): Promise<KnowledgeStepPlan[] | KnowledgeRefusal> {
    const steps = await this.stepsOf(input, rows, em);
    if ('code' in steps) {
      return steps;
    }
    if (input.action !== 'move' && input.action !== 'rename') {
      return steps.map(({ row, change }) => ({
        row,
        change,
        preview: null,
        consent: stepConsent(stateOf(headOf(row)), input.action, input.version),
      }));
    }
    const previews = await this.previewsOf(
      steps.map(({ row, change }) => ({
        head: headOf(row),
        to: change?.placeKey ?? row.placeKey,
        handle: change?.handle ?? row.handle,
        unchanged: change === null,
        conflict: null,
      })),
      em,
    );
    return steps.map(({ row, change }, index) => {
      const preview = previews[index] as KnowledgeMovePreview;
      return { row, change, preview, consent: preview.consent };
    });
  }

  /**
   * What moving documents together changes, each judged against the places all
   * of them end in: a text that moves in the same step is read from where it
   * lands. An archived document is read by nobody, so it hides nothing, and
   * whom it `gains` reads it only once it is restored. A move whose handle is
   * taken cannot be made as it stands, so it changes nothing yet.
   */
  private async previewsOf(
    moves: readonly KnowledgePlannedMove[],
    em: EntityManager,
  ): Promise<KnowledgeMovePreview[]> {
    const moving = new Map(
      moves
        .filter((move) => !move.unchanged && move.conflict === null)
        .map((move) => [move.head.id, move]),
    );
    const handles = [
      ...new Set(
        [...moving.values()].flatMap(({ head, handle }) => [
          head.handle,
          handle,
        ]),
      ),
    ];
    const before =
      handles.length === 0
        ? []
        : await this.documents.heads({ handles, statuses: ['active'] }, em);
    const after = before.map((other): KnowledgeHead => {
      const move = moving.get(other.id);
      return move === undefined
        ? other
        : { ...other, placeKey: move.to, handle: move.handle };
    });
    const { sources, unread } =
      handles.length === 0
        ? { sources: [], unread: [] }
        : await this.referenceSourcesOf(handles, em);
    const landed = sources.map((source): KnowledgeReferenceSource => {
      const move =
        source.kind === 'document' ? moving.get(source.id) : undefined;
      return move === undefined
        ? source
        : { ...source, audience: placeOfKey(move.to) };
    });
    const previews: KnowledgeMovePreview[] = [];
    for (const move of moves) {
      previews.push(
        await this.previewOf(
          move,
          { before, after, sources: landed, unread },
          em,
        ),
      );
    }
    return previews;
  }

  private async previewOf(
    { head, to, handle, unchanged, conflict }: KnowledgePlannedMove,
    { before, after, sources, unread }: KnowledgeMoveSurroundings,
    em: EntityManager,
  ): Promise<KnowledgeMovePreview> {
    const own = [...new Set([head.handle, handle])];
    const stays = unchanged || conflict !== null;
    const active = head.status === 'active';
    const naming = stays
      ? []
      : sources.filter(
          (source) => own.includes(source.handle) && source.id !== head.id,
        );
    const contexts = contextsOf([head.placeKey, to], own, before, naming);
    const references = referencesAmong(
      naming,
      contexts,
      head.id,
      before,
      after,
    );
    const shadowedBy = new Set<string>();
    const hides = new Set<string>();
    if (!stays && active) {
      for (const context of contexts) {
        if (!placeKeysOf(context).includes(to)) {
          continue;
        }
        const now = resolvedIn(after, handle, context);
        const was = resolvedIn(before, handle, context);
        if (now !== null && now.id !== head.id) {
          shadowedBy.add(now.placeKey);
        } else if (now?.id === head.id && was !== null && was.id !== head.id) {
          hides.add(was.placeKey);
        }
      }
    }
    const restored = active
      ? after
      : [...after, { ...head, placeKey: to, handle }];
    const readers = stays
      ? { gains: [], loses: [] }
      : audienceChange(
          contexts,
          (context) => resolvedIn(before, head.handle, context)?.id === head.id,
          (context) => resolvedIn(restored, handle, context)?.id === head.id,
        );
    const shown = {
      from: head.placeKey,
      to,
      handle,
      unchanged,
      conflict,
      ...readers,
      shadowedBy: [...shadowedBy],
      hides: [...hides],
      references,
      incomplete: unread,
      earlierVersions: await this.earlierVersionsOf(head, em),
    };
    return {
      document: await this.headDtoOf(head, em),
      ...shown,
      consent: consentToken({
        ...stateOf(head),
        ...shown,
        references: references.map((entry) => JSON.stringify(entry)).sort(),
        found: contexts
          .flatMap((context) =>
            own.map((name) =>
              JSON.stringify([
                context.projectId,
                context.teamSlug,
                name,
                resolvedIn(before, name, context)?.id ?? null,
                resolvedIn(after, name, context)?.id ?? null,
              ]),
            ),
          )
          .sort(),
      }),
    };
  }

  /** The user's text a move writes with it, checked as an edit is; null with none. */
  private async stepText(
    input: KnowledgeManageInput,
    rows: readonly KnowledgeDocument[],
    em: EntityManager,
  ): Promise<KnowledgeText | KnowledgeRefusal | null> {
    if (input.text === undefined) {
      return null;
    }
    const row = rows[0];
    if (
      row === undefined ||
      rows.length !== 1 ||
      (input.action !== 'move' && input.action !== 'rename')
    ) {
      return refused(
        'INVALID_DOCUMENT',
        'a text change goes with the move of one document',
      );
    }
    if (row.status !== 'active') {
      return refused('NOT_EDITABLE', 'restore the document before editing it');
    }
    const text = withoutHiddenCharacters(input.text);
    const invalid = refuseInvalid(text);
    if (invalid) {
      return invalid;
    }
    if (
      text.title === row.title &&
      text.whenToRead === row.whenToRead &&
      text.body === row.body
    ) {
      return null;
    }
    const to =
      input.action === 'move' ? (input.to ?? row.placeKey) : row.placeKey;
    return (await this.duplicateDocument(to, text, row.id, em)) ?? text;
  }

  /**
   * The texts that name any of `handles` — other documents, projects'
   * instructions, the texts of teams, saved agents, labels and task types, and
   * the user's own instructions — and what could not be read.
   */
  private async referenceSourcesOf(
    handles: readonly string[],
    em: EntityManager,
  ): Promise<KnowledgeReferenceTexts> {
    const sources: KnowledgeReferenceSource[] = [];
    const unread: string[] = [];
    const projects = await this.projects.listAll(em);
    const instructions = this.instructionTexts?.() ?? null;
    if (instructions === null) {
      unread.push(
        'your custom instructions, which the app has not handed to the background service yet',
      );
    }
    for (const handle of handles) {
      const words = handle.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      if (words.length > 0) {
        const { texts, cut } = await this.documents.matchingTexts(
          `"${words.join(' ')}"`,
          KNOWLEDGE_REFERENCE_SCAN,
          em,
        );
        if (cut) {
          unread.push(
            `documents past the first ${KNOWLEDGE_REFERENCE_SCAN} that mention ${handle}`,
          );
        }
        for (const text of texts) {
          const audience = placeOfKey(text.placeKey);
          if (
            audience !== null &&
            mentionsHandle(`${text.whenToRead}\n${text.body}`, handle)
          ) {
            sources.push({
              kind: 'document',
              label: text.title,
              id: text.id,
              audience,
              handle,
            });
          }
        }
      }
      for (const project of projects) {
        if (
          mentionsHandle(
            `${project.description ?? ''}\n${project.instructions ?? ''}`,
            handle,
          )
        ) {
          sources.push({
            kind: 'project',
            label: project.name,
            id: project.id,
            audience: { projectId: project.id, teamSlug: null },
            handle,
          });
        }
      }
      if (instructions !== null && mentionsHandle(instructions, handle)) {
        sources.push({
          kind: 'instructions',
          label: 'Your custom instructions',
          id: 'custom-instructions',
          audience: null,
          handle,
        });
      }
    }
    if (this.teamTexts) {
      const teams = await this.teamTexts.referencesTo(handles);
      sources.push(...teams.sources);
      unread.push(...teams.unread);
    } else {
      unread.push('the teams’ texts, which could not be read');
    }
    if (this.labelTexts) {
      sources.push(...(await this.labelTexts(handles, em)));
    } else {
      unread.push(
        'the instructions of labels and task types, which could not be read',
      );
    }
    return { sources, unread: [...new Set(unread)] };
  }

  /** Where a move of `head` lands, or why it cannot. */
  private async targetOf(
    head: Pick<KnowledgeHead, 'id' | 'placeKey' | 'handle'>,
    to: string,
    wanted: string | undefined,
    em: EntityManager,
  ): Promise<
    | {
        handle: string;
        unchanged: boolean;
        conflict: { handle: string; suggested: string } | null;
      }
    | KnowledgeRefusal
  > {
    const place = placeOfKey(to);
    if (place === null) {
      return refused('INVALID_DOCUMENT', `no place ${to}`);
    }
    const unknown = await this.refuseUnknownPlace(place, em);
    if (unknown) {
      return unknown;
    }
    const handle = wanted?.trim() ?? head.handle;
    if (
      [...handle].length > KNOWLEDGE_HANDLE_MAX_CHARS ||
      !KNOWLEDGE_HANDLE_PATTERN.test(handle)
    ) {
      return refuseBadHandle(handle, new Set()) as KnowledgeRefusal;
    }
    const unchanged = to === head.placeKey && handle === head.handle;
    const taken = await this.documents.handlesIn(to, em);
    if (to === head.placeKey) {
      taken.delete(head.handle);
    }
    return {
      handle,
      unchanged,
      conflict:
        !unchanged && taken.has(handle)
          ? { handle, suggested: freeHandle(handle, taken) }
          : null,
    };
  }

  /**
   * Why a planned step may no longer be written: a place it files into is
   * gone, or one of its documents is not as it was planned. Asked inside the
   * write's own transaction, since a project is deleted, with its documents
   * settled, outside this store's queue.
   */
  private async driftSince(
    planned: readonly KnowledgeHead[],
    targets: readonly string[],
    tx: EntityManager,
  ): Promise<KnowledgeRefusal | null> {
    for (const target of targets) {
      const place = placeOfKey(target);
      const gone = place && (await this.refuseUnknownPlace(place, tx));
      if (gone) {
        return gone;
      }
    }
    for (const head of planned) {
      const now = await this.documents.headById(head.id, tx);
      if (
        now === null ||
        now.rev !== head.rev ||
        now.placeKey !== head.placeKey ||
        now.handle !== head.handle ||
        now.status !== head.status
      ) {
        return refused(
          'KNOWLEDGE_CHANGED',
          `${head.handle} changed while this was being written; nothing was written — check it again`,
        );
      }
    }
    return null;
  }

  /** What each document of a step would become, or why the step is refused. */
  private async stepsOf(
    input: KnowledgeManageInput,
    rows: readonly KnowledgeDocument[],
    em: EntityManager,
  ): Promise<
    | { row: KnowledgeDocument; change: KnowledgeStepChange | null }[]
    | KnowledgeRefusal
  > {
    if (
      input.handle !== undefined &&
      (rows.length !== 1 ||
        (input.action !== 'move' && input.action !== 'rename'))
    ) {
      return refused(
        'INVALID_DOCUMENT',
        'a new handle is given to one document at a time, when it moves or is renamed',
      );
    }
    if (
      (input.version !== undefined) !== (input.action === 'restore_version') ||
      (input.action === 'restore_version' && rows.length !== 1)
    ) {
      return refused(
        'INVALID_DOCUMENT',
        'restore_version brings back one version of one document, and only it names a version',
      );
    }
    const steps: {
      row: KnowledgeDocument;
      change: KnowledgeStepChange | null;
    }[] = [];
    const landing = new Set<string>();
    for (const row of rows) {
      const step = await this.stepOf(input, row, em);
      if ('code' in step) {
        return step;
      }
      if (step.change?.placeKey !== undefined) {
        const key = `${step.change.placeKey}\u0000${step.change.handle}`;
        if (landing.has(key)) {
          return refused(
            'HANDLE_TAKEN',
            `two of these documents would both be ${step.change.handle} in ${knowledgePlaceWords(step.change.placeKey)}`,
          );
        }
        landing.add(key);
      }
      steps.push({ row, change: step.change });
    }
    return steps;
  }

  private async stepOf(
    input: KnowledgeManageInput,
    row: KnowledgeDocument,
    em: EntityManager,
  ): Promise<{ change: KnowledgeStepChange | null } | KnowledgeRefusal> {
    switch (input.action) {
      case 'move':
      case 'rename': {
        const to = input.action === 'move' ? input.to : row.placeKey;
        if (to === undefined) {
          return refused('INVALID_DOCUMENT', 'a move names the place to go to');
        }
        if (input.action === 'rename' && input.handle === undefined) {
          return refused('INVALID_DOCUMENT', 'a rename names the new handle');
        }
        const target = await this.targetOf(row, to, input.handle, em);
        if ('code' in target) {
          return target;
        }
        if (target.conflict !== null) {
          return refused(
            'HANDLE_TAKEN',
            `${target.handle} is taken in ${knowledgePlaceWords(to)}; nothing was overwritten — give this document another handle there, such as ${target.conflict.suggested}`,
          );
        }
        return {
          change: target.unchanged
            ? null
            : { placeKey: to, handle: target.handle, event: 'moved' },
        };
      }
      case 'archive':
        return {
          change:
            row.status === 'archived'
              ? null
              : { status: 'archived', event: 'archived' },
        };
      case 'restore':
        return {
          change:
            row.status === 'active'
              ? null
              : { status: 'active', event: 'restored' },
        };
      case 'delete':
        return row.status === 'archived' || input.archiveFirst === true
          ? { change: { event: 'deleted' } }
          : refused(
              'NOT_EDITABLE',
              'only an archived document is deleted for good',
            );
      case 'restore_version': {
        if (row.status !== 'active') {
          return refused(
            'NOT_EDITABLE',
            'restore the document before bringing back a version of it',
          );
        }
        const version = input.version as number;
        if (version === row.rev) {
          return { change: null };
        }
        const kept = await this.revisionRows.appliedAt(row.id, version, em);
        return kept === null
          ? refused(
              'NOT_FOUND',
              `no version ${version} of ${row.handle} is kept — knowledge_read with history lists the versions kept`,
            )
          : { change: { version, event: 'updated' } };
      }
      case 'index':
      case 'search_only': {
        if (row.status !== 'active') {
          return refused('NOT_EDITABLE', 'restore the document first');
        }
        const indexed = input.action === 'index';
        return {
          change:
            listedInNewChats(row.approvedAt, row.searchOnly) === indexed
              ? null
              : { indexed, event: indexed ? 'approved' : 'updated' },
        };
      }
    }
  }

  private async applyStep(
    row: KnowledgeDocument,
    change: KnowledgeStepChange,
    em: EntityManager,
  ): Promise<void> {
    if (change.version !== undefined) {
      const kept = await this.revisionRows.appliedAt(
        row.id,
        change.version,
        em,
      );
      if (kept !== null) {
        this.stageText(row, USER, kept, null, em, kept);
      }
    }
    if (change.placeKey !== undefined && change.handle !== undefined) {
      await this.leaveAddress(row, em);
      await this.revisionRows.keepPendingPlace([row.id], row.placeKey, em);
      const place = placeOfKey(change.placeKey) ?? {
        projectId: null,
        teamSlug: null,
      };
      row.placeKey = change.placeKey;
      row.projectId = place.projectId;
      row.teamSlug = place.teamSlug;
      row.handle = change.handle;
    }
    if (change.status !== undefined) {
      row.status = change.status;
    }
    if (change.indexed !== undefined) {
      row.searchOnly = !change.indexed;
      if (change.indexed && row.approvedAt === null) {
        row.approvedAt = new Date();
        const current = await this.revisionRows.appliedAt(row.id, row.rev, em);
        if (current) {
          current.approvedAt = row.approvedAt;
        }
      }
    }
  }

  /**
   * Stages `row` as the last document to leave the address it stands under,
   * in the stead of an earlier one: an address has one last owner.
   */
  private async leaveAddress(
    row: KnowledgeDocument,
    em: EntityManager,
  ): Promise<void> {
    const { placeKey, handle } = row;
    const left =
      (await em.findOne(KnowledgeAddress, { placeKey, handle })) ??
      new KnowledgeAddress();
    left.documentId = row.id;
    left.placeKey = placeKey;
    left.handle = handle;
    em.persist(left);
  }

  /** Newest first, without bodies. */
  async revisions(documentId: string): Promise<KnowledgeRevisionList> {
    const rows = await this.revisionRows.heads(documentId, this.em.fork());
    return { revisions: rows.map(toRevisionHead) };
  }

  /** What each applied version added and removed, so a history needs no version's text. */
  async revisionFigures(documentId: string): Promise<KnowledgeRevisionFigures> {
    const document = await this.documents.headById(documentId, this.em.fork());
    const heads = await this.revisionRows.heads(documentId, this.em.fork());
    const slice = eventLoopSlicer();
    const figures: KnowledgeRevisionFigures['figures'] = [];
    for (const { id, baseRev, status } of heads) {
      if (document === null || status !== 'applied') {
        continue;
      }
      const em = this.em.fork();
      const row = await this.revisionRows.getById(id, em);
      const base = await this.revisionRows.appliedAt(documentId, baseRev, em);
      if (row !== null && (base !== null || baseRev === 0)) {
        const size = knowledgeDiffFigures(document.handle, base, row);
        if (size !== null) {
          figures.push({ revisionId: id, ...size });
        }
      }
      await slice();
    }
    return { figures };
  }

  /** One revision whole, with the diff from the version it was made against. */
  async revision(id: string): Promise<KnowledgeRevisionDetail | null> {
    const em = this.em.fork();
    const row = await this.revisionRows.getById(id, em);
    const document = row
      ? await this.documents.headById(row.documentId, em)
      : null;
    if (!row || !document) {
      return null;
    }
    const base = await this.revisionRows.appliedAt(
      row.documentId,
      row.baseRev,
      em,
    );
    const baseKept = base !== null || row.baseRev === 0;
    return {
      ...toRevisionHead(row),
      body: row.body,
      diff: baseKept ? knowledgeDiff(document.handle, base, row) : '',
      baseKept,
      stale: row.status === 'pending' && row.baseRev !== document.rev,
      movedFrom: row.status === 'pending' ? movedFromOf(row, document) : null,
      document: toHeadWire(
        document,
        (await this.revisionRows.pendingOf([document.id], em)).get(document.id),
      ),
    };
  }

  /**
   * Publish a proposal, refused when the document has moved past what it was
   * made against: approving it would overwrite newer text unseen. One made
   * while the document stood in another place is approved only with `place`
   * naming where it stands now, since its readers are not the ones it was
   * proposed for; a `place` it no longer stands in is refused whatever place
   * it was proposed in.
   */
  approve(revisionId: string, place?: string): Promise<KnowledgeWriteOutcome> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const found = await this.pendingRevision(revisionId, em);
      if ('code' in found) {
        return found;
      }
      const { revision, row } = found;
      if (row.status === 'archived') {
        return refused(
          'NOT_EDITABLE',
          'restore the document before approving the change',
        );
      }
      if (revision.baseRev !== row.rev) {
        return refused(
          'PROPOSAL_STALE',
          `the document moved on to rev ${row.rev} after this was proposed against rev ${revision.baseRev}`,
        );
      }
      const movedFrom = movedFromOf(revision, row);
      if (place === undefined ? movedFrom !== null : place !== row.placeKey) {
        return refused(
          'PROPOSAL_MOVED',
          place === undefined
            ? `this change was proposed while ${row.handle} was in ${knowledgePlaceWords(movedFrom ?? row.placeKey)}; it is in ${knowledgePlaceWords(row.placeKey)} now, so approve it again for that place`
            : `${row.handle} is in ${knowledgePlaceWords(row.placeKey)} now, not in ${knowledgePlaceWords(place)}; look at the change again before approving it there`,
        );
      }
      const now = new Date();
      row.rev += 1;
      row.title = revision.title;
      row.whenToRead = revision.whenToRead;
      row.body = revision.body;
      row.bodyBytes = revision.bodyBytes;
      row.status = 'active';
      row.approvedAt = now;
      stampSource(row, revision);
      revision.status = 'applied';
      revision.rev = row.rev;
      revision.placeKey = row.placeKey;
      revision.decidedAt = now;
      revision.approvedAt = now;
      const document = await this.writeTrimmed(row, em);
      this.publish(row, 'approved');
      return { kind: 'applied', document, created: false };
    });
  }

  /**
   * Turn a proposal down. A proposed document goes with it, which frees its
   * handle; a change stays on the record, marked rejected.
   */
  reject(
    revisionId: string,
  ): Promise<{ kind: 'rejected'; deleted: boolean } | KnowledgeRefusal> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const found = await this.pendingRevision(revisionId, em);
      if ('code' in found) {
        return found;
      }
      const { revision, row } = found;
      if (row.status === 'proposed') {
        await this.hardDelete(row.id, em);
        this.publish(row, 'rejected');
        return { kind: 'rejected', deleted: true };
      }
      revision.status = 'rejected';
      revision.decidedAt = new Date();
      await this.writeTrimmed(row, em);
      this.publish(row, 'rejected');
      return { kind: 'rejected', deleted: false };
    });
  }

  /** Write an old version as the newest one, at the `rev` the user read. */
  restoreRevision(
    revisionId: string,
    rev: number,
  ): Promise<KnowledgeWriteOutcome> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const old = await this.revisionRows.getById(revisionId, em);
      const row = old ? await this.documents.getById(old.documentId, em) : null;
      if (!old || !row || old.status !== 'applied') {
        return refused('NOT_FOUND', `no version ${revisionId} to restore`);
      }
      if (row.status !== 'active') {
        return refused(
          'NOT_EDITABLE',
          'restore the document before restoring a version of it',
        );
      }
      if (rev !== row.rev) {
        return { kind: 'stale', current: await this.toDocument(row, em) };
      }
      return this.applyToRow(row, USER, old, null, em, old);
    });
  }

  /** Markdown of one document or of a place's active documents. */
  async exportMarkdown(
    query: KnowledgeExportQuery,
  ): Promise<KnowledgeExport | null> {
    const em = this.em.fork();
    if (query.id !== undefined) {
      const row = await this.documents.getById(query.id, em);
      if (!row) {
        return null;
      }
      return {
        markdown: knowledgeExportMarkdown([row]),
        count: 1,
        name: `${row.handle}.md`,
      };
    }
    const place = query.place ?? GLOBAL_PLACE_KEY;
    const heads = await this.documents.heads(
      { placeKeys: [place], statuses: ['active'] },
      em,
    );
    if (heads.length === 0) {
      return null;
    }
    const rows = await this.documents.getAll(
      { id: { $in: heads.map((head) => head.id) } },
      { orderBy: { handle: 'asc' } },
      em,
    );
    return {
      markdown: knowledgeExportMarkdown(rows),
      count: rows.length,
      name: `knowledge-${place.replace(/[^\p{L}\p{N}]+/gu, '-')}.md`,
    };
  }

  /**
   * A removed project's documents, inside the removal's transaction: every
   * statement is on `tx`, and no write queue, because a forked statement or a
   * queued write awaited here would wait on the lock this transaction holds.
   */
  async settleRemovedProject(
    projectId: string,
    fate: KnowledgeFate,
    tx: EntityManager,
  ): Promise<ProjectKnowledgeRemoval> {
    const settled = await this.settlePlace(
      placeKeyOf({ projectId, teamSlug: null }),
      fate,
      tx,
    );
    return {
      ...settled,
      announce: () => {
        if (settled.moved + settled.deleted > 0) {
          this.publishBulk(fate);
        }
      },
    };
  }

  /** What the user chose for a deleted team's documents. */
  settleDeletedTeam(slug: string, fate: KnowledgeFate): Promise<PlaceSettled> {
    return this.serialize(async () => {
      const settled = await this.em
        .fork()
        .transactional((tx) =>
          this.settlePlace(
            placeKeyOf({ projectId: null, teamSlug: slug }),
            fate,
            tx,
          ),
        );
      if (settled.moved + settled.deleted > 0) {
        this.publishBulk(fate);
      }
      return settled;
    });
  }

  /**
   * A copy of every document of one team, filed with another: what a team made
   * independent takes along. One already there under its handle is left as it
   * is, so a copy cut off midway is finished by the next.
   */
  copyTeam(from: string, to: string): Promise<number> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const placeKey = placeKeyOf({ projectId: null, teamSlug: to });
      const rows = await this.documents.getAll(
        {
          placeKey: placeKeyOf({ projectId: null, teamSlug: from }),
          status: 'active',
        },
        {},
        em,
      );
      const there = await this.documents.handlesIn(placeKey, em);
      for (const row of rows.filter(({ handle }) => !there.has(handle))) {
        const made = await this.createRow(
          USER,
          { title: row.title, whenToRead: row.whenToRead, body: row.body },
          placeKey,
          row.handle,
          null,
          em,
        );
        if (made.kind !== 'applied') {
          continue;
        }
        const copy = await this.documents.getById(made.document.id, em);
        if (copy !== null) {
          copy.approvedAt = row.approvedAt;
          copy.searchOnly = row.searchOnly;
          copy.sourceActor = row.sourceActor;
          copy.sourceAgentKind = row.sourceAgentKind;
          copy.sourceModel = row.sourceModel;
        }
      }
      await em.flush();
      return rows.length;
    });
  }

  private async settlePlace(
    placeKey: string,
    fate: KnowledgeFate,
    tx: EntityManager,
  ): Promise<PlaceSettled> {
    const rows = await this.documents.idsIn(placeKey, tx);
    if (fate === 'delete') {
      const ids = rows.map((row) => row.id);
      await this.revisionRows.deleteForDocuments(ids, tx);
      await this.dropAddresses(
        rows.map((row) => ({ ...row, placeKey })),
        tx,
      );
      await this.documents.deleteIds(ids, tx);
      await this.embeddings?.deleteDocuments('knowledge', ids);
      return { moved: 0, deleted: rows.length, renamed: [] };
    }
    await this.revisionRows.keepPendingPlace(
      rows.map((row) => row.id),
      placeKey,
      tx,
    );
    const taken = await this.documents.handlesIn(GLOBAL_PLACE_KEY, tx);
    const renamed: KnowledgeRenamed[] = [];
    for (const row of rows) {
      const handle = freeHandle(row.handle, taken);
      taken.add(handle);
      await this.documents.refileAsGlobal(row.id, handle, tx);
      if (handle !== row.handle) {
        renamed.push({ from: row.handle, to: handle });
      }
    }
    return { moved: rows.length, deleted: 0, renamed };
  }

  private async saveNow(
    actor: KnowledgeActor,
    input: KnowledgeSaveInput,
    place: RunPlace,
    teamOnly: boolean,
    elsewhere: boolean,
  ): Promise<KnowledgeSaveOutcome> {
    if (!this.config.enabled) {
      return refused('KNOWLEDGE_DISABLED', 'the user has turned knowledge off');
    }
    if (this.config.agentWrites === 'off') {
      return refused(
        'KNOWLEDGE_READ_ONLY',
        'the user lets agents read knowledge, not write it — tell the user what should change',
      );
    }
    const reason = input.reason.trim();
    if (
      reason.length === 0 ||
      reason.length > KNOWLEDGE_REASON_MAX_CHARS ||
      hasHiddenText(reason, false)
    ) {
      return refused(
        'INVALID_DOCUMENT',
        `the reason must be one line of 1–${KNOWLEDGE_REASON_MAX_CHARS} characters`,
      );
    }
    if (redactSecrets(reason) !== reason) {
      return refused(
        'CONTAINS_SECRET',
        'the reason contains a secret geniro knows about; write it without one',
      );
    }
    if (teamOnly && input.place !== undefined && input.place !== 'team') {
      return refused(
        'INVALID_DOCUMENT',
        `\`team\` files the document in that team, and \`place\` says ${input.place} — send one of them`,
      );
    }
    const em = this.em.fork();
    return input.handle === undefined
      ? this.proposeNew(actor, input, reason, place, elsewhere, em)
      : this.changeVisible(
          actor,
          input,
          input.handle,
          reason,
          place,
          teamOnly,
          em,
        );
  }

  private async proposeNew(
    actor: KnowledgeActor,
    input: KnowledgeSaveInput,
    reason: string,
    place: RunPlace,
    elsewhere: boolean,
    em: EntityManager,
  ): Promise<KnowledgeSaveOutcome> {
    const { title, whenToRead, body } = input;
    if (title === undefined || whenToRead === undefined || body === undefined) {
      return refused(
        'INVALID_DOCUMENT',
        'a new document takes title, whenToRead and body',
      );
    }
    const text = { title, whenToRead, body };
    const invalid = refuseInvalid(text);
    if (invalid) {
      return invalid;
    }
    const namedTeam =
      elsewhere && place.projectId === null && place.teamSlug !== null;
    if (input.place === undefined && !namedTeam) {
      return refused('INVALID_DOCUMENT', placeRequired(place, elsewhere));
    }
    const asked = targetKey(input, place, elsewhere);
    if ('code' in asked) {
      return asked;
    }
    const target = { ...asked, key: await this.baseKeyOf(asked.key) };
    const unknown = await this.refuseUnknownPlace(
      placeOfKey(target.key) ?? place,
      em,
    );
    if (unknown) {
      return unknown;
    }
    const copy = await this.copyOf(body, target.key, em);
    if (copy) {
      return copy;
    }
    const visible = await this.visibleHeads(place, em);
    // Visible handles too: an agent's nearer document must not take over a
    // handle the run's instructions already cite.
    const taken = new Set([
      ...(await this.documents.handlesIn(target.key, em)),
      ...visible.map((head) => head.handle),
    ]);
    const sameText = await this.sameTextReadBy(place, target.key, body, em);
    if (sameText[0] !== undefined) {
      return {
        kind: 'moveInstead',
        document: sameText[0],
        target: target.key,
      };
    }
    const sameTitle = await this.sameTitleAs(title, target.key, visible, em);
    const created = await this.createRow(
      actor,
      text,
      target.key,
      freeHandle(handleFromTitle(title), taken),
      reason,
      em,
    );
    if (created.kind !== 'applied' && created.kind !== 'proposed') {
      return created;
    }
    return {
      ...created,
      ...(sameTitle.length > 0 ? { sameTitle } : {}),
    };
  }

  /**
   * Live documents holding `body` in the places this call reads other than the
   * one it files in: filing it again would be a copy where a move was meant,
   * so the save writes nothing and points at the move. Places the call does
   * not read are never looked at.
   */
  private async sameTextReadBy(
    place: RunPlace,
    targetKey: string,
    body: string,
    em: EntityManager,
  ): Promise<KnowledgeHeadDto[]> {
    const keys = placeKeysOf(place).filter((key) => key !== targetKey);
    if (keys.length === 0) {
      return [];
    }
    const live = (await this.documents.sameBodyIn(keys, body, em)).filter(
      (head) => head.status === 'active',
    );
    return this.toHeads(live, em);
  }

  /**
   * The document that already holds `body` where `placeKey`'s readers read:
   * in that place itself, live or proposed, or live in a wider place they all
   * see. Only the body counts, so a reworded title is no way around it, and
   * nothing outside those places is ever named.
   */
  private async copyOf(
    body: string,
    placeKey: string,
    em: EntityManager,
  ): Promise<KnowledgeCopyOutcome | null> {
    const matches = await this.documents.sameBodyIn(
      readersPlaceKeysOf(placeKey),
      body,
      em,
    );
    const own = matches.find((head) => head.placeKey === placeKey);
    if (own) {
      return { kind: 'existing', document: await this.headDtoOf(own, em) };
    }
    const seen = matches.find((head) => head.status === 'active');
    return seen
      ? { kind: 'duplicate', document: await this.headDtoOf(seen, em) }
      : null;
  }

  /** Live documents this call reads, or of the place it files in, with the same title. */
  private async sameTitleAs(
    title: string,
    placeKey: string,
    visible: readonly KnowledgeHead[],
    em: EntityManager,
  ): Promise<KnowledgeHeadDto[]> {
    const wanted = titleKey(title);
    const inPlace = await this.documents.heads(
      { placeKeys: [placeKey], statuses: ['active'] },
      em,
    );
    const byId = new Map(
      [...visible, ...inPlace]
        .filter((head) => titleKey(head.title) === wanted)
        .map((head) => [head.id, head]),
    );
    return this.toHeads([...byId.values()], em);
  }

  private async headDtoOf(
    head: KnowledgeHead,
    em: EntityManager,
  ): Promise<KnowledgeHeadDto> {
    const pending = await this.revisionRows.pendingOf([head.id], em);
    return toHeadWire(head, pending.get(head.id));
  }

  private async changeVisible(
    actor: KnowledgeActor,
    input: KnowledgeSaveInput,
    handle: string,
    reason: string,
    place: RunPlace,
    teamOnly: boolean,
    em: EntityManager,
  ): Promise<KnowledgeSaveOutcome> {
    if (input.body !== undefined) {
      return refused(
        'INVALID_DOCUMENT',
        'an existing document changes through edits, never a whole body',
      );
    }
    if (input.rev === undefined) {
      return refused(
        'INVALID_DOCUMENT',
        'quote the rev you read, from knowledge_read',
      );
    }
    const head = (await this.visibleHeads(place, em)).find(
      (row) => row.handle === handle.trim(),
    );
    if (teamOnly && head && levelOfKey(head.placeKey) !== 'team') {
      return refused(
        'NOT_FOUND',
        `team ${place.teamSlug} has no document ${handle}; the one you read is Global, and a call naming a team never changes it`,
      );
    }
    const row = head ? await this.documents.getById(head.id, em) : null;
    if (!row) {
      return refused(
        'NOT_FOUND',
        `no document ${handle} this run can see — search again`,
      );
    }
    if (input.rev !== row.rev) {
      return { kind: 'stale', current: await this.toDocument(row, em) };
    }
    const edits = applyEdits(row.body, input.edits ?? []);
    if (!edits.ok) {
      return refused('INVALID_EDITS', edits.problems.join('; '));
    }
    const text = {
      title: input.title ?? row.title,
      whenToRead: input.whenToRead ?? row.whenToRead,
      body: edits.body,
    };
    if (
      text.title === row.title &&
      text.whenToRead === row.whenToRead &&
      text.body === row.body
    ) {
      return refused('INVALID_DOCUMENT', 'that changes nothing');
    }
    const invalid = refuseInvalid(text);
    if (invalid) {
      return invalid;
    }
    if (this.config.agentWrites === 'direct') {
      return this.applyToRow(row, actor, text, reason, em);
    }
    const proposedAlready = (
      await this.revisionRows.pendingTexts(row.id, em)
    ).some(
      (pending) =>
        pending.title === text.title &&
        pending.whenToRead === text.whenToRead &&
        pending.body === text.body,
    );
    if (proposedAlready) {
      return { kind: 'pending', document: await this.toHeadDto(row, em) };
    }
    const waiting = await this.revisionRows.pendingCounts([row.id], em);
    if ((waiting.get(row.id) ?? 0) >= KNOWLEDGE_PENDING_MAX) {
      return refused(
        'TOO_MANY_PROPOSALS',
        `${KNOWLEDGE_PENDING_MAX} changes to this document already wait on the user`,
      );
    }
    em.persist(revisionOf(row, text, actor, reason, 'pending', null));
    await em.flush();
    this.publish(row, 'proposed');
    return {
      kind: 'proposed',
      document: await this.toHeadDto(row, em),
      created: false,
    };
  }

  /**
   * The applied versions kept of the document of `status` a run in `place`
   * reaches by handle, newest first, with the document as it stands: what an
   * agent may read of its history, never a change waiting on review or one
   * turned down.
   */
  historyOf(
    place: RunPlace,
    handle: string,
    status: 'active' | 'archived',
  ): Promise<{
    document: KnowledgeHead;
    revisions: KnowledgeRevisionHeadDto[];
  } | null> {
    return this.inOneRead(async (em) => {
      const document = await this.reachable(place, handle, status, em);
      if (document === null) {
        return null;
      }
      const rows = await this.revisionRows.heads(document.id, em);
      return {
        document,
        revisions: rows
          .filter((row) => row.status === 'applied')
          .map(toRevisionHead),
      };
    });
  }

  /**
   * Where the document that last left `handle` in the nearest place a run in
   * `place` reads went, when that run reaches it there now; null otherwise,
   * so a caller that cannot read the new place learns nothing of it, and an
   * earlier document of that address is never named in its stead.
   */
  async movedTo(
    place: RunPlace,
    handle: string,
  ): Promise<KnowledgeHead | null> {
    const em = this.em.fork();
    const placeKeys = placeKeysOf(place);
    const left = await em.find(KnowledgeAddress, {
      handle: handle.trim(),
      placeKey: { $in: placeKeys },
    });
    const last = placeKeys
      .map((key) => left.find((address) => address.placeKey === key))
      .find((address) => address !== undefined);
    if (last === undefined) {
      return null;
    }
    return (
      (await this.nearestHeads(place, 'active', em)).find(
        (head) => head.id === last.documentId,
      ) ?? null
    );
  }

  /** One applied version's text of a document a run in `place` reaches. */
  versionOf(
    place: RunPlace,
    handle: string,
    rev: number,
    status: 'active' | 'archived',
  ): Promise<{ document: KnowledgeHead; version: KnowledgeText } | null> {
    return this.inOneRead(async (em) => {
      const document = await this.reachable(place, handle, status, em);
      const version =
        document && (await this.revisionRows.appliedAt(document.id, rev, em));
      return document && version ? { document, version } : null;
    });
  }

  private async duplicateDocument(
    place: string,
    text: KnowledgeText,
    exclude: string | null,
    em: EntityManager,
  ): Promise<KnowledgeRefusal | null> {
    const handle = await this.documents.identicalIn(place, text, exclude, em);
    return handle === null
      ? null
      : refused(
          'INVALID_DOCUMENT',
          'An identical document already exists in this place. Search before saving another copy.',
        );
  }

  private async createRow(
    actor: KnowledgeActor,
    text: KnowledgeText,
    placeKey: string,
    handle: string,
    reason: string | null,
    em: EntityManager,
    approved = false,
    id?: string,
  ): Promise<KnowledgeWriteOutcome> {
    const place = placeOfKey(placeKey) ?? { projectId: null, teamSlug: null };
    const review =
      !approved &&
      (actor.kind === 'import' ||
        (actor.kind !== 'user' && this.config.agentWrites === 'review'));
    const row = new KnowledgeDocument();
    row.id = id ?? row.id;
    row.handle = handle;
    row.placeKey = placeKey;
    row.projectId = place.projectId;
    row.teamSlug = place.teamSlug;
    row.status = review ? 'proposed' : 'active';
    row.rev = review ? 0 : 1;
    row.approvedAt = approved || actor.kind === 'user' ? new Date() : null;
    copyText(row, text);
    stampSource(row, sourceOf(actor));
    em.persist(row);
    em.persist(
      revisionOf(
        { ...text, id: row.id, handle, rev: 0, placeKey },
        text,
        actor,
        reason,
        review ? 'pending' : 'applied',
        review ? null : 1,
        approved,
      ),
    );
    await em.flush();
    this.publish(row, review ? 'proposed' : 'created');
    return review
      ? {
          kind: 'proposed',
          document: await this.toHeadDto(row, em),
          created: true,
        }
      : {
          kind: 'applied',
          document: await this.toDocument(row, em),
          created: true,
        };
  }

  /**
   * A new applied revision; only the user's or an approval keeps it reviewed.
   * Restoring text the user never took keeps it unreviewed, and its author's.
   */
  private async applyToRow(
    row: KnowledgeDocument,
    actor: KnowledgeActor,
    text: KnowledgeText,
    reason: string | null,
    em: EntityManager,
    restored: KnowledgeRevision | null = null,
    approved = false,
  ): Promise<KnowledgeWriteOutcome> {
    if (restored === null) {
      const duplicate = await this.duplicateDocument(
        row.placeKey,
        text,
        row.id,
        em,
      );
      if (duplicate) {
        return duplicate;
      }
    }
    this.stageText(row, actor, text, reason, em, restored, approved);
    const document = await this.writeTrimmed(row, em);
    this.publish(row, 'updated');
    return { kind: 'applied', document, created: false };
  }

  /**
   * Write what is staged on `em`, drop `row`'s revisions past the kept ones
   * and read the document back, all in one transaction: a failure of any part
   * leaves nothing written, so it is never reported over a change that stands.
   */
  private writeTrimmed(
    row: KnowledgeDocument,
    em: EntityManager,
  ): Promise<KnowledgeDocumentDto> {
    return em.transactional(async (tx) => {
      await tx.flush();
      await this.revisionRows.trim(row.id, KNOWLEDGE_REVISIONS_KEPT, tx);
      return this.toDocument(row, tx);
    });
  }

  /** A new applied revision with `text`, on `row`, for the caller's flush to write. */
  private stageText(
    row: KnowledgeDocument,
    actor: KnowledgeActor,
    text: KnowledgeText,
    reason: string | null,
    em: EntityManager,
    restored: KnowledgeRevision | null = null,
    approved = false,
  ): void {
    const nextRev = row.rev + 1;
    const revision = revisionOf(
      row,
      text,
      actor,
      reason,
      'applied',
      nextRev,
      approved,
    );
    if (restored?.approvedAt === null) {
      revision.approvedAt = null;
      revision.sourceMemberId = restored.sourceMemberId;
      stampSource(revision, restored);
    }
    em.persist(revision);
    copyText(row, text);
    row.rev = nextRev;
    row.approvedAt = revision.approvedAt;
    stampSource(row, revision);
  }

  private async pendingRevision(
    revisionId: string,
    em: EntityManager,
  ): Promise<
    { revision: KnowledgeRevision; row: KnowledgeDocument } | KnowledgeRefusal
  > {
    const revision = await this.revisionRows.getById(revisionId, em);
    const row = revision
      ? await this.documents.getById(revision.documentId, em)
      : null;
    if (!revision || !row || revision.status !== 'pending') {
      return refused('NOT_FOUND', `no proposal ${revisionId} waits on review`);
    }
    return { revision, row };
  }

  private async hardDelete(id: string, em: EntityManager): Promise<void> {
    await em.transactional(async (tx) => {
      await this.revisionRows.deleteForDocuments([id], tx);
      await tx.nativeDelete(KnowledgeAddress, { documentId: id });
      await this.documents.hardDeleteById(id, tx);
    });
    await this.forgetVectors([id]);
  }

  /**
   * Forgets the addresses deleted documents left, and whoever left the
   * address each stood under before it: that address's last owner is gone, and
   * an earlier one no longer speaks for it.
   */
  private async dropAddresses(
    documents: readonly Pick<KnowledgeHead, 'id' | 'placeKey' | 'handle'>[],
    tx: EntityManager,
  ): Promise<void> {
    for (const { id, placeKey, handle } of documents) {
      await tx.nativeDelete(KnowledgeAddress, {
        $or: [{ documentId: id }, { placeKey, handle }],
      });
    }
  }

  /**
   * Drops deleted documents' vectors after the delete has committed: the
   * index queues what it cannot drop now, and a failure there is logged,
   * never reported as the delete failing.
   */
  private async forgetVectors(ids: readonly string[]): Promise<void> {
    try {
      await this.embeddings?.deleteDocuments('knowledge', ids);
    } catch (error) {
      this.logger.warn(
        `knowledge vectors not dropped for ${ids.length} deleted documents: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Word matches fused with meaning matches when search by meaning answers, else the word matches alone. */
  private async matchingIds(
    text: string,
    heads: readonly KnowledgeHead[],
    em: EntityManager,
  ): Promise<string[]> {
    const ids = heads.map((head) => head.id);
    const every = chatTextMatchQuery(text);
    const meaning =
      every === null || !this.embeddings?.enabled
        ? null
        : await this.embeddings
            .scoreDocuments(
              'knowledge',
              text,
              ids,
              EMBEDDING_MEANING_CANDIDATES,
            )
            .catch(() => null);
    if (every === null || meaning === null) {
      return this.wordIds(text, ids, em);
    }
    const strict = await this.documents.matchIds(every, ids, em);
    const anyQuery = anyWordMatchQuery(text);
    const any =
      anyQuery === null || anyQuery === every
        ? []
        : await this.documents.matchIds(anyQuery, ids, em);
    const relevance = fuseRanks([
      { ids: strict, weight: 1 },
      { ids: meaning.map((hit) => hit.sourceId), weight: 1 },
      { ids: any, weight: 0.5 },
    ]);
    return [...relevance.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);
  }

  private wordIds(
    text: string,
    ids: readonly string[],
    em: EntityManager,
  ): Promise<string[]> {
    return matchEveryWordElseAny(text, (query) =>
      this.documents.matchIds(query, ids, em),
    );
  }

  /** Knowledge as search by meaning reads it: every live document, a piece per section. */
  private embeddingSource(): DocumentSourceProvider {
    const documentsOf = (
      rows: { id: string; title: string; when_to_read: string; body: string }[],
    ) =>
      rows.map((row) => ({
        sourceId: row.id,
        textHash: knowledgeTextHash(row.title, row.when_to_read, row.body),
        chunks: knowledgeEmbeddingChunks(row.title, row.when_to_read, row.body),
      }));
    return {
      source: 'knowledge',
      inventory: async () =>
        documentsOf(
          await this.documents.embeddingTexts(null, this.em.fork()),
        ).map(({ sourceId, textHash }) => ({ sourceId, textHash })),
      documents: async (ids) =>
        documentsOf(await this.documents.embeddingTexts(ids, this.em.fork())),
    };
  }

  /** Up to three visible handles a mistaken read may have meant. */
  private async similar(
    handle: string,
    heads: readonly KnowledgeHead[],
    em: EntityManager,
  ): Promise<string[]> {
    const byId = new Map(heads.map((head) => [head.id, head.handle]));
    const words = handle.replace(/-/g, ' ');
    const ids = await this.wordIds(
      words,
      heads.map((head) => head.id),
      em,
    );
    return ids
      .map((id) => byId.get(id))
      .filter((name): name is string => name !== undefined)
      .slice(0, SIMILAR_NAMED);
  }

  private async refuseUnknownPlace(
    place: RunPlace,
    em: EntityManager,
  ): Promise<KnowledgeRefusal | null> {
    if (
      place.projectId !== null &&
      !(await this.projects.isLive(place.projectId, em))
    ) {
      return refused('NO_PROJECT', `no project ${place.projectId}`);
    }
    if (
      place.teamSlug !== null &&
      this.teamPlace !== null &&
      (await this.teamPlace(place.teamSlug)) === null
    ) {
      return refused('NO_TEAM', `no team ${place.teamSlug}`);
    }
    return null;
  }

  private publish(row: KnowledgeDocument, change: KnowledgeChange): void {
    this.embeddings?.enqueue('knowledge', [row.id]);
    this.events.publish({
      documentId: row.id,
      change,
      place: row.placeKey,
    });
  }

  private publishBulk(fate: KnowledgeFate): void {
    this.events.publish({
      documentId: null,
      change: fate === 'delete' ? 'deleted' : 'bulk',
      place: null,
    });
  }

  private async toHeads(
    heads: readonly KnowledgeHead[],
    em: EntityManager,
  ): Promise<KnowledgeHeadDto[]> {
    const pending = await this.revisionRows.pendingOf(
      heads.map((head) => head.id),
      em,
    );
    return heads.map((head) => toHeadWire(head, pending.get(head.id)));
  }

  private async toHeadDto(
    row: KnowledgeDocument,
    em: EntityManager,
  ): Promise<KnowledgeHeadDto> {
    const pending = await this.revisionRows.pendingOf([row.id], em);
    return toHeadWire(headOf(row), pending.get(row.id));
  }

  private async toDocument(
    row: KnowledgeDocument,
    em: EntityManager,
  ): Promise<KnowledgeDocumentDto> {
    return { ...(await this.toHeadDto(row, em)), body: row.body };
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = this.writes.then(work, work);
    this.writes = next.catch(() => undefined);
    return next;
  }
}

const DAY_MS = 86_400_000;

/** The reads a filter by last read lets through. */
function readWindow(
  read: KnowledgeReadFilter | undefined,
): Pick<KnowledgePageFilter, 'readSince' | 'unreadSince'> {
  switch (read) {
    case undefined:
      return {};
    case 'last_7_days':
      return { readSince: new Date(Date.now() - 7 * DAY_MS) };
    case 'not_30_days':
      return { unreadSince: new Date(Date.now() - 30 * DAY_MS) };
    case 'never':
      return { unreadSince: new Date(0) };
  }
}

function refused(code: KnowledgeRefusalCode, reason: string): KnowledgeRefusal {
  return { kind: 'refused', code, reason };
}

/** A person's text keeps its words; an agent's is refused, so the agent hears why. */
function withoutHiddenCharacters<T extends KnowledgeText>(text: T): T {
  return {
    ...text,
    title: withoutHiddenText(text.title, false),
    whenToRead: withoutHiddenText(text.whenToRead, false),
    body: withoutHiddenText(text.body, true),
  };
}

/** An FTS5 query held to a document's title and when-to-read line. */
function onlyMetadata(query: string): string {
  return `{title when_to_read} : (${query})`;
}

/** `heads` in the order of `ids`, those no id names left out. */
function inOrder(
  heads: readonly KnowledgeHead[],
  ids: readonly string[],
): KnowledgeHead[] {
  const byId = new Map(heads.map((head) => [head.id, head]));
  return ids
    .map((id) => byId.get(id))
    .filter((head): head is KnowledgeHead => head !== undefined);
}

/** The kinds of chat `places`, the documents of `handles` and the texts naming them can tell apart. */
function contextsOf(
  places: readonly string[],
  handles: readonly string[],
  heads: readonly KnowledgeHead[],
  naming: readonly KnowledgeReferenceSource[],
): RunPlace[] {
  return readerContexts([
    ...places,
    ...heads
      .filter((other) => handles.includes(other.handle))
      .map((other) => other.placeKey),
    ...naming.flatMap((source) =>
      source.audience === null ? [] : placeKeysOf(source.audience),
    ),
  ]);
}

/** What each text of `naming` finds by its handle differently `after`, where the document has to do with it. */
function referencesAmong(
  naming: readonly KnowledgeReferenceSource[],
  contexts: readonly RunPlace[],
  documentId: string,
  before: readonly KnowledgeHead[],
  after: readonly KnowledgeHead[],
): KnowledgeReference[] {
  return naming.flatMap((source) =>
    referenceEffects(
      contexts.filter((context) => readsText(context, source.audience)),
      source.handle,
      documentId,
      before,
      after,
    ).map(({ effect, reach }) => ({
      kind: source.kind,
      label: source.label,
      id: source.id,
      readers: conditionsOf(source.audience),
      effect,
      reach,
    })),
  );
}

/** A document's state as a consent pins it. */
interface PinnedState {
  id: string;
  rev: number;
  place: string;
  currentHandle: string;
  status: KnowledgeHead['status'];
  indexed: boolean;
}

/** The consent to a step that only its document's own state decides. */
function stepConsent(
  state: PinnedState,
  action: KnowledgeManageAction,
  version?: number,
): string {
  return consentToken({ ...state, action, version: version ?? null });
}

function stateOf(head: KnowledgeHead): PinnedState {
  return {
    id: head.id,
    rev: head.rev,
    place: head.placeKey,
    currentHandle: head.handle,
    status: head.status,
    indexed: head.listed,
  };
}

/** The one visible document whose title is `wanted`, read without case; none when two share it. */
function onlyTitled(
  heads: readonly KnowledgeHead[],
  wanted: string,
): KnowledgeHead | undefined {
  const key = wanted.toLowerCase();
  const titled = heads.filter((row) => row.title.trim().toLowerCase() === key);
  return titled.length === 1 ? titled[0] : undefined;
}

function refuseBadLine(
  label: string,
  value: string,
  maxChars: number,
): KnowledgeRefusal | null {
  if (value.length === 0) {
    return refused('INVALID_DOCUMENT', `${label} must not be empty`);
  }
  const chars = [...value].length;
  if (chars > maxChars) {
    return refused('INVALID_DOCUMENT', overLimit(label, chars, maxChars));
  }
  if (hasHiddenText(value, false)) {
    return refused(
      'INVALID_DOCUMENT',
      `${label} holds a line break, a control or an invisible character`,
    );
  }
  return null;
}

function refuseInvalid(text: KnowledgeText): KnowledgeRefusal | null {
  const title = text.title.trim();
  const whenToRead = text.whenToRead.trim();
  const body = text.body.trim();
  const badLine =
    refuseBadLine('the title', title, KNOWLEDGE_TITLE_MAX_CHARS) ??
    refuseBadLine('when to read', whenToRead, KNOWLEDGE_WHEN_MAX_CHARS);
  if (badLine) {
    return badLine;
  }
  if (body.length === 0) {
    return refused('INVALID_DOCUMENT', 'the text must not be empty');
  }
  const bytes = Buffer.byteLength(body, 'utf8');
  if (bytes > KNOWLEDGE_BODY_MAX_BYTES) {
    return refused(
      'INVALID_DOCUMENT',
      `the text is ${bytes} bytes; the limit is ${KNOWLEDGE_BODY_MAX_BYTES}`,
    );
  }
  const hidden = firstHiddenLine(body, (line) => hasHiddenText(line, true));
  if (hidden !== null) {
    return refused(
      'INVALID_DOCUMENT',
      `line ${hidden} of the text holds a control or invisible character`,
    );
  }
  if (
    redactSecrets(title) !== title ||
    redactSecrets(whenToRead) !== whenToRead ||
    redactSecrets(body) !== body
  ) {
    return refused(
      'CONTAINS_SECRET',
      'the document contains a secret geniro knows about; never store credentials in it',
    );
  }
  return null;
}

function refuseBadHandle(
  handle: string,
  taken: ReadonlySet<string>,
): KnowledgeRefusal | null {
  if (
    [...handle].length > KNOWLEDGE_HANDLE_MAX_CHARS ||
    !KNOWLEDGE_HANDLE_PATTERN.test(handle)
  ) {
    return refused(
      'INVALID_DOCUMENT',
      `a handle is lowercase letters, digits and hyphens, at most ${KNOWLEDGE_HANDLE_MAX_CHARS} characters`,
    );
  }
  return taken.has(handle)
    ? refused('HANDLE_TAKEN', `${handle} is taken in this place`)
    : null;
}

/** Where a new document is filed: the level asked for, else the team the call named. */
function targetKey(
  input: KnowledgeSaveInput,
  place: RunPlace,
  elsewhere: boolean,
): { key: string } | KnowledgeRefusal {
  const level = input.place ?? 'team';
  if (level === 'project') {
    return place.projectId === null
      ? refused(
          'NO_PROJECT',
          'this run works in no project — save it with place: global',
        )
      : { key: placeKeyOf({ projectId: place.projectId, teamSlug: null }) };
  }
  if (level === 'team') {
    return place.teamSlug === null
      ? refused(
          'NO_TEAM',
          `no team here — save it with place: ${placeLevels(place, elsewhere)}`,
        )
      : { key: placeKeyOf({ projectId: null, teamSlug: place.teamSlug }) };
  }
  return { key: GLOBAL_PLACE_KEY };
}

function parseCursor(
  cursor: string | undefined,
): { updatedAt: number; id: string } | undefined {
  if (cursor === undefined) {
    return undefined;
  }
  const split = cursor.indexOf('_');
  const updatedAt = Number(cursor.slice(0, split));
  return split > 0 && Number.isFinite(updatedAt)
    ? { updatedAt, id: cursor.slice(split + 1) }
    : undefined;
}

function copyText(row: KnowledgeDocument, text: KnowledgeText): void {
  row.title = text.title.trim();
  row.whenToRead = text.whenToRead.trim();
  row.body = text.body.trim();
  row.bodyBytes = Buffer.byteLength(row.body, 'utf8');
}

/** Provenance as both rows carry it. */
interface KnowledgeSourceColumns {
  sourceActor: KnowledgeDocument['sourceActor'];
  sourceRunId: string | null;
  sourceAgentKind: KnowledgeDocument['sourceAgentKind'];
  sourceModel: string | null;
}

function sourceOf(actor: KnowledgeActor): KnowledgeSourceColumns {
  return !('runId' in actor)
    ? {
        sourceActor: actor.kind,
        sourceRunId: null,
        sourceAgentKind: null,
        sourceModel: null,
      }
    : {
        sourceActor: actor.kind,
        sourceRunId: actor.runId,
        sourceAgentKind: actor.agentKind,
        sourceModel: actor.model,
      };
}

function stampSource(
  row: KnowledgeSourceColumns,
  source: KnowledgeSourceColumns,
): void {
  row.sourceActor = source.sourceActor;
  row.sourceRunId = source.sourceRunId;
  row.sourceAgentKind = source.sourceAgentKind;
  row.sourceModel = source.sourceModel;
}

function revisionOf(
  base: { id: string; handle: string; rev: number; placeKey: string },
  text: KnowledgeText,
  actor: KnowledgeActor,
  reason: string | null,
  status: KnowledgeRevision['status'],
  rev: number | null,
  approved = false,
): KnowledgeRevision {
  const body = text.body.trim();
  const revision = new KnowledgeRevision();
  revision.documentId = base.id;
  revision.handle = base.handle;
  revision.baseRev = base.rev;
  revision.placeKey = base.placeKey;
  revision.status = status;
  revision.rev = rev;
  revision.title = text.title.trim();
  revision.whenToRead = text.whenToRead.trim();
  revision.body = body;
  revision.bodyBytes = Buffer.byteLength(body, 'utf8');
  revision.reason = reason;
  revision.sourceMemberId = 'memberId' in actor ? actor.memberId : null;
  revision.decidedAt = status === 'applied' ? new Date() : null;
  revision.approvedAt = approved || actor.kind === 'user' ? new Date() : null;
  Object.assign(revision, sourceOf(actor));
  return revision;
}

function headOf(row: KnowledgeDocument): KnowledgeHead {
  return {
    id: row.id,
    handle: row.handle,
    placeKey: row.placeKey,
    projectId: row.projectId,
    teamSlug: row.teamSlug,
    title: row.title,
    whenToRead: row.whenToRead,
    bodyBytes: row.bodyBytes,
    status: row.status,
    rev: row.rev,
    approvedAt: row.approvedAt,
    listed: listedInNewChats(row.approvedAt, row.searchOnly),
    sourceActor: row.sourceActor,
    sourceRunId: row.sourceRunId,
    sourceAgentKind: row.sourceAgentKind,
    sourceModel: row.sourceModel,
    lastReadAt: row.lastReadAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toHeadWire(
  head: KnowledgeHead,
  pending: PendingRevisions | undefined,
): KnowledgeHeadDto {
  return {
    id: head.id,
    handle: head.handle,
    place: head.placeKey,
    projectId: head.projectId,
    teamSlug: head.teamSlug,
    title: head.title,
    whenToRead: head.whenToRead,
    bodyBytes: head.bodyBytes,
    status: head.status,
    rev: head.rev,
    pending: pending?.count ?? 0,
    proposal: pending?.newest ?? null,
    source: {
      actor: head.sourceActor,
      runId: head.sourceRunId,
      agentKind: head.sourceAgentKind,
      model: head.sourceModel,
    },
    createdAt: head.createdAt.toISOString(),
    updatedAt: head.updatedAt.toISOString(),
    lastReadAt: head.lastReadAt?.toISOString() ?? null,
    approvedAt: head.approvedAt?.toISOString() ?? null,
    listed: head.listed,
  };
}

function toRevisionHead(row: KnowledgeRevision): KnowledgeRevisionHeadDto {
  return {
    id: row.id,
    documentId: row.documentId,
    rev: row.rev,
    status: row.status,
    baseRev: row.baseRev,
    title: row.title,
    whenToRead: row.whenToRead,
    bodyBytes: row.bodyBytes,
    reason: row.reason,
    source: {
      actor: row.sourceActor,
      runId: row.sourceRunId,
      memberId: row.sourceMemberId,
      agentKind: row.sourceAgentKind,
      model: row.sourceModel,
    },
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}

function toHit(head: KnowledgeHead): KnowledgeHit {
  return {
    id: head.id,
    handle: head.handle,
    title: head.title,
    whenToRead: head.whenToRead,
    level: levelOfKey(head.placeKey),
    rev: head.rev,
    bodyBytes: head.bodyBytes,
    reviewed: head.approvedAt !== null,
  };
}

/** The place a pending change was proposed in, when the document has stood elsewhere since. */
function movedFromOf(
  revision: Pick<KnowledgeRevision, 'placeKey'>,
  document: { placeKey: string },
): string | null {
  return revision.placeKey !== null && revision.placeKey !== document.placeKey
    ? revision.placeKey
    : null;
}
