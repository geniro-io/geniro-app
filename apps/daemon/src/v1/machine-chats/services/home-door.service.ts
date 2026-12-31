import { Injectable } from '@nestjs/common';
import { BaseException } from '@packages/common';

import type { BrowserOp } from '../../browser/browser.types';
import {
  BROWSER_HOST_UNAPPROVED,
  BrowserBridgeService,
} from '../../browser/services/browser-bridge.service';
import { BrowserHostApprovals } from '../../browser/services/browser-host-approvals.service';
import {
  type HomeAsk,
  type HomeAskOf,
  HomeAskSchema,
  type HomeReply,
} from '../../machines/machines.types';
import {
  CHAT_UNKNOWN,
  type HomeAnswers,
  HomeAsks,
} from '../../machines/services/home-asks.service';
import type { OpenLink } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { ThreadDeliveryService } from '../../teams/services/thread-delivery.service';
import { ChatPermits } from './chat-permits.service';
import { TravellingFiles } from './travelling-files.service';

/** The one tool whose answer names files its caller goes on to open. */
const GET_TASK = 'get_task';
/** The card's own id stands before every other in that answer. */
const CARD_ID = /"id":\s*"([0-9a-f-]{36})"/;

/**
 * Answers what a machine asks of this Mac for a chat it runs: for its own chats
 * alone, for an agent this Mac knows in them, and in the browser within what
 * the user allowed here. The machine says who asks and what, never what they may.
 */
@Injectable()
export class HomeDoor {
  constructor(
    private readonly runs: MachineRuns,
    private readonly home: HomeAsks,
    private readonly files: TravellingFiles,
    private readonly permits: ChatPermits,
    private readonly hosts: BrowserHostApprovals,
    private readonly browser: BrowserBridgeService,
    private readonly threads: ThreadDeliveryService,
  ) {}

  async answer(
    link: OpenLink,
    { runId, ask }: { runId?: unknown; ask?: unknown },
  ): Promise<HomeReply> {
    if (typeof runId !== 'string' || this.runs.machineOf(runId) !== link.id) {
      return {
        ok: false,
        code: CHAT_UNKNOWN,
        message: 'This Mac has no such chat on that server',
      };
    }
    const read = HomeAskSchema.safeParse(ask);
    const refusal = read.success ? await this.refusal(runId, read.data) : null;
    if (refusal !== null) {
      return refusal;
    }
    if (read.data?.kind === 'browser') {
      return this.browse(runId, read.data);
    }
    const reply = await this.home.answer(runId, ask);
    return reply.ok && (ask as { name?: unknown }).name === GET_TASK
      ? {
          ok: true,
          value: await this.withFiles(
            link,
            runId,
            reply.value as HomeAnswers['tool'],
          ),
        }
      : reply;
  }

  private async refusal(
    runId: string,
    ask: HomeAsk,
  ): Promise<HomeReply | null> {
    try {
      await this.permits.admit(
        runId,
        'memberId' in ask
          ? {
              memberId: ask.memberId,
              conversationId:
                'conversationId' in ask ? ask.conversationId : null,
            }
          : undefined,
      );
    } catch (error) {
      if (!(error instanceof BaseException)) {
        throw error;
      }
      return { ok: false, code: error.errorCode, message: error.message };
    }
    return ask.kind === 'threadMessage' &&
      (await this.threads.senderTarget(runId)) === null
      ? {
          ok: false,
          code: 'NOT_A_THREAD',
          message: 'This chat does not reach other threads',
        }
      : null;
  }

  private async browse(
    runId: string,
    { memberId, op }: HomeAskOf<'browser'>,
  ): Promise<HomeReply> {
    const run = await this.permits.admit(runId);
    const every = await this.permits.isUnattended(runId, memberId);
    const host = this.hosts.unasked(runId, op as BrowserOp, every);
    if (host !== null) {
      return {
        ok: false,
        code: BROWSER_HOST_UNAPPROVED,
        message: `The user has not allowed ${host} on the Mac this chat was started from`,
      };
    }
    return {
      ok: true,
      value: await this.browser.requestFrom({
        runId,
        memberName: this.permits.nameOf(run, memberId),
        op,
        allowedHosts: this.hosts.allowed(runId, every),
      }),
    };
  }

  /** The agent opens a card's files by their paths, so they go to where it works. */
  private async withFiles(
    link: OpenLink,
    runId: string,
    answer: HomeAnswers['tool'],
  ): Promise<HomeAnswers['tool']> {
    return {
      ...answer,
      content: await Promise.all(
        answer.content.map(async (part) => ({
          ...part,
          text: await this.files
            .textFor(
              link,
              runId,
              part.text,
              CARD_ID.exec(part.text)?.[1] ?? null,
            )
            .catch(() => part.text),
        })),
      ),
    };
  }
}
