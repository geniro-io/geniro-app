import { Injectable, type OnModuleInit } from '@nestjs/common';

import {
  HOST_SAVE_SETTINGS_TOOL,
  type HostResourceCard,
  type HostResourceOutcome,
} from '../../agents/chat.types';
import { CardReportsService } from '../../agents/services/card-reports.service';
import {
  type ResourceCardPrepared,
  type ResourceCardPress,
  ResourceCardService,
} from '../../agents/services/resource-card.service';
import { ProjectsService } from '../../projects/services/projects.service';
import {
  AppSettingsValuesSchema,
  type SettingsPatchInput,
} from '../app-settings.types';
import {
  planSettingsChange,
  settingsCardOf,
} from '../utils/app-settings-change.utils';
import { configDirsOf } from '../utils/app-settings-tokens';
import { AppSettingsSnapshotService } from './app-settings-snapshot.service';

/** Answered when no window reports the change: the write may still have landed. */
const UNCONFIRMED_REASON =
  'the app did not confirm the change, so it may have been applied — read the settings before proposing it again';

/**
 * `save_settings`'s card and write. The card is the whole check: its Apply is
 * the window that holds the settings, which writes them only where every field
 * still holds what the card showed, then reports back over the socket
 * (`card_report`). The write waits for that report.
 */
@Injectable()
export class AppSettingsChangeService implements OnModuleInit {
  readonly toolName = HOST_SAVE_SETTINGS_TOOL;

  constructor(
    private readonly resources: ResourceCardService,
    private readonly snapshots: AppSettingsSnapshotService,
    private readonly reports: CardReportsService,
    private readonly projects: ProjectsService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(args: SettingsPatchInput): Promise<ResourceCardPrepared> {
    const snapshot = this.snapshots.read();
    if (snapshot === null) {
      return {
        ok: false,
        code: 'UNAVAILABLE',
        message:
          'the app has not sent its settings to the daemon yet; the user changes them in Settings',
      };
    }
    const projects = new Map(
      (await this.projects.list()).map((project) => [project.id, project.name]),
    );
    const planned = planSettingsChange(
      snapshot.settings,
      args,
      configDirsOf(snapshot.settings),
      projects,
    );
    if (!planned.ok) {
      return { ok: false, code: planned.code, message: planned.message };
    }
    const { input, plan } = settingsCardOf(
      snapshot.revision,
      snapshot.settings,
      planned,
    );
    const card: HostResourceCard = {
      toolName: this.toolName,
      plan,
      input,
    };
    return { ok: true, card };
  }

  async write(
    plan: Record<string, unknown>,
    press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const report = await this.reports.waitFor(press.requestId);
    if (report === null) {
      return {
        status: 'unavailable',
        reason: UNCONFIRMED_REASON,
        unconfirmed: true,
      };
    }
    if (report.outcome === 'not-saved') {
      return {
        status: 'not-saved',
        reason: report.reason ?? 'the app did not save the change',
      };
    }
    const written = AppSettingsValuesSchema.partial().safeParse(plan.patch);
    if (written.success && report.revision !== undefined) {
      this.snapshots.adopt(report.revision, written.data);
    }
    return { status: 'saved' };
  }
}
