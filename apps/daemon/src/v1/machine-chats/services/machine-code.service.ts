import { request } from 'node:http';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConflictException } from '@packages/common';
import { z } from 'zod';

import { MAIN_TOKEN_HEADER } from '../../../auth/main-only.guard';
import { MAIN_TOKEN } from '../../../auth/runtime';
import {
  type BroughtCode,
  BroughtCodeSchema,
} from '../../machines/machines.types';
import {
  asHttp,
  MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import {
  MachineLinks,
  type OpenLink,
  unreachable,
} from '../../machines/services/machine-links.service';
import type { CodeSource } from '../../machines/utils/machine-state';
import { MachineCopiesService } from './machine-copies.service';

/** A first chat may have a whole repository to clone there or to send. */
const DOOR_TIMEOUT_MS = 15 * 60_000;

/** TWIN: `SentChat` in `apps/ui/src/main/machine-code/code-send.ts`. */
const sentSchema = z.object({
  cwd: z.string().min(1),
  projectId: z.string().nullable(),
  place: z.looseObject({ head: z.string(), work: z.string().nullable() }),
  branch: z.string().nullable().default(null),
  checkout: z.string().nullable(),
  left: z.array(z.string()),
  settings: z.array(z.string()),
});
const broughtSchema = BroughtCodeSchema.omit({ undone: true, at: true });

export interface PlacedChat {
  cwd: string;
  projectId: string | null;
  startSha: string;
  startDirty: boolean;
  source: CodeSource;
  /** Files of the folder here that did not go along. */
  left: string[];
  /** Files of settings and keys that went beside its code. */
  settings: string[];
}

/**
 * A chat's code on its way to the machine it works on and back. Electron main
 * runs git on this Mac and asks the machine's own process, so this daemon only
 * says for which chat; it is asked at the port main named.
 */
@Injectable()
export class MachineCodeService {
  private readonly logger = new Logger(MachineCodeService.name);

  constructor(
    private readonly client: MachineClient,
    private readonly links: MachineLinks,
    private readonly copies: MachineCopiesService,
    @Inject(MAIN_TOKEN) private readonly mainToken: string,
  ) {}

  /** The chat's folder there, holding what `folder` holds here; the same one for the same chat. */
  async place(
    link: OpenLink,
    runId: string,
    {
      folder,
      freshCopy,
      projectId: ofProject,
    }: { folder: string; freshCopy: boolean; projectId: string | null },
  ): Promise<PlacedChat> {
    const { cwd, projectId, branch, place, checkout, left, settings } =
      sentSchema.parse(
        await this.ask(link, '/place', {
          machineId: link.id,
          runId,
          folder,
          freshCopy,
          projectId: ofProject,
          again: null,
        }),
      );
    return {
      cwd,
      projectId,
      startSha: place.head,
      startDirty: place.work !== null,
      source: { folder, checkout, place, branch },
      left,
      settings,
    };
  }

  /** A chat whose finished card was ended there works again: its folder is cut anew if it went. */
  async resume(link: OpenLink, runId: string): Promise<void> {
    const ended = (await this.copies.stateOf(runId))?.ended ?? null;
    if (ended === 'folder') {
      await this.placeAgain(link, runId);
    } else if (ended !== null) {
      await this.copies.setEnded(runId, null);
    }
  }

  /** The folder of a chat that is back from the archive, or whose finished card works again. */
  async placeAgain(link: OpenLink, runId: string): Promise<void> {
    const source = await this.copies.sourceOf(runId);
    if (source !== null) {
      await this.ask(link, '/place', {
        machineId: link.id,
        runId,
        folder: source.folder,
        freshCopy: false,
        projectId: null,
        again: source.place,
      });
    }
    await this.copies.setEnded(runId, null);
  }

  /** The chat is over there: its folder goes, unless it holds work that would be lost. That machine looks again by itself. */
  async release(link: OpenLink, runId: string): Promise<void> {
    await this.client
      .call(link, 'geniro:releaseMachineChat', [runId], { guest: false })
      .catch((error: unknown) => {
        this.logger.warn(
          `the folder of ${runId} stays on its machine: ${messageOf(error)}`,
        );
      });
  }

  /** The agent's work, onto a branch here and into the folder the chat was started in. */
  async bring(runId: string): Promise<BroughtCode> {
    const { folder, checkout, place } = await this.sourceOf(runId);
    const link = await this.copies.linkOf(runId);
    await this.resume(link, runId);
    const said = await this.ask(link, '/bring', {
      machineId: link.id,
      runId,
      folder,
      checkout,
      place,
    });
    return this.remember(runId, said, false);
  }

  /** What the last bringing put into the folder, out of it again. Nothing is asked of the machine. */
  async undo(runId: string): Promise<BroughtCode> {
    const { folder, checkout } = await this.sourceOf(runId);
    const said = await this.ask(null, '/undo', { runId, folder, checkout });
    return this.remember(runId, said, true);
  }

  /** The chat is deleted: what was kept to bring its work back goes. */
  async forget(runId: string): Promise<void> {
    await this.ask(null, '/forget', { runId }).catch((error: unknown) => {
      this.logger.warn(`the code kept for ${runId} stays: ${messageOf(error)}`);
    });
  }

  private async sourceOf(runId: string): Promise<CodeSource> {
    const source = await this.copies.sourceOf(runId);
    if (source === null) {
      throw new ConflictException(
        'MACHINE_CODE_UNKNOWN',
        'Geniro does not know which folder of this Mac this chat was started in',
      );
    }
    return source;
  }

  private async remember(
    runId: string,
    said: unknown,
    undone: boolean,
  ): Promise<BroughtCode> {
    const brought: BroughtCode = {
      ...broughtSchema.parse(said),
      undone,
      at: new Date().toISOString(),
    };
    await this.copies.setBrought(runId, brought);
    return brought;
  }

  /** Asked through `node:http`: `fetch` waits five minutes for an answer at most. */
  private async ask(
    link: OpenLink | null,
    path: string,
    body: unknown,
  ): Promise<unknown> {
    const port = this.links.codeDoor();
    if (port === null) {
      throw new ConflictException(
        'MACHINE_CODE_NOT_READY',
        'Geniro is still starting. Try again in a moment',
      );
    }
    const { status, text } = await post(port, path, this.mainToken, body).catch(
      (error: unknown) => {
        throw new ConflictException(
          'MACHINE_CODE_NOT_READY',
          `Geniro on this Mac did not answer: ${messageOf(error)}`,
        );
      },
    );
    if (status === 200) {
      return JSON.parse(text);
    }
    if (status === 503 && link !== null) {
      throw unreachable(link.name);
    }
    const { message } = JSON.parse(text) as { message?: string };
    throw new MachineRefusal(
      409,
      'MACHINE_REFUSED',
      message ?? `it answered with ${status}`,
    );
  }
}

/** A refusal of main's or the machine's, as this daemon answers it. */
export async function refusalAsHttp<T>(asked: Promise<T>): Promise<T> {
  try {
    return await asked;
  } catch (error) {
    throw error instanceof MachineRefusal ? asHttp(error) : error;
  }
}

function post(
  port: number,
  path: string,
  token: string,
  body: unknown,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const sent = JSON.stringify(body);
    const asked = request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'POST',
        agent: false,
        timeout: DOOR_TIMEOUT_MS,
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(sent),
          [MAIN_TOKEN_HEADER]: token,
        },
      },
      (answer) => {
        const chunks: Buffer[] = [];
        answer.on('data', (chunk: Buffer) => chunks.push(chunk));
        answer.on('error', reject);
        answer.on('end', () =>
          resolve({
            status: answer.statusCode ?? 0,
            text: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    asked.on('timeout', () => asked.destroy(new Error('no answer in time')));
    asked.on('error', reject);
    asked.end(sent);
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
