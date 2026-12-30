import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CARD_REPORT_WAIT_MS,
  CardReportsService,
} from '../../agents/services/card-reports.service';
import { ResourceCardService } from '../../agents/services/resource-card.service';
import type { ProjectsService } from '../../projects/services/projects.service';
import type { AppSettingsValues } from '../app-settings.types';
import { AppSettingsChangeService } from './app-settings-change.service';
import { AppSettingsSnapshotService } from './app-settings-snapshot.service';

const settings: AppSettingsValues = {
  runConfigs: [],
  fastActions: [],
  configProfiles: [],
  customInstructions: '',
  replyLanguage: '',
  theme: 'system',
  commandCenterInstructions: '',
  memory: { enabled: true, agentWrites: 'active', nativeMemoryOff: false },
  knowledge: { enabled: true, agentWrites: 'direct' },
  lessons: { mode: 'off', reflector: null, checker: null },
  keptSessionIdleMinutes: 60,
  semanticSearch: {
    enabled: false,
    sources: { memory: true, knowledge: true, chats: true },
    chatWindowDays: null,
  },
  commitAttribution: {
    mode: 'coauthor',
    nameTemplate: '{name} ({team})',
    addressTemplate: '{member}.{team}@agents.geniro.invalid',
    agentTrailer: false,
  },
  keptSessionLimit: null,
  agentsAtOnce: null,
};

function setUp(): {
  snapshots: AppSettingsSnapshotService;
  reports: CardReportsService;
  service: AppSettingsChangeService;
} {
  const snapshots = new AppSettingsSnapshotService();
  const reports = new CardReportsService();
  const resources = new ResourceCardService();
  const service = new AppSettingsChangeService(resources, snapshots, reports, {
    list: async () => [],
  } as unknown as ProjectsService);
  service.onModuleInit();
  return { snapshots, reports, service };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('AppSettingsChangeService', () => {
  it('refuses a card while the app has sent no settings', async () => {
    const { service } = setUp();

    expect(await service.prepare({ theme: 'dark' })).toMatchObject({
      ok: false,
      code: 'UNAVAILABLE',
    });
  });

  it('raises the card the registry offers for save_settings, carrying the value it showed', async () => {
    const { snapshots, service } = setUp();
    snapshots.replace({ revision: 'rev-1', settings });

    const prepared = await service.prepare({ theme: 'dark' });

    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    expect(prepared.card.toolName).toBe('save_settings');
    expect(prepared.card.input.settings).toEqual({
      patch: { theme: 'dark' },
      expected: { theme: 'system' },
      macOnly: [],
    });
  });

  it('writes saved once the window reports it, and adopts the revision it reported', async () => {
    const { snapshots, reports, service } = setUp();
    snapshots.replace({ revision: 'rev-1', settings });
    const prepared = await service.prepare({ theme: 'dark' });
    if (!prepared.ok) {
      throw new Error('the card should be prepared');
    }

    const written = service.write(prepared.card.plan, {
      runId: 'run-1',
      requestId: 'req-1',
    });
    reports.report({
      runId: 'run-1',
      requestId: 'req-1',
      outcome: 'saved',
      revision: 'rev-2',
    });

    expect(await written).toEqual({ status: 'saved' });
    expect(snapshots.read()).toEqual({
      revision: 'rev-2',
      settings: { ...settings, theme: 'dark' },
    });
  });

  it('keeps a report that lands before the write waits for it', async () => {
    const { snapshots, reports, service } = setUp();
    snapshots.replace({ revision: 'rev-1', settings });
    const prepared = await service.prepare({ theme: 'dark' });
    if (!prepared.ok) {
      throw new Error('the card should be prepared');
    }

    reports.report({
      runId: 'run-1',
      requestId: 'req-2',
      outcome: 'saved',
      revision: 'rev-2',
    });

    expect(
      await service.write(prepared.card.plan, {
        runId: 'run-1',
        requestId: 'req-2',
      }),
    ).toEqual({ status: 'saved' });
  });

  it('answers the reason the window gave when it did not save', async () => {
    const { snapshots, reports, service } = setUp();
    snapshots.replace({ revision: 'rev-1', settings });
    const prepared = await service.prepare({ theme: 'dark' });
    if (!prepared.ok) {
      throw new Error('the card should be prepared');
    }

    const written = service.write(prepared.card.plan, {
      runId: 'run-1',
      requestId: 'req-3',
    });
    reports.report({
      runId: 'run-1',
      requestId: 'req-3',
      outcome: 'not-saved',
      reason: 'a setting moved since the card was shown',
    });

    expect(await written).toEqual({
      status: 'not-saved',
      reason: 'a setting moved since the card was shown',
    });
    expect(snapshots.read()?.revision).toBe('rev-1');
  });

  it('settles not saved when no window reports within the wait', async () => {
    vi.useFakeTimers();
    const { snapshots, service } = setUp();
    snapshots.replace({ revision: 'rev-1', settings });
    const prepared = await service.prepare({ theme: 'dark' });
    if (!prepared.ok) {
      throw new Error('the card should be prepared');
    }

    const written = service.write(prepared.card.plan, {
      runId: 'run-1',
      requestId: 'req-4',
    });
    await vi.advanceTimersByTimeAsync(CARD_REPORT_WAIT_MS);

    expect(await written).toEqual({
      status: 'unavailable',
      reason:
        'the app did not confirm the change, so it may have been applied — read the settings before proposing it again',
      unconfirmed: true,
    });
    expect(snapshots.read()?.revision).toBe('rev-1');
  });
});
