import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join, sep } from 'node:path';

import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import { environment } from '../../../environments';
import type { RunWire } from '../../agents/chat.types';
import { ChatService } from '../../agents/services/chat.service';
import { CHAT_UPLOADS_DIR_NAME } from '../../agents/services/chat-upload-store.service';
import type { ChatAsk } from '../../machines/machines.types';
import {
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
import { overMachine } from '../../machines/utils/machine-state';
import { MachineCopiesService } from './machine-copies.service';
import { MachinePlacementService } from './machine-placement.service';

/** A read that takes longer is answered from the copy. */
const READ_TIMEOUT_MS = 8_000;

const UPLOAD_PATH = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

export interface ChatRequest {
  runId: string;
  method: string;
  /** With its query, as the window asked. */
  path: string;
  body: unknown;
  /** A device paired with this Mac asked, not its owner's window. */
  guest: boolean;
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
    private readonly placement: MachinePlacementService,
    private readonly acts: MachineActs,
  ) {}

  onModuleInit(): void {
    this.acts.use({
      ask: (runId, ask) => this.ask(runId, ask),
      act: (runId, act) => this.byItself(runId, act),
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
    try {
      const said = await this.client.json(link, {
        ...asked(request),
        body: await this.travelling(link, request.body),
      });
      return await this.withOwnFields(runId, said);
    } catch (error) {
      if (error instanceof MachineRefusal) {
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
        const source = await this.copies.sourceOf(runId);
        if (source !== null) {
          await this.placement.place(link, runId, source);
        }
      }
      await this.client.json(link, asked(request));
      if (isOver) {
        await this.placement.release(link, runId);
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
      body: { id: randomUUID(), ask: await this.travelling(link, ask) },
      guest: false,
    };
    try {
      return saidOf(await this.act(request));
    } catch (error) {
      if (!(error instanceof MachineAnswerLost)) {
        throw error;
      }
      // Under the id it went out with, the machine answers with what it already did.
      return saidOf(await this.act(request));
    }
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
    }
  }

  /** A text for an agent of `machineId`, with the files it names that only this Mac has sent along. */
  async textFor(link: OpenLink, text: string): Promise<string> {
    const root = join(environment.userDataDir, CHAT_UPLOADS_DIR_NAME) + sep;
    if (!text.includes(root)) {
      return text;
    }
    let travelled = text;
    for (const part of text.split(root).slice(1)) {
      const [id] = part.match(UPLOAD_PATH) ?? [];
      if (id === undefined || !part.startsWith(id)) {
        continue;
      }
      for (const name of await readdir(root + id).catch(() => [])) {
        const path = join(root, id, name);
        if (!travelled.includes(path)) {
          continue;
        }
        const sent = (await this.client.json(link, {
          method: 'POST',
          path: '/v1/chats/uploads',
          body: { name, data: await readFile(path, 'base64') },
          guest: false,
        })) as { path: string };
        travelled = travelled.replaceAll(path, () => sent.path);
      }
    }
    return travelled;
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
    return new ConflictException(
      'MACHINE_CHAT_GONE',
      `This chat was deleted on ${name}. What is here can only be read`,
    );
  }

  /** Every text the body gives an agent, by the names the routes use. */
  private async travelling(link: OpenLink, body: unknown): Promise<unknown> {
    if (typeof body !== 'object' || body === null) {
      return body;
    }
    const sent: Record<string, unknown> = { ...body };
    for (const field of ['text', 'answer', 'unsentAnswer']) {
      const text = sent[field];
      if (typeof text === 'string') {
        sent[field] = await this.textFor(link, text);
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

function saidOf(answer: unknown): unknown {
  return fieldOf(answer, 'said');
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
