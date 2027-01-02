import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import {
  type ResourceAlert,
  ResourceAlertsWireSchema,
  type StoppedResourceAlertCommand,
  StoppedResourceAlertCommandSchema,
} from '../../agents/chat.types';
import { ResourceAlertEventBus } from '../../agents/services/resource-alert-events.bus';
import { ResourceWatchService } from '../../agents/services/resource-watch.service';
import { MachineClient } from '../../machines/services/machine-client.service';
import {
  MachineLinks,
  type OpenLink,
} from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { refusalAsHttp } from './machine-code.service';

/**
 * What the user's servers say they are short of, shown beside this Mac's own
 * alerts: each machine watches itself, and this one only reads and presses.
 */
@Injectable()
export class MachineAlertsService implements OnModuleInit {
  private readonly logger = new Logger(MachineAlertsService.name);
  private readonly heard = new Map<string, ResourceAlert[]>();

  constructor(
    private readonly links: MachineLinks,
    private readonly client: MachineClient,
    private readonly runs: MachineRuns,
    private readonly watch: ResourceWatchService,
    private readonly bus: ResourceAlertEventBus,
  ) {}

  onModuleInit(): void {
    this.watch.useElsewhere({
      list: () => [...this.heard.values()].flat(),
      stop: (alertId, guest) => this.stop(alertId, guest),
      dismiss: (alertId, guest) => this.dismiss(alertId, guest),
    });
  }

  /** Reads them anew. Never throws: the next change says it again. */
  async look(link: OpenLink): Promise<void> {
    try {
      const { alerts } = ResourceAlertsWireSchema.parse(
        await this.client.json(link, {
          method: 'GET',
          path: '/v1/resource-alerts',
          guest: false,
        }),
      );
      this.keep(
        link.id,
        alerts.flatMap((alert) => this.asShown(link, alert)),
      );
    } catch (error) {
      this.logger.warn(
        `the alerts of ${link.name} were not read: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  drop(machineId: string): void {
    this.keep(machineId, []);
  }

  private keep(machineId: string, alerts: ResourceAlert[]): void {
    if (
      JSON.stringify(this.heard.get(machineId) ?? []) === JSON.stringify(alerts)
    ) {
      return;
    }
    if (alerts.length === 0) {
      this.heard.delete(machineId);
    } else {
      this.heard.set(machineId, alerts);
    }
    this.bus.publish();
  }

  /** A thread's alert only for a chat this Mac has; a machine's own, whoever it blames. */
  private asShown(link: OpenLink, alert: ResourceAlert): ResourceAlert[] {
    const isOurs =
      alert.runId !== null && this.runs.machineOf(alert.runId) === link.id;
    const isOfThread =
      alert.kind === 'thread-memory' || alert.kind === 'thread-growth';
    if (isOfThread && !isOurs) {
      return [];
    }
    return [
      {
        ...alert,
        machine: link.name,
        ...(isOurs || alert.runId === null
          ? {}
          : {
              runId: null,
              title: null,
              memberId: null,
              command: null,
              stoppable: false,
            }),
      },
    ];
  }

  private holderOf(alertId: string): string | null {
    for (const [machineId, alerts] of this.heard) {
      if (alerts.some(({ id }) => id === alertId)) {
        return machineId;
      }
    }
    return null;
  }

  private stop(
    alertId: string,
    guest: boolean,
  ): Promise<StoppedResourceAlertCommand> | null {
    const machineId = this.holderOf(alertId);
    if (machineId === null) {
      return null;
    }
    return refusalAsHttp(
      (async () => {
        const link = this.links.require(machineId);
        const stopped = StoppedResourceAlertCommandSchema.parse(
          await this.client.json(link, {
            method: 'POST',
            path: `/v1/resource-alerts/${encodeURIComponent(alertId)}/stop`,
            guest,
          }),
        );
        await this.look(link);
        return stopped;
      })(),
    );
  }

  private dismiss(alertId: string, guest: boolean): boolean {
    const machineId = this.holderOf(alertId);
    if (machineId === null) {
      return false;
    }
    this.keep(
      machineId,
      (this.heard.get(machineId) ?? []).filter(({ id }) => id !== alertId),
    );
    const link = this.links.open(machineId);
    if (link !== null) {
      void this.client
        .json(link, {
          method: 'POST',
          path: `/v1/resource-alerts/${encodeURIComponent(alertId)}/dismiss`,
          guest,
        })
        .catch((error: unknown) => {
          this.logger.warn(
            `${link.name} still holds a hidden alert: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
    }
    return true;
  }
}
