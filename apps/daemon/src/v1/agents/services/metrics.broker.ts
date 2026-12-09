import { Injectable } from '@nestjs/common';

import type { HostMetrics, HostMetricsOutcome, RowOrigin } from '../chat.types';
import { HostSinkBroker } from './host-sink.broker';

/**
 * Draws a host-rendered scorecard (`HOST_METRICS_TOOL`) into the run's own
 * transcript.
 *
 * A rendezvous and nothing more — the mechanics live in {@link HostSinkBroker}.
 * Fire-and-forget like the chart and the findings report: the agent is not
 * waiting on a person, only on the row being durable.
 */
export type MetricsDrawer = (
  metrics: HostMetrics,
  origin?: RowOrigin,
) => Promise<HostMetricsOutcome>;

@Injectable()
export class MetricsBroker extends HostSinkBroker<MetricsDrawer> {
  /** Whether this member can currently draw — gates the tool listing. */
  canDraw(runId: string, memberId: string): boolean {
    return this.has(runId, memberId);
  }

  /** Draw the scorecard and resolve with what happened. Never throws. */
  async draw(
    runId: string,
    memberId: string,
    metrics: HostMetrics,
    origin?: RowOrigin,
  ): Promise<HostMetricsOutcome> {
    return this.deliver(
      runId,
      memberId,
      'no turn is running that could draw it',
      'draw a scorecard',
      (drawer) => drawer(metrics, origin),
    );
  }
}
