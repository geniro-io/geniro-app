import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import { overLimit } from '../../../utils/over-limit';
import type { ItemKind } from '../../runs/runs.types';
import {
  type ItemWire,
  type RowOrigin,
  TEAM_NOTE_MAX_CHARS,
  TEAM_NOTES_BRIEF_BUDGET_CHARS,
  TEAM_NOTES_MAX_LIMIT,
  TEAM_NOTES_PER_RUN,
  TEAM_NOTES_REPLY_BUDGET_CHARS,
  type TeamNote,
  type TeamNoteEntry,
  type TeamNotePayload,
  type TeamNotesBrief,
  type TeamNotesQuery,
  type TeamNotesReadOutcome,
  type TeamNoteWriteInput,
  type TeamNoteWriteOutcome,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { KeyedChain } from '../utils/keyed-chain';
import type { PullRequestIdentity } from '../utils/pull-request-ref';
import { originFields } from '../utils/row-origin';
import { foldTeamNotes } from '../utils/team-note-fold';
import { orderForTask } from '../utils/team-note-order';
import {
  readTeamNoteSubject,
  replacesSubject,
  subjectsOfNote,
  taskSubjects,
} from '../utils/team-note-subject';
import { HostSinkBroker, type HostSinkUnavailable } from './host-sink.broker';

/** The conversation behind a call: who writes a note, and who reads them. */
export interface TeamNoteWriter {
  memberId: string;
  /** Null for the member's own conversation. */
  conversationId: string | null;
  /** The call that conversation is answering right now, if any. */
  callId: string | null;
}

/**
 * One team member's end of the team-note tools, installed by the pass that
 * runs it. The broker owns validation, the cap, the fold and the record of
 * what each conversation was shown; the sink owns what only the run knows —
 * its seq-allocating write, which conversation a caller key is, what each
 * agent is called, and which pull requests the thread has.
 */
export interface TeamNoteSink {
  persistItem(
    memberId: string | null,
    kind: ItemKind,
    role: string | null,
    payload: unknown,
  ): Promise<ItemWire>;
  writer(caller: string): TeamNoteWriter;
  agentName(memberId: string): string;
  /** The run's pull requests, opened and touched: whose `pr:971` a bare number is. */
  pullRequests(): Promise<readonly PullRequestIdentity[]>;
}

/** A pointer that names a subject, as the replacement rule needs it. */
interface SubjectPointer {
  seq: number;
  memberId: string;
  subject: string;
}

/** A run's notes as the unread figure needs them: seq and author, oldest first. */
interface RunNoteIndex {
  seqs: Set<number>;
  notes: { seq: number; author: string }[];
  /** Pointers naming a subject, oldest first. */
  pointers: SubjectPointer[];
  /** Every subject a note of the run names, replaced notes included. */
  subjects: Set<string>;
  /**
   * Notes a newer note replaced. A default read never shows one, and its
   * replacement is the note to read, so it never counts as unread.
   */
  superseded: Set<number>;
}

/** A per-note allowance for what a reply prints around the text. */
const NOTE_OVERHEAD_CHARS = 200;

const UNREAD_QUERY: TeamNotesQuery = {
  kinds: [],
  author: null,
  subject: null,
  since: null,
  before: null,
  limit: TEAM_NOTES_MAX_LIMIT,
  includeSuperseded: false,
  unreadOnly: true,
};

/** How a read spends its room, and whether what it shows counts as read. */
interface ReadFit {
  budgetChars: number;
  /** The newest note is shown even when it alone is over the budget. */
  firstAlways: boolean;
  /** A note over what is left is passed over for a shorter one after it, rather than ending the read. */
  passOver: boolean;
}

const TOOL_READ: ReadFit = {
  budgetChars: TEAM_NOTES_REPLY_BUDGET_CHARS,
  firstAlways: true,
  passOver: false,
};

const BRIEF_READ: ReadFit = {
  budgetChars: TEAM_NOTES_BRIEF_BUDGET_CHARS,
  firstAlways: false,
  passOver: true,
};

/** Whole notes within the limit and the room, in the order given. */
function fitted<T extends Pick<TeamNote, 'text'>>(
  notes: readonly T[],
  limit: number,
  fit: ReadFit,
): T[] {
  const shown: T[] = [];
  let spent = 0;
  for (const note of notes) {
    if (shown.length >= limit) {
      break;
    }
    const cost = note.text.length + NOTE_OVERHEAD_CHARS;
    if (
      (shown.length > 0 || !fit.firstAlways) &&
      spent + cost > fit.budgetChars
    ) {
      if (fit.passOver) {
        continue;
      }
      break;
    }
    shown.push(note);
    spent += cost;
  }
  return shown;
}

function authorKey(memberId: string, conversationId: string | null): string {
  return `${memberId}\u0000${conversationId ?? ''}`;
}

/**
 * The run-wide shared notes of a team's agents (`team_note` /
 * `team_notes`). Notes are `team_note` items, so the transcript row is the
 * only copy; what lives here is per launch — which notes each conversation
 * has been shown, and an index of who wrote which seq, rebuilt from the rows
 * on a run's first touch after a restart.
 *
 * A note counts as read only once a reply showed it, so a narrowed read
 * (one kind, one author, an older page) leaves the rest unread. A superseded
 * note never counts: a default read never shows it, and its replacement is
 * the note to read. A conversation's record is forgotten when its context
 * resets (`forgetShown`, `sessionOpened`) and after a restart, so every other
 * note it did not write counts again: the figure over-reports rather than
 * hides a note.
 */
@Injectable()
export class TeamNoteBroker extends HostSinkBroker<TeamNoteSink> {
  private readonly indexes = new Map<string, RunNoteIndex>();
  private readonly loading = new Map<string, Promise<RunNoteIndex>>();
  private readonly loadLog = new Logger(TeamNoteBroker.name);
  /** Per run, per author key: every seq a `team_notes` reply showed it. */
  private readonly shown = new Map<string, Map<string, Set<number>>>();
  /** Per run, per author key: the session id its CLI last reported. */
  private readonly sessions = new Map<string, Map<string, string>>();
  /** Per run, the tail of its write chain. */
  private readonly writes = new KeyedChain();

  constructor(
    private readonly em: EntityManager,
    private readonly itemDao: ItemDao,
  ) {
    super();
  }

  /** Whether this member is offered the team-note tools. */
  canUse(runId: string, memberId: string): boolean {
    return this.has(runId, memberId);
  }

  /**
   * Load the run's note index ahead of the first unread figure — the figure
   * is read synchronously on wake paths, and reads 0 until this settles.
   */
  async prime(runId: string): Promise<void> {
    try {
      await this.indexOf(runId);
    } catch (err) {
      this.loadLog.warn(
        `run ${runId} could not load its team notes: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async write(
    runId: string,
    memberId: string,
    caller: string,
    input: TeamNoteWriteInput,
    origin?: RowOrigin,
  ): Promise<TeamNoteWriteOutcome | HostSinkUnavailable> {
    return this.deliver(
      runId,
      memberId,
      'no team pass is running that could record it',
      'write a team note',
      (sink) =>
        this.writes.run(runId, () =>
          this.writeNow(runId, memberId, caller, input, sink, origin),
        ),
    );
  }

  async read(
    runId: string,
    memberId: string,
    caller: string,
    query: TeamNotesQuery,
  ): Promise<TeamNotesReadOutcome | HostSinkUnavailable> {
    return this.deliver(
      runId,
      memberId,
      'no team pass is running that could read them',
      'read the team notes',
      (sink) => this.readNow(runId, caller, query, sink),
    );
  }

  /**
   * The notes a call's opening message carries: those a no-filter read would
   * show, the ones about what `brief` names first (`orderForTask`), as whole
   * notes within {@link TEAM_NOTES_BRIEF_BUDGET_CHARS}. Nothing counts as read
   * until {@link markShown}, once the CLI took the message.
   */
  async unreadForBrief(
    runId: string,
    memberId: string,
    caller: string,
    brief: string,
  ): Promise<TeamNotesBrief | HostSinkUnavailable> {
    return this.deliver(
      runId,
      memberId,
      'no team pass is running that could read them',
      'read the team notes',
      (sink) => this.briefNow(runId, caller, brief, sink),
    );
  }

  /** The notes `seqs` reached this conversation outside a `team_notes` reply. */
  markShown(
    runId: string,
    writer: { memberId: string; conversationId: string | null },
    seqs: readonly number[],
  ): void {
    const seen = this.shownTo(
      runId,
      authorKey(writer.memberId, writer.conversationId),
    );
    for (const seq of seqs) {
      seen.add(seq);
    }
  }

  /**
   * How many notes this conversation has not been shown and did not write.
   * Synchronous for the wake paths; 0 while the run's index is not loaded.
   */
  unreadCount(
    runId: string,
    writer: { memberId: string; conversationId: string | null },
  ): number {
    const index = this.indexes.get(runId);
    if (index === undefined) {
      void this.prime(runId);
      return 0;
    }
    return this.unreadIn(
      index,
      runId,
      authorKey(writer.memberId, writer.conversationId),
    );
  }

  /** A conversation's context was reset: its next no-filter read shows every note it did not write. */
  forgetShown(
    runId: string,
    writer: { memberId: string; conversationId: string | null },
  ): void {
    this.shown
      .get(runId)
      ?.delete(authorKey(writer.memberId, writer.conversationId));
  }

  /**
   * The session id a conversation's CLI reported. A different id than the last
   * one is a new session — a pool hand-off, a carried compaction, a lost session —
   * and what the conversation was shown went with the old one.
   */
  sessionOpened(
    runId: string,
    writer: { memberId: string; conversationId: string | null },
    sessionId: string,
  ): void {
    let bySession = this.sessions.get(runId);
    if (bySession === undefined) {
      bySession = new Map();
      this.sessions.set(runId, bySession);
    }
    const author = authorKey(writer.memberId, writer.conversationId);
    const previous = bySession.get(author);
    bySession.set(author, sessionId);
    if (previous !== undefined && previous !== sessionId) {
      this.forgetShown(runId, writer);
    }
  }

  forgetRun(runId: string): void {
    this.indexes.delete(runId);
    this.loading.delete(runId);
    this.shown.delete(runId);
    this.sessions.delete(runId);
    this.writes.forget(runId);
  }

  private async writeNow(
    runId: string,
    memberId: string,
    caller: string,
    input: TeamNoteWriteInput,
    sink: TeamNoteSink,
    origin: RowOrigin | undefined,
  ): Promise<TeamNoteWriteOutcome> {
    const text = input.text.trim();
    if (text.length === 0) {
      return { status: 'refused', reason: 'text is empty' };
    }
    if (text.length > TEAM_NOTE_MAX_CHARS) {
      return {
        status: 'refused',
        reason: `${overLimit('text', text.length, TEAM_NOTE_MAX_CHARS)}. Write the essentials and point to where the rest lives (a file, a PR, a page).`,
      };
    }
    const index = await this.indexOf(runId);
    if (input.supersedes !== undefined && !index.seqs.has(input.supersedes)) {
      return {
        status: 'refused',
        reason: `supersedes ${input.supersedes} names no team note of this run`,
      };
    }
    const count = await this.itemDao.teamNoteCount(runId, this.em.fork());
    if (count >= TEAM_NOTES_PER_RUN) {
      return {
        status: 'refused',
        reason: `this run already holds ${TEAM_NOTES_PER_RUN} team notes, the limit`,
      };
    }
    const pullRequests =
      input.subject === undefined ? [] : await sink.pullRequests();
    const named =
      input.subject === undefined
        ? null
        : readTeamNoteSubject(input.subject, pullRequests, index.subjects);
    if (named !== null && 'error' in named) {
      return { status: 'refused', reason: named.error };
    }
    const subject = named?.subject ?? null;
    if (input.kind === 'pointer' && subject === null) {
      return {
        status: 'refused',
        reason:
          'a pointer needs `subject`: what it is about, like "pr:971", "ticket:ABC-12", "stand:checkout-fix" or "file:docs/api.md". Your newer pointer about the same subject replaces this one by itself',
      };
    }
    const writer = sink.writer(caller);
    const replaced =
      input.kind === 'pointer' && subject !== null
        ? this.standingPointer(index, writer.memberId, subject, pullRequests)
        : null;
    const supersedes = input.supersedes ?? replaced ?? undefined;
    const alsoSupersedes =
      replaced !== null && replaced !== supersedes ? replaced : undefined;
    const payload: TeamNotePayload = {
      kind: input.kind,
      text,
      ...(subject === null ? {} : { subject }),
      ...(supersedes === undefined ? {} : { supersedes }),
      ...(alsoSupersedes === undefined ? {} : { alsoSupersedes }),
      nodeId: writer.memberId,
      conversationId: writer.conversationId,
      ...(writer.callId === null ? {} : { callId: writer.callId }),
      ...originFields(origin),
    };
    const item = await sink.persistItem(memberId, 'team_note', null, payload);
    const author = authorKey(writer.memberId, writer.conversationId);
    index.seqs.add(item.seq);
    index.notes.push({ seq: item.seq, author });
    if (subject !== null) {
      index.subjects.add(subject);
    }
    if (input.kind === 'pointer' && subject !== null) {
      index.pointers.push({
        seq: item.seq,
        memberId: writer.memberId,
        subject,
      });
    }
    for (const seq of [supersedes, alsoSupersedes]) {
      if (seq !== undefined) {
        index.superseded.add(seq);
      }
    }
    return {
      status: 'written',
      seq: item.seq,
      unread: this.unreadIn(index, runId, author),
      subject,
      replaced,
    };
  }

  /** The member's newest pointer about `subject` that nothing replaced yet. */
  private standingPointer(
    index: RunNoteIndex,
    memberId: string,
    subject: string,
    pullRequests: readonly PullRequestIdentity[],
  ): number | null {
    return (
      index.pointers.findLast(
        (pointer) =>
          pointer.memberId === memberId &&
          !index.superseded.has(pointer.seq) &&
          replacesSubject(
            subject,
            pointer.subject,
            pullRequests,
            index.subjects,
          ),
      )?.seq ?? null
    );
  }

  /** {@link unreadForBrief} once a pass holds the sink. */
  private async briefNow(
    runId: string,
    caller: string,
    brief: string,
    sink: TeamNoteSink,
  ): Promise<TeamNotesBrief> {
    const { matching, author, ...facts } = await this.select(
      runId,
      caller,
      UNREAD_QUERY,
      sink,
    );
    const pullRequests = matching.length === 0 ? [] : await sink.pullRequests();
    const named = taskSubjects(brief, matching, pullRequests);
    const subjectsBySeq = new Map(
      matching.map((note) => [
        note.seq,
        subjectsOfNote(note, named, pullRequests),
      ]),
    );
    const { ordered, about } = orderForTask(
      matching,
      (note) => subjectsBySeq.get(note.seq)!.length > 0,
    );
    const shown = fitted(ordered, UNREAD_QUERY.limit, BRIEF_READ);
    const shownSeqs = new Set(shown.map((note) => note.seq));
    const left = new Map<string, number>();
    const unreadAbout = new Set<string>();
    for (const note of about) {
      for (const subject of subjectsBySeq.get(note.seq)!) {
        unreadAbout.add(subject);
        if (!shownSeqs.has(note.seq)) {
          left.set(subject, (left.get(subject) ?? 0) + 1);
        }
      }
    }
    return {
      status: 'read',
      notes: this.entries(shown, sink),
      olderRemaining: matching.length - shown.length,
      nextBefore: null,
      unread: this.unreadIn(await this.indexOf(runId), runId, author),
      ...facts,
      taskSubjects: named.filter((subject) => unreadAbout.has(subject)),
      taskRemaining: [...left].map(([subject, count]) => ({ subject, count })),
    };
  }

  private async readNow(
    runId: string,
    caller: string,
    query: TeamNotesQuery,
    sink: TeamNoteSink,
  ): Promise<TeamNotesReadOutcome> {
    const { matching, author, ...facts } = await this.select(
      runId,
      caller,
      query,
      sink,
    );
    const shown = fitted(matching, query.limit, TOOL_READ);
    const seen = this.shownTo(runId, author);
    for (const note of shown) {
      seen.add(note.seq);
    }
    const olderRemaining = matching.length - shown.length;
    return {
      status: 'read',
      notes: this.entries(shown, sink),
      olderRemaining,
      nextBefore: olderRemaining > 0 ? (shown.at(-1)?.seq ?? null) : null,
      unread: this.unreadIn(await this.indexOf(runId), runId, author),
      ...facts,
    };
  }

  private entries(
    notes: readonly TeamNote[],
    sink: TeamNoteSink,
  ): TeamNoteEntry[] {
    return notes.map((note) => ({
      ...note,
      author: sink.agentName(note.memberId),
    }));
  }

  /** Every note a query matches for the reading conversation, newest first. */
  private async select(
    runId: string,
    caller: string,
    query: TeamNotesQuery,
    sink: TeamNoteSink,
  ): Promise<{
    matching: TeamNote[];
    author: string;
    unreadOnly: boolean;
    seenLeftOut: number;
  }> {
    const writer = sink.writer(caller);
    const author = authorKey(writer.memberId, writer.conversationId);
    await this.indexOf(runId);
    const wanted = query.author?.trim().toLowerCase() ?? null;
    const about =
      query.subject === null
        ? null
        : { subject: query.subject, pullRequests: await sink.pullRequests() };
    const seen = this.shownTo(runId, author);
    const found = foldTeamNotes(
      await this.itemDao.teamNoteRows(runId, this.em.fork()),
    ).filter(
      (note) =>
        (query.includeSuperseded || note.supersededBy === null) &&
        (query.kinds.length === 0 || query.kinds.includes(note.kind)) &&
        (query.since === null || note.seq > query.since) &&
        (query.before === null || note.seq < query.before) &&
        (wanted === null ||
          note.memberId.toLowerCase() === wanted ||
          sink.agentName(note.memberId).toLowerCase() === wanted) &&
        (about === null ||
          subjectsOfNote(note, [about.subject], about.pullRequests).length > 0),
    );
    const matching = found
      .filter(
        (note) =>
          !query.unreadOnly ||
          (authorKey(note.memberId, note.conversationId) !== author &&
            !seen.has(note.seq)),
      )
      .reverse();
    return {
      matching,
      author,
      unreadOnly: query.unreadOnly,
      seenLeftOut: found.length - matching.length,
    };
  }

  private unreadIn(index: RunNoteIndex, runId: string, author: string): number {
    const seen = this.shown.get(runId)?.get(author);
    let unread = 0;
    for (const note of index.notes) {
      if (
        note.author !== author &&
        !index.superseded.has(note.seq) &&
        seen?.has(note.seq) !== true
      ) {
        unread += 1;
      }
    }
    return unread;
  }

  private shownTo(runId: string, author: string): Set<number> {
    let byAuthor = this.shown.get(runId);
    if (byAuthor === undefined) {
      byAuthor = new Map();
      this.shown.set(runId, byAuthor);
    }
    let seen = byAuthor.get(author);
    if (seen === undefined) {
      seen = new Set();
      byAuthor.set(author, seen);
    }
    return seen;
  }

  private indexOf(runId: string): Promise<RunNoteIndex> {
    const loaded = this.indexes.get(runId);
    if (loaded !== undefined) {
      return Promise.resolve(loaded);
    }
    let loading = this.loading.get(runId);
    if (loading === undefined) {
      loading = this.load(runId);
      this.loading.set(runId, loading);
    }
    return loading;
  }

  private async load(runId: string): Promise<RunNoteIndex> {
    try {
      const notes = foldTeamNotes(
        await this.itemDao.teamNoteRows(runId, this.em.fork()),
      );
      const index: RunNoteIndex = {
        seqs: new Set(notes.map((note) => note.seq)),
        notes: notes.map((note) => ({
          seq: note.seq,
          author: authorKey(note.memberId, note.conversationId),
        })),
        pointers: notes.flatMap(({ seq, kind, memberId, subject }) =>
          kind === 'pointer' && subject !== null
            ? [{ seq, memberId, subject }]
            : [],
        ),
        subjects: new Set(
          notes.flatMap(({ subject }) => (subject === null ? [] : [subject])),
        ),
        superseded: new Set(
          notes.filter((note) => note.supersededBy !== null).map((n) => n.seq),
        ),
      };
      // A forget that landed while this read ran keeps the run forgotten.
      if (this.loading.has(runId)) {
        this.indexes.set(runId, index);
      }
      return index;
    } finally {
      this.loading.delete(runId);
    }
  }
}
