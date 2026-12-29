import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@packages/common';

import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import type { ItemWire, RunWire } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { readCardOrigin } from '../../agents/utils/card-origin';
import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import { isChatRun } from '../../agents/utils/run-kind';
import { readStartedBy } from '../../agents/utils/started-by';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import type { Run } from '../../runs/entity/run.entity';
import { AgentKind, AgentKindSchema } from '../../runs/runs.types';
import { AnswerImagesService } from '../../teams/services/answer-images.service';
import { RunMessagesService } from '../../teams/services/run-messages.service';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import type {
  AccessKey,
  AnswerExternal,
  ExternalAnswered,
  ExternalChat,
  ExternalChatPage,
  ExternalChatReading,
  ExternalSent,
  ExternalStatus,
  ExternalStopped,
  ListExternalChatsQuery,
  ReadExternalChatQuery,
  StartChat,
  StartContext,
  StartFolder,
} from '../external-api.types';
import { chatIdOf, messageIdOf, startDigestOf } from '../utils/chat-key';
import { externalStatusOf } from '../utils/external-status';
import { ExternalEventsService } from './external-events.service';

/** How long an accepted answer is waited for on its way to the agent, which a running turn can hold back. */
const HAND_OVER_WAIT_MS = 5_000;

type Worker =
  { savedAgentId: string; projectId: string | null } | { cli: AgentKind };

/**
 * The seven things a program with an access key does with chats. A chat with a
 * saved agent and one with a bare CLI run through different services; from
 * outside they are the same chat.
 */
@Injectable()
export class ExternalChatsService {
  private readonly starting = new Map<string, Promise<unknown>>();

  constructor(
    private readonly em: EntityManager,
    private readonly runs: RunDao,
    private readonly items: ItemDao,
    private readonly projects: ProjectDao,
    private readonly agents: AgentLibraryStore,
    private readonly adapters: AgentAdapterRegistry,
    private readonly approvals: ApprovalRegistry,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly answers: AnswerImagesService,
    private readonly events: ExternalEventsService,
    private readonly messages: RunMessagesService,
    private readonly acts: MachineActs,
  ) {
    this.acts.answers('programSend', (chatId, { text, messageId }) =>
      this.sendHere(chatId, text, messageId),
    );
    this.acts.answers('programAnswer', (chatId, { kind: _, ...request }) =>
      this.answerHere(chatId, request),
    );
    this.acts.answers('programStop', (chatId) => this.stopHere(chatId));
  }

  /** Where a new chat will work, asked before its start so the caller can read what the folder has checked out. */
  async startFolder(
    key: AccessKey,
    idempotencyKey: string,
    request: StartChat,
  ): Promise<StartFolder> {
    if ((await this.startedEarlier(key, idempotencyKey, request)) !== null) {
      return { folder: null };
    }
    const { project } = await this.placeOf(request);
    return { folder: project.folder };
  }

  /** Start a chat once: the same request again, its answer lost or its first message never sent, ends in the same chat. */
  async start(
    key: AccessKey,
    idempotencyKey: string,
    request: StartChat,
    context: StartContext = {},
  ): Promise<{ chat: ExternalChat; created: boolean }> {
    const id = chatIdOf(key, idempotencyKey);
    const previous = this.starting.get(id) ?? Promise.resolve();
    const start = previous
      .catch(() => undefined)
      .then(() => this.startOnce(key, id, idempotencyKey, request, context));
    this.starting.set(id, start);
    try {
      return await start;
    } finally {
      if (this.starting.get(id) === start) {
        this.starting.delete(id);
      }
    }
  }

  async list({
    project,
    limit,
    before,
  }: ListExternalChatsQuery): Promise<ExternalChatPage> {
    const projectId =
      project === undefined ? undefined : (await this.projectNamed(project)).id;
    const page = await this.runs.conversations(
      {
        projectId,
        limit: limit + 1,
        ...(before === undefined ? {} : { before: cursorOf(before) }),
      },
      this.em.fork(),
    );
    const shown = page.slice(0, limit);
    const last = shown.at(-1);
    return {
      chats: (await this.chats.runWiresOf(shown.map(({ id }) => id))).map(
        (wire) => this.chatOf(wire),
      ),
      next:
        page.length > limit && last !== undefined
          ? `${last.createdAt.getTime()}_${last.id}`
          : null,
    };
  }

  async read(
    chatId: string,
    { after, limit }: ReadExternalChatQuery,
  ): Promise<ExternalChatReading> {
    await this.require(chatId);
    // Before the rows: a turn it says is over has all of them below.
    const chat = await this.wireOf(chatId);
    const page = await this.events.page(chatId, after, limit);
    return { chat, waiting: await this.events.waiting(chatId), ...page };
  }

  /** The chat, or `404 CHAT_NOT_FOUND`: a team's run and Geniro's own chats are none of a program's. */
  async require(chatId: string): Promise<Run> {
    const run = await this.runs.conversation(chatId, this.em.fork());
    if (run === null || !isChatRun(run)) {
      throw new NotFoundException('CHAT_NOT_FOUND', 'There is no such chat');
    }
    return run;
  }

  async send(
    key: AccessKey,
    chatId: string,
    idempotencyKey: string,
    message: string,
  ): Promise<ExternalSent> {
    await this.require(chatId);
    return this.acts.ask(chatId, {
      kind: 'programSend',
      text: message,
      messageId: messageIdOf(key, chatId, idempotencyKey),
    });
  }

  private async sendHere(
    chatId: string,
    message: string,
    messageId: string,
  ): Promise<ExternalSent> {
    const run = await this.require(chatId);
    const { seq } = await this.deliver(run, message, messageId);
    return { id: chatId, status: await this.statusOf(chatId), seq };
  }

  async answer(
    chatId: string,
    request: AnswerExternal,
  ): Promise<ExternalAnswered> {
    await this.require(chatId);
    return this.acts.ask(chatId, { kind: 'programAnswer', ...request });
  }

  /**
   * Answer a question, or allow a command of the agent CLI's own once. What
   * kind of card it is is judged by where the card was raised, before anything
   * is answered: every other card is a person's in Geniro.
   */
  private async answerHere(
    chatId: string,
    request: AnswerExternal,
  ): Promise<ExternalAnswered> {
    await this.require(chatId);
    const { question: cardId } = request;
    const open = this.approvals
      .listByRun(chatId)
      .find(({ requestId }) => requestId === cardId);
    if (open === undefined) {
      const accepted = this.approvals.acceptedOf(chatId, cardId);
      if (accepted === null) {
        await this.assertAnsweredSo(chatId, request);
      } else {
        assertFits(accepted.origin, request);
        assertSameAnswer(accepted.given ?? null, request);
        await handedOver(accepted);
      }
      return { status: await this.statusOf(chatId) };
    }
    assertFits(open.origin, request);
    if (request.answer !== undefined) {
      this.answers.answer(
        chatId,
        cardId,
        { text: request.answer, images: [] },
        'remote',
      );
    } else {
      this.answers.verdict(
        chatId,
        cardId,
        { allow: request.allow === true },
        'remote',
      );
    }
    await handedOver(open);
    return { status: await this.statusOf(chatId) };
  }

  async stop(chatId: string): Promise<ExternalStopped> {
    await this.require(chatId);
    return this.acts.ask(chatId, { kind: 'programStop' });
  }

  private async stopHere(chatId: string): Promise<ExternalStopped> {
    const run = await this.require(chatId);
    const { cancelled } =
      run.teamId === null
        ? await this.chats.cancel(chatId)
        : await this.executor.cancel(chatId);
    return { stopped: cancelled };
  }

  private async startOnce(
    key: AccessKey,
    id: string,
    idempotencyKey: string,
    request: StartChat,
    context: StartContext,
  ): Promise<{ chat: ExternalChat; created: boolean }> {
    const firstMessageId = messageIdOf(key, id, idempotencyKey);
    const earlier = await this.startedEarlier(key, idempotencyKey, request);
    if (earlier !== null) {
      await this.sendFirstMessage(earlier, request.message, firstMessageId);
      return { chat: await this.wireOf(id), created: false };
    }
    const { project, worker } = await this.placeOf(request);
    const shared = {
      ...context,
      runId: id,
      cwd: project.folder,
      projectId: project.id,
      startedBy: {
        keyId: key.id,
        keyName: key.name,
        digest: startDigestOf(request),
      },
    };
    if ('cli' in worker) {
      await this.chats.startChat({
        ...shared,
        agentKind: worker.cli,
        firstMessage: request.message,
      });
      await this.sendFirstMessage(
        await this.require(id),
        request.message,
        firstMessageId,
      );
    } else {
      await this.executor.startAgentRun(worker.savedAgentId, {
        ...shared,
        prompt: request.message,
      });
    }
    return { chat: await this.wireOf(id), created: true };
  }

  /** The chat this number started before; refused when it was asked for something else. */
  private async startedEarlier(
    key: AccessKey,
    idempotencyKey: string,
    request: StartChat,
  ): Promise<Run | null> {
    const run = await this.runs.getById(
      chatIdOf(key, idempotencyKey),
      this.em.fork(),
    );
    if (run === null) {
      return null;
    }
    if (readStartedBy(run.startedBy)?.digest !== startDigestOf(request)) {
      throw keyReused();
    }
    return run;
  }

  /** A stop between the chat's row and its first message leaves a chat with nothing said in it. */
  private async sendFirstMessage(
    run: Run,
    message: string,
    messageId: string,
  ): Promise<void> {
    const said = await this.items.firstUserMessage(run.id, this.em.fork());
    if (said === null) {
      await this.deliver(run, message, messageId);
    }
  }

  private async deliver(
    run: Run,
    message: string,
    messageId: string,
  ): Promise<ItemWire> {
    if (run.archivedAt !== null) {
      throw new ConflictException(
        'CHAT_ARCHIVED',
        'This chat is in the archive. Take it out in Geniro to write to it',
      );
    }
    try {
      return await this.messages.sendHere(run, {
        text: message,
        byPerson: true,
        messageId,
      });
    } catch (error) {
      if (error instanceof ConflictException) {
        if (error.errorCode === 'RUN_BUSY') {
          throw new ConflictException(
            'BUSY',
            'The agent works and takes no message now. Send it again once the turn has ended',
          );
        }
        if (error.errorCode === 'CLIENT_MESSAGE_ID_CONFLICT') {
          throw keyReused();
        }
      }
      throw error;
    }
  }

  /** The answer a closed card was given: the same one is accepted again, after a restart as well. */
  private async assertAnsweredSo(
    chatId: string,
    request: AnswerExternal,
  ): Promise<void> {
    const rows = await this.items.rowsByPayloadId(
      chatId,
      ['approval_request', 'approval_verdict'],
      [request.question],
      undefined,
      this.em.fork(),
    );
    const payloadOf = (kind: string): Record<string, unknown> | null => {
      const row = rows.find((candidate) => candidate.kind === kind);
      return row === undefined ? null : asRecord(parseJsonColumn(row.payload));
    };
    const asked = payloadOf('approval_request');
    if (asked === null) {
      throw new NotFoundException(
        'QUESTION_NOT_FOUND',
        'This chat asked no such question',
      );
    }
    assertFits(readCardOrigin(asked.cardOrigin), request);
    const verdict = payloadOf('approval_verdict');
    if (verdict === null) {
      throw new ConflictException(
        'QUESTION_CLOSED',
        'The agent no longer waits for this answer',
      );
    }
    assertSameAnswer(verdict, request);
  }

  private async placeOf(
    request: StartChat,
  ): Promise<{ project: Project; worker: Worker }> {
    const named =
      request.project === undefined
        ? null
        : await this.projectNamed(request.project);
    const worker = await this.workerNamed(request.agent, named?.id ?? null);
    if (named !== null) {
      return { project: named, worker };
    }
    const projects = await this.projects.listAll(this.em.fork());
    const own =
      'savedAgentId' in worker && worker.projectId !== null
        ? projects.find(({ id }) => id === worker.projectId)
        : projects.length === 1
          ? projects[0]
          : undefined;
    if (own === undefined) {
      throw new BadRequestException(
        'PROJECT_REQUIRED',
        projects.length === 0
          ? 'This Geniro has no project yet. Add one in Geniro, a chat works in its folder'
          : 'Name the project the chat works in',
      );
    }
    return { project: own, worker };
  }

  private async projectNamed(name: string): Promise<Project> {
    const projects = await this.projects.listAll(this.em.fork());
    const wanted = name.toLowerCase();
    return theOne(
      'project',
      name,
      projects.filter(({ id }) => id === name),
      projects.filter(
        ({ name: title, taskKey }) =>
          title.toLowerCase() === wanted || taskKey?.toLowerCase() === wanted,
      ),
    );
  }

  /** A saved agent before a CLI of the same name: the person named it so. */
  private async workerNamed(
    name: string,
    projectId: string | null,
  ): Promise<Worker> {
    const wanted = name.toLowerCase();
    const agents =
      projectId === null
        ? (await this.agents.list()).agents
        : await this.agents.visibleIn(projectId);
    const byId = agents.filter(({ id }) => id === name);
    const cli = Object.values(AgentKind).find(
      (kind) => kind === wanted || this.cliName(kind).toLowerCase() === wanted,
    );
    const byName = agents.filter(
      ({ agent }) => agent.name.toLowerCase() === wanted,
    );
    if (byId.length === 0 && byName.length === 0 && cli !== undefined) {
      return { cli };
    }
    const found = theOne('agent', name, byId, byName);
    return { savedAgentId: found.id, projectId: found.projectId };
  }

  private cliName(kind: AgentKind): string {
    return this.adapters.for(kind).getConfig().identity.shortName;
  }

  private async wireOf(chatId: string): Promise<ExternalChat> {
    const [wire] = await this.chats.runWiresOf([chatId]);
    if (wire === undefined) {
      throw new NotFoundException('CHAT_NOT_FOUND', 'There is no such chat');
    }
    return this.chatOf(wire);
  }

  private chatOf(wire: RunWire): ExternalChat {
    return {
      id: wire.id,
      status: externalStatusOf(
        wire.status,
        this.approvals.awaitingFor(wire.id) !== null || awaitsThere(wire),
      ),
      title: wire.title,
      agent: this.agentOf(wire),
      project:
        wire.project === null
          ? null
          : { id: wire.project.id, name: wire.project.name },
      createdAt: wire.createdAt,
    };
  }

  private agentOf({ agentId, workerName, agentKind }: RunWire): {
    id: string;
    name: string;
  } {
    if (agentId !== null) {
      return { id: agentId, name: workerName ?? agentId };
    }
    const kind = AgentKindSchema.parse(agentKind);
    return { id: kind, name: this.cliName(kind) };
  }

  private async statusOf(chatId: string): Promise<ExternalStatus> {
    const state = await this.events.state(chatId);
    if (state === null) {
      throw new NotFoundException('CHAT_NOT_FOUND', 'There is no such chat');
    }
    return state.status;
  }
}

/** A copy holds no open card, only its machine's word that there is one. */
function awaitsThere({ machine, awaiting }: RunWire): boolean {
  return (machine ?? null) !== null && (awaiting ?? null) !== null;
}

function keyReused(): ConflictException {
  return new ConflictException(
    'IDEMPOTENCY_KEY_REUSED',
    'This Idempotency-Key was already used for another request',
  );
}

/** Waits for an answer to reach the agent, though not for as long as a running turn may hold it back. */
async function handedOver(card: PendingApproval): Promise<void> {
  await Promise.race([
    card.handedOver,
    new Promise((resolve) => {
      setTimeout(resolve, HAND_OVER_WAIT_MS).unref();
    }),
  ]);
}

/** The answer a card took: the same one again is taken as the same, any other is refused. */
function assertSameAnswer(
  given: { allow?: unknown; answer?: unknown } | null,
  request: AnswerExternal,
): void {
  const same =
    request.answer !== undefined
      ? given?.allow === true && given.answer === request.answer
      : given?.allow === request.allow;
  if (!same) {
    throw new ConflictException(
      'ALREADY_ANSWERED',
      'This was already answered, with another answer',
    );
  }
}

function assertFits(
  origin: ReturnType<typeof readCardOrigin>,
  request: AnswerExternal,
): void {
  if (origin === 'geniro') {
    throw new ForbiddenException(
      'ANSWER_IN_GENIRO',
      'Only a person in Geniro can answer this',
    );
  }
  if ((origin === 'question') !== (request.answer !== undefined)) {
    throw new BadRequestException(
      'WRONG_ANSWER_KIND',
      origin === 'question'
        ? 'This is a question: send `answer` with your words'
        : 'This is a permission: send `allow`, true or false',
    );
  }
}

/** An id names one thing; a name may name several, which is refused with their ids. */
function theOne<T extends { id: string }>(
  what: 'project' | 'agent',
  name: string,
  byId: readonly T[],
  byName: readonly T[],
): T {
  const found = byId.length > 0 ? byId : byName;
  const [first, ...others] = found;
  if (first === undefined) {
    throw new NotFoundException(
      what === 'project' ? 'PROJECT_NOT_FOUND' : 'AGENT_NOT_FOUND',
      `There is no ${what} "${name}"`,
    );
  }
  if (others.length > 0) {
    throw new ConflictException(
      'AMBIGUOUS',
      `Several ${what}s are called "${name}": ${found.map(({ id }) => id).join(', ')}. Name one by its id`,
    );
  }
  return first;
}

function cursorOf(before: string): { createdAt: Date; id: string } {
  const match = /^(\d{1,15})_(.+)$/.exec(before);
  if (match === null) {
    throw new BadRequestException(
      'BAD_CURSOR',
      '`before` takes the `next` of the page before',
    );
  }
  return { createdAt: new Date(Number(match[1])), id: match[2]! };
}
