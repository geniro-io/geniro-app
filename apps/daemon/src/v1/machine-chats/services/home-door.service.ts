import { Injectable } from '@nestjs/common';

import type { HomeReply } from '../../machines/machines.types';
import {
  type HomeAnswers,
  HomeAsks,
} from '../../machines/services/home-asks.service';
import type { OpenLink } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { TravellingFiles } from './travelling-files.service';

/** The one tool whose answer names files its caller goes on to open. */
const GET_TASK = 'get_task';
/** The card's own id stands before every other in that answer. */
const CARD_ID = /"id":\s*"([0-9a-f-]{36})"/;

/** Answers what a machine asks of this Mac for a chat it runs: for its own chats alone. */
@Injectable()
export class HomeDoor {
  constructor(
    private readonly runs: MachineRuns,
    private readonly home: HomeAsks,
    private readonly files: TravellingFiles,
  ) {}

  async answer(
    link: OpenLink,
    { runId, ask }: { runId?: unknown; ask?: unknown },
  ): Promise<HomeReply> {
    if (typeof runId !== 'string' || this.runs.machineOf(runId) !== link.id) {
      return {
        ok: false,
        code: 'RUN_NOT_FOUND',
        message: 'This Mac has no such chat on that server',
      };
    }
    const reply = await this.home.answer(runId, ask);
    return reply.ok && (ask as { name?: unknown }).name === GET_TASK
      ? {
          ok: true,
          value: await this.withFiles(link, reply.value as HomeAnswers['tool']),
        }
      : reply;
  }

  /** The agent opens a card's files by their paths, so they go to where it works. */
  private async withFiles(
    link: OpenLink,
    answer: HomeAnswers['tool'],
  ): Promise<HomeAnswers['tool']> {
    return {
      ...answer,
      content: await Promise.all(
        answer.content.map(async (part) => ({
          ...part,
          text: await this.files
            .textFor(link, part.text, CARD_ID.exec(part.text)?.[1] ?? null)
            .catch(() => part.text),
        })),
      ),
    };
  }
}
