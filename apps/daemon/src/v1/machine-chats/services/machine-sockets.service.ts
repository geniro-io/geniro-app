import { Injectable, Logger, Optional } from '@nestjs/common';
import { io, type Socket } from 'socket.io-client';

import type {
  ItemWire,
  RunDeltaEvent,
  RunStatusEvent,
  SuggestedReplyClosed,
} from '../../agents/chat.types';
import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { ANSWERABILITY_KINDS } from '../../agents/utils/unanswerable';
import { MachineSync } from '../../machine-sync/services/machine-sync.service';
import {
  type HomeReply,
  MACHINE_EXCHANGE_FORMAT,
} from '../../machines/machines.types';
import {
  MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import {
  MachineLinks,
  type OpenLink,
} from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { type AgentKind, isTerminalRunStatus } from '../../runs/runs.types';
import { MachineFactsSchema } from '../machine-chats.types';
import { HomeDoor } from './home-door.service';
import { MachineAlertsService } from './machine-alerts.service';
import { MachineCopiesService } from './machine-copies.service';
import { MachineOwnChats } from './machine-own-chats.service';

/** Geniro there may be updated and back within the silence main allows, so nobody says it changed. */
export const MEET_AGAIN_MS = 60_000;

interface Line {
  /** Port and session: another pair is another way in, and the old line is dead. */
  way: string;
  socket: Socket;
}

/**
 * One connection to each machine that answers. What happens in the chats this
 * Mac has there comes through it and goes on to this Mac's windows as if it had
 * happened here.
 */
@Injectable()
export class MachineSocketsService {
  private readonly logger = new Logger(MachineSocketsService.name);
  private readonly lines = new Map<string, Line>();
  private readonly watched = new Set<string>();
  private readonly met = new Set<string>();
  private meetingAgain: NodeJS.Timeout | null = null;

  constructor(
    private readonly links: MachineLinks,
    private readonly client: MachineClient,
    private readonly runs: MachineRuns,
    private readonly bus: AgentEventBus,
    private readonly copies: MachineCopiesService,
    private readonly kept: MachineSync,
    private readonly door: HomeDoor,
    private readonly profile: ProfileIdentityService,
    private readonly own: MachineOwnChats,
    private readonly signIns: AccountSignIns,
    /** Absent in the positional specs. */
    @Optional() private readonly alerts?: MachineAlertsService,
  ) {}

  /** Opens and drops connections to match the machines there are and the chats on them. */
  sync(): void {
    const open = new Map(
      this.links
        .all()
        .flatMap(({ id }) => this.links.open(id) ?? [])
        .map((link) => [link.id, link]),
    );
    for (const [id, line] of this.lines) {
      const link = open.get(id);
      if (link === undefined || wayOf(link) !== line.way) {
        line.socket.disconnect();
        this.lines.delete(id);
      }
    }
    const answering = this.links.answering();
    for (const id of this.met) {
      if (!answering.some((link) => link.id === id)) {
        this.met.delete(id);
      }
    }
    for (const link of answering) {
      if (!this.met.has(link.id)) {
        this.met.add(link.id);
        void this.meet(link);
      }
    }
    for (const link of open.values()) {
      if (!this.lines.has(link.id)) {
        this.lines.set(link.id, this.connect(link));
      }
    }
  }

  /** A window opened the chat: its words are asked for as they are written. */
  watch(runId: string): void {
    this.watched.add(runId);
    this.lineOf(runId)?.emit('join', { runId });
  }

  unwatch(runId: string): void {
    if (this.watched.delete(runId)) {
      this.lineOf(runId)?.emit('leave', { runId });
    }
  }

  stop(): void {
    if (this.meetingAgain !== null) {
      clearTimeout(this.meetingAgain);
    }
    for (const { socket } of this.lines.values()) {
      socket.disconnect();
    }
    this.lines.clear();
    this.own.stop();
  }

  private lineOf(runId: string): Socket | undefined {
    const machineId = this.runs.machineOf(runId);
    return machineId === null ? undefined : this.lines.get(machineId)?.socket;
  }

  /** Which CLIs the machine has and whether the two can share a chat: what may be started there. */
  private async meet(link: OpenLink): Promise<void> {
    try {
      const { format, agents } = MachineFactsSchema.parse(
        await this.client.json(link, {
          method: 'GET',
          path: '/v1/machine-exchange',
          guest: false,
        }),
      );
      this.found(link, format === MACHINE_EXCHANGE_FORMAT ? agents : null);
    } catch (error) {
      if (error instanceof MachineRefusal && error.status === 404) {
        // Geniro there is from before chats were shared.
        this.found(link, null);
      } else {
        this.met.delete(link.id);
      }
    }
  }

  private found(link: OpenLink, agents: readonly AgentKind[] | null): void {
    this.links.setAgents(link.id, agents);
    if (agents === null) {
      this.meetingAgain ??= setTimeout(() => {
        this.meetingAgain = null;
        this.met.clear();
        this.sync();
      }, MEET_AGAIN_MS).unref();
    }
  }

  /** What the agents there were writing when the machine went quiet, no longer known to be so. */
  private quiet(live: Map<string, RunDeltaEvent>): void {
    for (const delta of live.values()) {
      this.bus.publishDelta({
        ...delta,
        text: '',
        thinkingTokens: null,
        thinkingText: null,
        thinkingSince: null,
        thinkingStretch: null,
        composingTool: null,
        composingBytes: null,
        spentCostUsd: 0,
        spentEstimatedCostUsd: null,
        delegates: undefined,
      });
    }
    live.clear();
  }

  private connect(link: OpenLink): Line {
    const live = new Map<string, RunDeltaEvent>();
    let connections = 0;
    const socket = io(`http://127.0.0.1:${link.port}`, {
      path: '/ws',
      transports: ['websocket'],
      auth: { token: '' },
      extraHeaders: this.client.credentials(link),
    });
    socket.on('connect', () => {
      void this.meet(link);
      void this.alerts?.look(link);
      void this.profile
        .ownId()
        .then((home) => socket.emit('home_here', { home }));
      for (const runId of this.runs.on(link.id)) {
        if (this.watched.has(runId)) {
          socket.emit('join', { runId });
        }
      }
      const connection = ++connections;
      void this.catchUp(link.id).then(() => {
        if (connection === connections) {
          this.copies.setHeard(link.id, true);
        }
        return this.own.look(link);
      });
    });
    socket.on('resource_alerts_changed', () => {
      void this.alerts?.look(link);
    });
    socket.on('disconnect', () => {
      this.alerts?.drop(link.id);
      connections += 1;
      this.copies.setHeard(link.id, false);
      this.quiet(live);
    });
    const ofCopy = (runId: unknown): runId is string =>
      typeof runId === 'string' && this.runs.machineOf(runId) === link.id;
    socket.on('item', (item: ItemWire) => {
      if (ofCopy(item.runId)) {
        this.bus.publish({ runId: item.runId, item });
        // A card waits for the user: its page is copied at once, the rest shortly.
        if ((ANSWERABILITY_KINDS as readonly string[]).includes(item.kind)) {
          void this.copies.catchUp(item.runId);
        } else {
          this.copies.catchUpSoon(item.runId);
        }
      }
    });
    socket.on('agent_delta', (delta: RunDeltaEvent) => {
      if (ofCopy(delta.runId)) {
        live.set(JSON.stringify([delta.runId, delta.ownerKey]), delta);
        this.bus.publishDelta(delta);
      }
    });
    socket.on('run_status', (event: RunStatusEvent) => {
      if (ofCopy(event.runId)) {
        this.passStatus(event);
      } else {
        this.own.heardOf(link, event.runId);
      }
    });
    socket.on('thread_messages_changed', ({ runId }: { runId: string }) => {
      if (ofCopy(runId)) {
        this.bus.publishThreadMessagesChanged(runId);
      }
    });
    // Named by its own id alone: taken or hidden there, it goes here too.
    socket.on('suggested_reply_closed', (closed: SuggestedReplyClosed) => {
      this.bus.publishSuggestedReplyClosed(closed);
    });
    socket.on('review_comments_changed', ({ runId }: { runId: string }) => {
      if (ofCopy(runId)) {
        this.bus.publishReviewCommentsChanged(runId);
      }
    });
    // A message held for a sign-in there goes out when the windows ask again.
    socket.on('sign_ins_changed', () => {
      this.signIns.tellChanged();
    });
    socket.on('runs_changed', ({ runs }: { runs: { id: string }[] }) => {
      for (const { id } of runs) {
        if (ofCopy(id)) {
          void this.copies.catchUp(id, true);
        } else {
          this.own.heardOf(link, id, true);
        }
      }
    });
    socket.on('home_changed', ({ home }: { home: string }) => {
      void this.kept.changedThere(link.id, home);
    });
    socket.on(
      'home_ask',
      (
        asked: { runId?: unknown; ask?: unknown },
        reply: (said: HomeReply) => void,
      ) => {
        void this.door.answer(link, asked).then(reply);
      },
    );
    socket.on('run_deleted', ({ runId }: { runId: string }) => {
      if (ofCopy(runId)) {
        void this.copies.catchUp(runId, true);
      }
    });
    return { way: wayOf(link), socket };
  }

  /** How far this Mac read the chat is its own. An ending is told by the copy, once. */
  private passStatus({
    lastReadRootSeq: _theirs,
    ...event
  }: RunStatusEvent): void {
    if (event.status !== null && isTerminalRunStatus(event.status)) {
      void this.copies.tellEnding(event);
      return;
    }
    if (event.status !== null || event.awaiting !== undefined) {
      void this.copies.catchUp(event.runId);
    } else {
      this.copies.catchUpSoon(event.runId);
    }
    this.bus.publishRunStatus(event);
  }

  /** Brings every copy of the machine's chats to where they stand now; nothing where it does not answer. */
  async catchUp(machineId: string): Promise<void> {
    if (this.links.open(machineId) === null) {
      return;
    }
    const watchedFirst = this.runs
      .on(machineId)
      .toSorted(
        (a, b) => Number(this.watched.has(b)) - Number(this.watched.has(a)),
      );
    for (const runId of watchedFirst) {
      await this.copies.catchUp(runId, true);
    }
    this.logger.log(`caught up with the chats of a machine`);
  }
}

function wayOf({ port, session }: OpenLink): string {
  return `${port} ${session}`;
}
