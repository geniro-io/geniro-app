import { Injectable } from '@nestjs/common';

import type {
  HostResourceCard,
  HostResourceOutcome,
  RowOrigin,
} from '../chat.types';
import { HostSinkBroker } from './host-sink.broker';

/** Puts a prepared resource card on screen and resolves with what became of it. */
export type ResourceCardProposer = (
  card: HostResourceCard,
  signal?: AbortSignal,
  origin?: RowOrigin,
) => Promise<HostResourceOutcome>;

/** The rendezvous behind every resource tool's card; it parks like `PluginProposalBroker`. */
@Injectable()
export class ResourceCardBroker extends HostSinkBroker<ResourceCardProposer> {
  canPropose(
    runId: string,
    memberId: string,
    conversationId: string | null = null,
  ): boolean {
    return this.offers(runId, memberId, conversationId);
  }

  answersAtOnce(runId: string, memberId: string): boolean {
    return this.sinkAnswersAtOnce(runId, memberId);
  }

  propose(
    runId: string,
    memberId: string,
    card: HostResourceCard,
    signal?: AbortSignal,
    origin?: RowOrigin,
  ): Promise<HostResourceOutcome> {
    return this.deliver(
      runId,
      memberId,
      'no turn is running that could put it on screen',
      'put a resource card on screen',
      (proposer) => proposer(card, signal, origin),
    );
  }
}
