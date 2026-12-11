import { Injectable } from '@nestjs/common';

import type { HostNotifyOutcome } from '../chat.types';
import type { AgentEventBus } from './agent-events.bus';
import { HostSinkBroker } from './host-sink.broker';

/**
 * Sends the agent's own notification (`HOST_NOTIFY_TOOL`) to the user.
 *
 * A rendezvous and nothing more — the mechanics live in {@link HostSinkBroker}.
 * Fire-and-forget: the agent is not waiting on a person, and nothing is
 * written, so the only way a send can fail is that no turn is running.
 */
export type Notifier = (message: string) => Promise<HostNotifyOutcome>;

/**
 * The notifier a run's sink is, for a chat and for a team's lead alike. The
 * message rides the client-wide `run_status` broadcast, which is what reaches a
 * window not looking at this run, and writes no row.
 */
export function notifierOf(
  bus: Pick<AgentEventBus, 'publishRunStatus'>,
  runId: string,
): Notifier {
  return (message: string): Promise<HostNotifyOutcome> => {
    bus.publishRunStatus({ runId, status: null, notify: message });
    return Promise.resolve({ status: 'sent' });
  };
}

@Injectable()
export class NotifyBroker extends HostSinkBroker<Notifier> {
  /** Whether this member, speaking in this conversation (null for its own), can notify now — gates the tool listing and every call. */
  canNotify(
    runId: string,
    memberId: string,
    conversationId: string | null,
  ): boolean {
    return this.offers(runId, memberId, conversationId);
  }

  /** Send the notification and resolve with what happened. Never throws. */
  async notify(
    runId: string,
    memberId: string,
    message: string,
  ): Promise<HostNotifyOutcome> {
    return this.deliver(
      runId,
      memberId,
      'no turn is running that could send it',
      'send a notification',
      (notifier) => notifier(message),
    );
  }
}
