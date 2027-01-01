import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import type { RunWire } from '../../agents/chat.types';
import { ChatService } from '../../agents/services/chat.service';
import { MachineSync } from '../../machine-sync/services/machine-sync.service';
import type { ChatAsk } from '../../machines/machines.types';
import {
  type ChatAnswers,
  type HeldFile,
  type MachineAct,
  MachineActs,
} from '../../machines/services/machine-acts.service';
import {
  asHttp,
  MachineAnswerLost,
  MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import {
  MachineLinks,
  type OpenLink,
} from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { isMachineSilence } from '../../machines/utils/machine-refusals';
import { overMachine } from '../../machines/utils/machine-state';
import { ChatPermits } from './chat-permits.service';
import { MachineCodeService } from './machine-code.service';
import { MachineCopiesService } from './machine-copies.service';
import { TravellingFiles } from './travelling-files.service';

/** A read that takes longer is answered from the copy. */
const READ_TIMEOUT_MS = 8_000;
const FILE_TIMEOUT_MS = 60_000;
const PLACE_WRITE_TIMEOUT_MS = 60_000;

export interface ChatRequest {
  runId: string;
  method: string;
  /** With its query, as the window asked. */
  path: string;
  body: unknown;
  /** A device paired with this Mac asked, not its owner's window. */
  guest: boolean;
  /** Nothing of the chat's folder is needed for it. */
  needsNoFolder?: boolean;
  /** The part of a file that is wanted. */
  range?: string;
}

/** Passes what the user does with a chat of another machine to that machine. */
@Injectable()
export class MachineForwardService implements OnModuleInit {
  constructor(
    private readonly links: MachineLinks,
    private readonly client: MachineClient,
    private readonly runs: MachineRuns,
    private readonly copies: MachineCopiesService,
    private readonly chats: ChatService,
    private readonly code: MachineCodeService,
    private readonly acts: MachineActs,
    private readonly files: TravellingFiles,
    private readonly permits: ChatPermits,
    private readonly sync: MachineSync,
  ) {}

  onModuleInit(): void {
    this.acts.use({
      ask: (runId, ask) => this.ask(runId, ask),
      askAt: (machineId, runId, ask) => this.askAt(machineId, runId, ask),
      act: (runId, act) => this.byItself(runId, act),
      file: (runId, path) => this.fetch(runId, path),
    });
  }

  /** The machine's answer to a read, or null when only the copy can answer. */
  async read(request: ChatRequest): Promise<{ value: unknown } | null> {
    const link = this.links.open(this.runs.machineOf(request.runId) ?? '');
    if (link === null) {
      return null;
    }
    try {
      return {
        value: await this.client.json(link, {
          ...asked(request),
          timeoutMs: READ_TIMEOUT_MS,
        }),
      };
    } catch (error) {
      if (error instanceof MachineRefusal && !isGone(error)) {
        throw asHttp(error);
      }
      this.copies.catchUpSoon(request.runId);
      return null;
    }
  }

  /** What a machine's CLI offers, without the account this Mac would ask it of; null when the machine cannot say. */
  async readAt(
    machineId: string,
    path: string,
  ): Promise<{ value: unknown } | null> {
    const link = this.links.open(machineId);
    if (link === null) {
      return null;
    }
    const [address, search] = path.split('?', 2);
    const query = new URLSearchParams(search);
    query.delete('location');
    query.delete('configDir');
    try {
      return {
        value: await this.client.json(link, {
          method: 'GET',
          path: `${address}?${query.toString()}`,
          guest: false,
        }),
      };
    } catch {
      return null;
    }
  }

  /** A change to what a CLI offers there, made where the folder is or refused; never made here instead. */
  async writeAt(
    machineId: string,
    request: Pick<ChatRequest, 'method' | 'path' | 'body' | 'guest'>,
  ): Promise<unknown> {
    const link = this.links.require(machineId);
    const [address, search] = request.path.split('?', 2);
    const query = new URLSearchParams(search);
    query.delete('location');
    const { configDir: _account, ...body } = (request.body ?? {}) as Record<
      string,
      unknown
    >;
    try {
      return await this.client.json(link, {
        method: request.method,
        path: `${address}?${query.toString()}`,
        body,
        guest: request.guest,
        // A CLI's switch re-dials its servers before it answers.
        timeoutMs: PLACE_WRITE_TIMEOUT_MS,
      });
    } catch (error) {
      if (error instanceof MachineRefusal) {
        throw asHttp(error);
      }
      throw error;
    }
  }

  /** An answer that is a file, as it comes; null when only the copy can answer. */
  async stream(request: ChatRequest): Promise<IncomingMessage | null> {
    const link = this.links.open(this.runs.machineOf(request.runId) ?? '');
    if (link === null) {
      return null;
    }
    const answer = await this.client
      .send(link, asked(request))
      .catch(() => null);
    if (answer === null) {
      return null;
    }
    if (![200, 206, 416].includes(answer.statusCode ?? 0)) {
      answer.resume();
      return null;
    }
    // A paused player reads nothing for as long as it likes.
    answer.setTimeout(0);
    return answer;
  }

  /** Done there, or refused with nothing written here. */
  async act(request: ChatRequest): Promise<unknown> {
    const { runId } = request;
    const link = await this.linkOf(runId);
    if (beginsWork(request)) {
      await this.sync.hold(link);
    }

    let takeBack = (): void => undefined;
    try {
      if (
        beginsWork(request) &&
        request.method === 'POST' &&
        request.needsNoFolder !== true
      ) {
        await this.code.resume(link, runId);
      }
      takeBack = await this.permits.before(request);
      const said = await this.client.json(link, {
        ...asked(request),
        body: await this.travelling(link, runId, request.body),
      });
      await this.permits.after(request);
      return await this.withOwnFields(runId, said);
    } catch (error) {
      if (error instanceof MachineRefusal) {
        takeBack();
        throw isGone(error) ? await this.gone(runId, link.name) : asHttp(error);
      }
      throw error;
    } finally {
      this.copies.catchUpSoon(runId);
    }
  }

  /**
   * An archive, its undoing or a delete, done there with the chat's folder. A
   * chat gone there already, or of a machine the user removed, leaves nothing
   * to do but with the copy.
   */
  async file(request: ChatRequest): Promise<void> {
    const { runId } = request;
    const link = await this.linkOf(runId, true);
    if (link === null) {
      return;
    }
    const isOver = !request.path.endsWith('/unarchive');
    try {
      if (!isOver) {
        await this.code.placeAgain(link, runId);
      }
      await this.client.json(link, asked(request));
      if (isOver) {
        await this.code.release(link, runId);
      }
    } catch (error) {
      if (!(error instanceof MachineRefusal)) {
        throw error;
      }
      if (!isGone(error)) {
        throw asHttp(error);
      }
    }
  }

  private async ask(runId: string, ask: ChatAsk): Promise<unknown> {
    const link = await this.linkOf(runId);
    const request: ChatRequest = {
      runId,
      method: 'POST',
      path: `/v1/machine-exchange/chats/${runId}/ask`,
      body: { id: randomUUID(), ask: await this.travelling(link, runId, ask) },
      guest: false,
      needsNoFolder: [
        'finishWork',
        'raiseFlag',
        'lowerFlag',
        'lessonRow',
        'archiveIdle',
      ].includes(ask.kind),
    };
    let answer: unknown;
    try {
      answer = await this.act(request);
    } catch (error) {
      if (!(error instanceof MachineAnswerLost)) {
        throw error;
      }
      // Under the id it went out with, the machine answers with what it already did.
      answer = await this.act(request).catch((again: unknown) => {
        // Silent now, it may have done what it was asked before.
        throw isMachineSilence(again) ? error : again;
      });
    }
    if (ask.kind === 'cardSettings') {
      await this.permits.cardSet(runId, ask);
    }
    // The list it is answered from is read from the copy at once.
    if (ask.kind === 'held') {
      await this.copies.catchUp(runId, true);
    }
    return saidOf(answer);
  }

  /** What may be asked again at any time, and needs no copy of the chat here. */
  private async askAt(
    machineId: string,
    runId: string,
    ask: ChatAsk,
  ): Promise<unknown> {
    const link = this.links.require(machineId);
    try {
      return saidOf(
        await this.client.json(link, {
          method: 'POST',
          path: `/v1/machine-exchange/chats/${runId}/ask`,
          body: { id: randomUUID(), ask },
          guest: false,
        }),
      );
    } catch (error) {
      if (error instanceof MachineRefusal) {
        throw isGone(error) ? goneFrom(link.name) : asHttp(error);
      }
      throw error;
    }
  }

  /** What the machine lets go of its disk for this chat, in a folder of its own here. */
  private async fetch(runId: string, path: string): Promise<HeldFile> {
    const link = await this.linkOf(runId);
    const wanted = {
      method: 'GET',
      path: `/v1/machine-exchange/chats/${runId}/worked-file?path=${encodeURIComponent(path)}`,
      guest: false,
      timeoutMs: FILE_TIMEOUT_MS,
    };
    const answer = await this.client.send(link, wanted);
    if (answer.statusCode !== 200) {
      throw asHttp(await this.client.refusal(link, answer, wanted));
    }
    const folder = await mkdtemp(join(tmpdir(), 'geniro-from-machine-'));
    const release = (): Promise<void> =>
      rm(folder, { recursive: true, force: true });
    const here = join(folder, basename(path));
    try {
      await pipeline(answer, createWriteStream(here));
    } catch (error) {
      await release();
      throw error;
    }
    return { path: here, release };
  }

  private async byItself(runId: string, act: MachineAct): Promise<void> {
    const [wire] = await this.chats.runWiresOf([runId]);
    const chat = `/v1/chats/${runId}`;
    const place =
      (wire?.teamId ?? null) === null ? chat : `/v1/teams/runs/${runId}`;
    const request = (path: string): ChatRequest => ({
      runId,
      method: 'POST',
      path,
      body: null,
      guest: false,
    });
    switch (act.kind) {
      case 'stop':
        await this.act(request(`${place}/cancel`));
        return;
      case 'archive':
      case 'unarchive':
        await this.file(request(`${chat}/${act.kind}`));
        await this.copies.catchUp(runId, true);
        return;
      case 'delete':
        await this.file({ ...request(place), method: 'DELETE' });
        void this.code.forget(runId);
        return;
      case 'archived':
        await this.code.release(await this.linkOf(runId), runId);
        await this.copies.catchUp(runId, true);
        return;
      case 'finished': {
        const { done } = (await this.ask(runId, {
          kind: 'finishWork',
        })) as ChatAnswers['finishWork'];
        if (!done) {
          return;
        }
        if (!act.keepFolder) {
          await this.code.release(await this.linkOf(runId), runId);
        }
        await this.copies.setEnded(
          runId,
          act.keepFolder ? 'processes' : 'folder',
        );
      }
    }
  }

  private async linkOf(runId: string): Promise<OpenLink>;
  private async linkOf(runId: string, orGone: true): Promise<OpenLink | null>;
  private async linkOf(
    runId: string,
    orGone = false,
  ): Promise<OpenLink | null> {
    const machineId = this.runs.machineOf(runId) ?? '';
    const open = this.links.open(machineId);
    if (open !== null) {
      return open;
    }
    if (orGone && this.links.isRemoved(machineId)) {
      return null;
    }
    const [wire] = await this.chats.runWiresOf([runId]);
    if (wire?.machine?.gone === true) {
      if (orGone) {
        return null;
      }
      throw await this.gone(runId, wire.machine.name);
    }
    return this.links.require(machineId, wire?.machine?.name);
  }

  private async gone(runId: string, name: string): Promise<ConflictException> {
    await this.copies.catchUp(runId, true);
    return goneFrom(name);
  }

  /** Every text the body gives an agent, by the names the routes use. */
  private async travelling(
    link: OpenLink,
    runId: string,
    body: unknown,
  ): Promise<unknown> {
    if (typeof body !== 'object' || body === null) {
      return body;
    }
    const sent: Record<string, unknown> = { ...body };
    for (const field of ['text', 'answer', 'unsentAnswer']) {
      const text = sent[field];
      if (typeof text === 'string') {
        const [wire] = await this.chats.runWiresOf([runId]);
        sent[field] = await this.files.textFor(
          link,
          runId,
          text,
          wire?.taskId ?? null,
        );
      }
    }
    return sent;
  }

  /** The chat's own row in an answer, under what this Mac keeps of it. */
  private async withOwnFields(runId: string, said: unknown): Promise<unknown> {
    if (!isRow(said, runId) && !isRow(fieldOf(said, 'run'), runId)) {
      return said;
    }
    const [own] = await this.chats.runWiresOf([runId]);
    if (own === undefined) {
      return said;
    }
    return isRow(said, runId)
      ? overMachine(own, said)
      : {
          ...(said as object),
          run: overMachine(own, fieldOf(said, 'run') as RunWire),
        };
  }
}

function asked({ method, path, body, guest, range }: ChatRequest) {
  return {
    method,
    path,
    guest,
    ...(range === undefined ? {} : { headers: { range } }),
    ...(body === undefined || body === null || method === 'GET'
      ? {}
      : { body }),
  };
}

/** Ending something never waits for anything. */
const ENDS = /\/(?:cancel|dismiss|kill|stop)(?:\?|$)/;

/** What may set an agent to work there. */
function beginsWork({ method, path }: ChatRequest): boolean {
  return method !== 'GET' && !ENDS.test(path);
}

function saidOf(answer: unknown): unknown {
  return fieldOf(answer, 'said');
}

function goneFrom(name: string): ConflictException {
  return new ConflictException(
    'MACHINE_CHAT_GONE',
    `This chat was deleted on ${name}. What is here can only be read`,
  );
}

function isGone({ status, code }: MachineRefusal): boolean {
  return status === 404 && code === 'RUN_NOT_FOUND';
}

function fieldOf(value: unknown, field: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[field]
    : undefined;
}

function isRow(value: unknown, runId: string): value is RunWire {
  return (
    fieldOf(value, 'id') === runId && fieldOf(value, 'status') !== undefined
  );
}
