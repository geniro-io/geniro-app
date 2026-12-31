import { closeSync, createReadStream, type ReadStream } from 'node:fs';
import { join } from 'node:path';

import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  InternalException,
  NotFoundException,
} from '@packages/common';

import { environment } from '../../../environments';
import { ItemDao } from '../../agents/dao/item.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ChatService } from '../../agents/services/chat.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import {
  type ArtifactFileKind,
  openArtifactFile,
} from '../../agents/utils/artifact-image-policy';
import { isInstalled } from '../../agents/utils/installed-agent';
import { localMediaRoots } from '../../agents/utils/local-media-roots';
import { HomeStores } from '../../machine-sync/services/home-stores.service';
import { MACHINE_EXCHANGE_FORMAT } from '../../machines/machines.types';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { RunHomes } from '../../machines/services/run-homes.registry';
import {
  type AgentKind,
  isTerminalRunStatus,
  type RunStatus,
} from '../../runs/runs.types';
import { TaskSettleService } from '../../tasks/services/task-settle.service';
import { TASK_UPLOAD_MAX_BYTES } from '../../tasks/tasks.types';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import { MachineCopyDao, type RawRow } from '../dao/machine-copy.dao';
import type {
  AskedOfChat,
  CopyPage,
  CopyRequest,
  FinishedChats,
  MachineFacts,
  MachineStart,
  OwnChats,
} from '../machine-chats.types';
import { filesOf } from '../utils/chat-files';
import { digestOf, digestOfRows, messageDigests } from '../utils/digest';

const PAGE_ROWS = 400;
const PAGE_CHARS = 4_000_000;
/** An ask is repeated at once, when its answer was lost. */
const ANSWERS_KEPT = 200;
/** A server used for years by itself does not send every chat it ever had. */
const OWN_CHATS = 200;
const WORKED_FILES: ArtifactFileKind = {
  code: 'FILE',
  noun: 'file',
  plural: 'files',
  drawnBy: 'a card',
};

/**
 * The side of the machine a chat runs on: what the owner's other Geniro asks
 * to start one here and to keep its copy of it.
 */
@Injectable()
export class MachineExchangeService implements OnModuleInit {
  private readonly said = new Map<string, Promise<unknown>>();
  /** Chats whose card is finished where they were started, until they work again. */
  private readonly over = new Set<string>();

  constructor(
    private readonly rows: MachineCopyDao,
    private readonly items: ItemDao,
    private readonly seqs: ItemSeqAllocator,
    private readonly chats: ChatService,
    private readonly teams: TeamExecutorService,
    private readonly adapters: AgentAdapterRegistry,
    private readonly acts: MachineActs,
    private readonly homes: RunHomes,
    private readonly stores: HomeStores,
    private readonly settle: TaskSettleService,
    private readonly bus: AgentEventBus,
  ) {}

  onModuleInit(): void {
    this.acts.answers('finishWork', async (runId) => {
      const done = await this.settle.endProcesses(runId);
      if (done) {
        this.over.add(runId);
      }
      return { done };
    });
    this.bus.allStatuses().subscribe(({ runId, status }) => {
      if (status === 'running') {
        this.over.delete(runId);
      }
    });
  }

  facts(): MachineFacts {
    return {
      format: MACHINE_EXCHANGE_FORMAT,
      agents: [...this.adapters.all().keys()].filter(isInstalled),
    };
  }

  /**
   * Starts the chat as it was put together elsewhere; this library and its
   * projects' instructions take no part. The asker drops a start it is refused,
   * so an error after the chat was made is never answered as a refusal.
   */
  async start(asked: MachineStart): Promise<CopyPage> {
    try {
      return await this.make(asked);
    } catch (error) {
      const runId = asked.chat?.runId ?? asked.team?.runId;
      if (
        runId !== undefined &&
        (await this.rows.runRow(runId)) !== undefined
      ) {
        throw new InternalException(
          'MACHINE_START_UNFINISHED',
          error instanceof Error ? error.message : String(error),
        );
      }
      throw error;
    }
  }

  private async make({
    format,
    home,
    projectInstructions,
    note,
    chat,
    team,
  }: MachineStart): Promise<CopyPage> {
    assertFormat(format);
    const runId = chat?.runId ?? team?.runId;
    if (runId !== undefined) {
      await this.stores.open(home.geniroId);
      this.homes.add(runId, home);
    }
    if (chat !== undefined) {
      this.assertInstalled([{ name: null, agent: chat.agentKind }]);
      const { openingNote, ...asked } = chat;
      const { id } = await this.chats.startChat({
        ...asked,
        projectInstructions,
        home,
      });
      if (openingNote !== undefined) {
        await this.chats.noteInfo(id, openingNote);
      }
      await this.tell(id, note);
      return this.wholePage(id);
    }
    if (team === undefined) {
      throw new BadRequestException('NOTHING_TO_START');
    }
    const {
      slug,
      name,
      agentId,
      commitIdentity,
      team: members,
      openingNote,
      ...input
    } = team;
    this.assertInstalled(members.members);
    const { id } = await this.teams.startGivenTeam({
      ...input,
      slug,
      team: {
        ...members,
        members: members.members.map((member) => ({
          ...member,
          ...(member.pool === undefined
            ? {}
            : { pool: member.pool.filter(({ agent }) => isInstalled(agent)) }),
        })),
      },
      given: { name, agentId, projectInstructions, commitIdentity, home },
    });
    if (openingNote !== undefined) {
      await this.chats.noteInfo(id, openingNote);
    }
    await this.tell(id, note);
    return this.wholePage(id);
  }

  private async tell(runId: string, note: string | null): Promise<void> {
    if (note !== null) {
      await this.chats.noteInfo(runId, note);
    }
  }

  /** What a copy lacks: rows first, everything beside them with the last of them. */
  async copy(runId: string, request: CopyRequest): Promise<CopyPage> {
    assertFormat(request.format);
    const run = await this.rows.runRow(runId);
    const [wire] = await this.chats.runWiresOf([runId]);
    if (run === undefined || wire === undefined) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    const through = this.seqs.writtenThrough(
      runId,
      await this.items.maxSeq(runId, this.rows.fork()),
    );
    const read = await this.rows.itemsAfter(
      runId,
      request.afterSeq,
      through,
      PAGE_ROWS,
    );
    const items = fitting(read);
    const last = Number(items.at(-1)?.seq ?? request.afterSeq);
    const more = last < through && items.length > 0;
    const messages = messageDigests(
      await this.rows.userMessages(runId, request.afterSeq),
    );
    return {
      format: MACHINE_EXCHANGE_FORMAT,
      items,
      more,
      rewritten: await this.rows.itemsAt(runId, request.rows ?? []),
      messages: digestOf(messages) === request.messages ? null : messages,
      run,
      wire: { ...wire },
      tables:
        more || request.tables === null
          ? null
          : (await this.rows.sideTables(runId))
              .map((table) => ({ ...table, digest: digestOfRows(table.rows) }))
              .filter(({ name, digest }) => request.tables?.[name] !== digest),
      files: more || request.tables === null ? null : await filesOf(runId),
    };
  }

  async ask(
    runId: string,
    { id, ask }: AskedOfChat,
  ): Promise<{ said: unknown }> {
    const known = this.said.get(id);
    if (known !== undefined) {
      return { said: await known };
    }
    const answer = this.acts.perform(runId, ask);
    this.said.set(id, answer);
    const [oldest] = this.said.keys();
    if (this.said.size > ANSWERS_KEPT && oldest !== undefined) {
      this.said.delete(oldest);
    }
    return { said: await answer };
  }

  async finished(runIds: readonly string[]): Promise<FinishedChats> {
    const answer: FinishedChats = { archived: [], unknown: [] };
    for (const runId of runIds) {
      const run = await this.rows.runRow(runId);
      if (run === undefined) {
        answer.unknown.push(runId);
      } else if (
        run.archived_at !== null ||
        (this.over.has(runId) && isTerminalRunStatus(run.status as RunStatus))
      ) {
        answer.archived.push(runId);
      }
    }
    return answer;
  }

  async own(): Promise<OwnChats> {
    return { runIds: await this.rows.ownChats(OWN_CHATS) };
  }

  async file(runId: string, path: string): Promise<ReadStream> {
    const files = await filesOf(runId);
    if (!files.some((file) => file.path === path)) {
      throw new NotFoundException(
        'FILE_NOT_FOUND',
        'the chat has no such file',
      );
    }
    return createReadStream(join(environment.userDataDir, path));
  }

  /** A file the chat's agent made or was shown: from where the chat works and from where scratch files go, no other. */
  async workedFile(runId: string, path: string): Promise<ReadStream> {
    const [chat] = await this.chats.runWiresOf([runId]);
    if (chat === undefined) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    const { fd, size } = openArtifactFile(
      path,
      localMediaRoots(chat.cwd),
      WORKED_FILES,
    );
    if (size > TASK_UPLOAD_MAX_BYTES) {
      closeSync(fd);
      throw new BadRequestException(
        'FILE_TOO_LARGE',
        `${path} is over the ${TASK_UPLOAD_MAX_BYTES / 1024 / 1024} MB a card's file may be`,
      );
    }
    return createReadStream('', { fd });
  }

  private wholePage(runId: string): Promise<CopyPage> {
    return this.copy(runId, {
      format: MACHINE_EXCHANGE_FORMAT,
      afterSeq: -1,
      messages: '',
      tables: {},
    });
  }

  private assertInstalled(
    members: readonly { name: string | null; agent: AgentKind }[],
  ): void {
    const missing = members.filter(({ agent }) => !isInstalled(agent));
    if (missing.length > 0) {
      const words = missing.map(({ name, agent }) => {
        const { shortName } = this.adapters.for(agent).getConfig().identity;
        return name === null ? shortName : `${name} (${shortName})`;
      });
      throw new ConflictException(
        'MACHINE_CLI_MISSING',
        `Not installed there: ${words.join(', ')}`,
      );
    }
  }
}

function assertFormat(format: number): void {
  if (format !== MACHINE_EXCHANGE_FORMAT) {
    throw new ConflictException(
      'MACHINE_FORMAT',
      'The two Geniros are of versions too far apart to share a chat',
    );
  }
}

/** As many rows as one answer carries; always at least one. */
function fitting(rows: readonly RawRow[]): RawRow[] {
  let chars = 0;
  const cut = rows.findIndex((row, index) => {
    chars += String(row.payload).length;
    return index > 0 && chars > PAGE_CHARS;
  });
  return cut === -1 ? [...rows] : rows.slice(0, cut);
}
