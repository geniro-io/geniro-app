import { describe, expect, it } from 'vitest';

import { LibraryPlacesService } from '../agent-library/services/library-places.service';
import { CommitAttributionService } from '../agents/services/commit-attribution.service';
import { ResourceCardService } from '../agents/services/resource-card.service';
import type { KnowledgeService } from '../knowledge/services/knowledge.service';
import { AppSettingsModule } from './app-settings.module';
import type { AppSettingsValues } from './app-settings.types';
import { AppSettingsSnapshotService } from './services/app-settings-snapshot.service';

const settings: AppSettingsValues = {
  runConfigs: [],
  fastActions: [],
  configProfiles: [
    {
      id: 'cp-1',
      name: 'Home',
      agent: 'claude',
      dir: '/profiles/home',
      color: 'teal',
    },
  ],
  customInstructions: '',
  replyLanguage: '',
  theme: 'system',
  commandCenterInstructions: '',
  memory: { enabled: true, agentWrites: 'active', nativeMemoryOff: false },
  knowledge: { enabled: true, agentWrites: 'direct' },
  lessons: { mode: 'off', reflector: null, checker: null },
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
  keptSessionIdleMinutes: 60,
  keptSessionLimit: null,
  agentsAtOnce: null,
};

function knowledgeHolder(): {
  read: () => string | null;
  service: KnowledgeService;
} {
  const holder = {
    read: (): string | null => null,
    service: {
      useInstructionTexts: (source: () => string | null) => {
        holder.read = source;
      },
    } as unknown as KnowledgeService,
  };
  return holder;
}

function commitAttribution(): CommitAttributionService {
  return new CommitAttributionService(
    { fork: () => ({}) } as never,
    { getById: () => Promise.resolve(null) } as never,
    {} as never,
  );
}

describe('AppSettingsModule', () => {
  it('hands new team runs the commit marking the app pushed, marking nothing before any push', async () => {
    const commits = commitAttribution();
    const snapshots = new AppSettingsSnapshotService();
    new AppSettingsModule(
      new ResourceCardService(),
      snapshots,
      commits,
      knowledgeHolder().service,
      new LibraryPlacesService(),
    ).onModuleInit();

    expect(JSON.parse(await commits.snapshot(null, undefined))).toMatchObject({
      mode: 'off',
    });
    snapshots.replace({
      revision: 'rev-1',
      settings: {
        ...settings,
        commitAttribution: { ...settings.commitAttribution, mode: 'author' },
      },
    });
    expect(JSON.parse(await commits.snapshot(null, undefined))).toMatchObject({
      mode: 'author',
    });
    expect(JSON.parse(await commits.snapshot(null, 'off'))).toMatchObject({
      mode: 'off',
    });
  });

  it("names a CLI profile the user's way once the app has pushed its settings", () => {
    const resources = new ResourceCardService();
    const snapshots = new AppSettingsSnapshotService();
    new AppSettingsModule(
      resources,
      snapshots,
      commitAttribution(),
      knowledgeHolder().service,
      new LibraryPlacesService(),
    ).onModuleInit();

    expect(resources.profileName('/profiles/home')).toBe('home');
    snapshots.replace({ revision: 'rev-1', settings });

    expect(resources.configProfiles()).toEqual([
      { name: 'Home', configDir: '/profiles/home', agentKind: 'claude' },
    ]);
    expect(resources.profileName('/profiles/home')).toBe('Home');
  });

  it("hands a knowledge move's preview the user's custom instructions from the pushed copy, and none before it", () => {
    const knowledge = knowledgeHolder();
    const snapshots = new AppSettingsSnapshotService();
    new AppSettingsModule(
      new ResourceCardService(),
      snapshots,
      commitAttribution(),
      knowledge.service,
      new LibraryPlacesService(),
    ).onModuleInit();

    expect(knowledge.read()).toBeNull();
    snapshots.replace({
      revision: 'rev-1',
      settings: { ...settings, customInstructions: 'Follow release-guide.' },
    });
    expect(knowledge.read()).toBe('Follow release-guide.');
  });
});
