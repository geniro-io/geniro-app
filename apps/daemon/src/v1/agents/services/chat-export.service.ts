import { Readable } from 'node:stream';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';
import type { z } from 'zod';

import { DAEMON_VERSION } from '../../../utils/daemon-version';
import type { NodeState } from '../../runs/entity/node-state.entity';
import type { Run } from '../../runs/entity/run.entity';
import {
  CHAT_EXPORT_FORMAT_VERSION,
  type ChatExportCallWire,
  type ChatExportNodeWire,
  type ChatExportRunWire,
  ChatExportWireSchema,
  type ItemWire,
  type RunWaterfallLane,
} from '../chat.types';
import { NodeStateDao } from '../dao/node-state.dao';
import { RunDao } from '../dao/run.dao';
import { WallTurnDao } from '../dao/wall-turn.dao';
import { readAgentOptions } from '../utils/agent-options';
import { foldConversationTotals } from '../utils/conversation-totals';
import { readModelParameters } from '../utils/model-parameters';
import { USAGE_ITEM_KINDS } from '../utils/usage-figures';
import { servedWorkedMs } from '../utils/wall-worked';
import { ChatService } from './chat.service';
import { ChatMetricsService } from './chat-metrics.service';
import { ChatWaterfallService } from './chat-waterfall.service';
import { RunKindRowsCache } from './run-kind-rows.cache';

const ExportHeadSchema = ChatExportWireSchema.omit({ items: true });
const ExportItemSchema = ChatExportWireSchema.shape.items.element;

/**
 * One conversation, assembled into a file the user can keep.
 *
 * It exists because the app had nowhere to hand a whole thread from. What a
 * reader needs to diagnose a turn is spread across four tables and three of the
 * run's own columns — the transcript with its raw tool payloads, which member ran
 * on which CLI, what the thread cost, and the settings the turns actually ran
 * under — and the one place all of it is reachable at once is here.
 *
 * It COMPOSES and reads nothing itself, which is the rule the module's other
 * services follow: the transcript comes from {@link ChatService.historyPages} and
 * the spend from {@link ChatMetricsService.readTotals} and each member's and
 * call's from the waterfall and the conversation fold, so an exported item is
 * the item the history route serves, without a page's serving key, and an
 * exported total is the figure the header shows. A second projection here is how the file and the
 * screen would come to disagree about the same conversation.
 *
 * Kind-BLIND, like the history and rename routes it sits beside: a team
 * run's transcript is worth exporting for the same reason a chat's is, and the
 * `nodes` array is where that kind carries most of its evidence. Only the
 * routes that COMMAND an engine have to know which one they are talking to.
 */
@Injectable()
export class ChatExportService {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly nodeStateDao: NodeStateDao,
    private readonly chats: ChatService,
    private readonly metrics: ChatMetricsService,
    private readonly wallTurns: WallTurnDao,
    private readonly waterfall: ChatWaterfallService,
    private readonly kindRows: RunKindRowsCache,
  ) {}

  /** The document as its JSON text (`ChatExportWireSchema`), page by page: a long thread's is hundreds of megabytes. */
  async export(runId: string): Promise<Readable> {
    const head = JSON.stringify(ExportHeadSchema.parse(await this.head(runId)));
    return Readable.from(this.document(runId, head));
  }

  private async *document(runId: string, head: string): AsyncGenerator<string> {
    yield `${head.slice(0, -1)},"items":[`;
    let separator = '';
    for await (const page of this.chats.historyPages(runId)) {
      if (page.length > 0) {
        yield (
          separator +
          page
            .map((item) =>
              JSON.stringify(ExportItemSchema.parse(withoutPageKey(item))),
            )
            .join(',')
        );
        separator = ',';
      }
    }
    yield ']}';
  }

  /** Everything in the document but its transcript. */
  private async head(runId: string): Promise<z.infer<typeof ExportHeadSchema>> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    const nodes = await this.nodeStateDao.listByRun(runId, em);
    const wallByNode = await this.wallTurns.nodeSums(runId, em);
    const team = run.teamId !== null;
    const lanes: readonly RunWaterfallLane[] = team
      ? ((await this.waterfall.fold(runId))?.lanes ?? [])
      : [];
    const laneOf = new Map<string | null, RunWaterfallLane>(
      lanes.map((lane) => [lane.memberId, lane]),
    );
    const calls: ChatExportCallWire[] = team ? await this.callSpend(runId) : [];
    return {
      formatVersion: CHAT_EXPORT_FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      daemonVersion: DAEMON_VERSION,
      run: exportRun(run),
      totals: await this.metrics.readTotals(runId),
      nodes: nodes.map((node) =>
        exportNode(
          node,
          wallByNode.get(node.memberId),
          laneOf.get(node.memberId),
        ),
      ),
      calls,
    };
  }

  /** Each agent-to-agent call's spend, failed and stopped turns included. */
  private async callSpend(runId: string): Promise<ChatExportCallWire[]> {
    const { byCall } = foldConversationTotals(
      await this.kindRows.rowsOf(runId, USAGE_ITEM_KINDS),
    );
    return [...byCall].map(([callId, { totals }]) => ({
      callId,
      turns: totals.turns,
      costUsd: totals.costUsd,
      estimatedCostUsd: totals.estimatedCostUsd,
    }));
  }
}

function withoutPageKey(item: ItemWire): ItemWire {
  const { payload } = item;
  return item.kind === 'show_artifact' &&
    typeof payload === 'object' &&
    payload !== null
    ? { ...item, payload: { ...payload, key: undefined } }
    : item;
}

/**
 * The run row for the file.
 *
 * `lastMetricsReading` is passed through as PARSED JSON where it parses and as
 * null where it does not, rather than as the raw string the column holds: the
 * whole document is JSON, and a field that is itself an escaped JSON string is
 * one a reader has to unwrap by hand. Unreadable is reported as absent on the
 * rule {@link readModelParameters} follows — a column that cannot be read must
 * not fail the export of the conversation around it.
 */
function exportRun(run: Run): ChatExportRunWire {
  return {
    id: run.id,
    teamId: run.teamId,
    status: run.status,
    title: run.title,
    agentKind: run.agentKind,
    location: run.location,
    cwd: run.cwd,
    startSha: run.startSha,
    startDirty: run.startDirty,
    model: run.model,
    approval: run.approval,
    effort: run.effort,
    contextWindow: run.contextWindow,
    autoCompactPercent: run.autoCompactPercent,
    modelParameters: readModelParameters(run.modelParameters),
    contextTokens: run.contextTokens,
    contextWindowTokens: run.contextWindowTokens,
    configDir: run.configDir,
    groupId: run.groupId,
    customInstructions: run.customInstructions,
    replyLanguage: run.replyLanguage,
    taskInstructions: run.taskInstructions,
    teamInstructions: run.teamInstructions,
    projectInstructions: run.projectInstructions,
    memoryIndex: run.memoryIndex,
    knowledgeIndex: run.knowledgeIndex,
    nativeMemoryOff: run.nativeMemoryOff,
    agentOptions:
      run.agentOptions === null ? null : readAgentOptions(run.agentOptions),
    lastMetricsReading: parseOrNull(run.lastMetricsReading),
    pendingContext: run.pendingContext,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
  };
}

function exportNode(
  node: NodeState,
  wallMs: number | undefined,
  lane: RunWaterfallLane | undefined,
): ChatExportNodeWire {
  return {
    memberId: node.memberId,
    status: node.status,
    agentKind: node.agentKind,
    model: node.model,
    agentSessionId: node.agentSessionId,
    startedAt: node.startedAt,
    endedAt: node.endedAt,
    error: node.error,
    workedMs: servedWorkedMs(node.workedMs, wallMs, node),
    turns: lane?.turns ?? 0,
    costUsd: lane?.costUsd ?? null,
    estimatedCostUsd: lane?.estimatedCostUsd ?? null,
  };
}

function parseOrNull(raw: string | null): unknown {
  if (raw === null || raw.trim() === '') {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
