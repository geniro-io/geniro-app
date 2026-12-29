import type { DaemonHandle, Settings } from '../shared/contracts';
import { AgentOptionsPush } from './agent-options-push';
import { appSettingsSnapshotOf } from './app-settings';
import { AppSettingsSnapshotPush } from './app-settings-push';
import { CommandCenterInstructionsPush } from './command-center-instructions-push';
import { geniroToolsConfigOf, GeniroToolsPush } from './geniro-tools-push';
import { KeptSessionConfigPush } from './kept-session-config-push';
import { KnowledgeConfigPush } from './knowledge-config-push';
import { LessonsConfigPush } from './lessons-config-push';
import { memoryConfigOf, MemoryConfigPush } from './memory-config-push';
import {
  pullRequestFixConfigOf,
  PullRequestFixConfigPush,
} from './pull-request-fix-config-push';
import { RemoteWorkPush } from './remote-work-push';
import { ResourceAlertsConfigPush } from './resource-alerts-config-push';
import { type SearchConfig, SearchConfigPush } from './search-config-push';
import type { SettingsWrittenEffect } from './settings-written';
import { ShareConfigPush } from './share-config-push';
import { type SpeechConfig, SpeechConfigPush } from './speech-config-push';
import {
  suggestedRepliesConfigOf,
  SuggestedRepliesConfigPush,
} from './suggested-replies-config-push';
import { ToolUsageConfigPush } from './tool-usage-config-push';

export interface SettingsPushesDeps {
  /** A push that failed, under the log source its setting has. */
  report: (source: string, message: string) => void;
  /** What the daemon searches with right now. */
  searchConfig: () => SearchConfig;
  /** What the daemon hears speech with right now. */
  speechConfig: () => SpeechConfig;
}

/**
 * The settings the daemon holds in memory only. Every daemon is told all of
 * them when it comes up ({@link pushAll}) and each one after a write that
 * changed it ({@link effects}), by the app and by a server alike.
 */
export class SettingsPushes {
  readonly search: SearchConfigPush;
  readonly speech: SpeechConfigPush;
  private readonly share: ShareConfigPush;
  private readonly keptSessions: KeptSessionConfigPush;
  private readonly toolUsage: ToolUsageConfigPush;
  private readonly agentOptions: AgentOptionsPush;
  private readonly geniroTools: GeniroToolsPush;
  private readonly commandCenter: CommandCenterInstructionsPush;
  private readonly memory: MemoryConfigPush;
  private readonly lessons: LessonsConfigPush;
  private readonly suggestedReplies: SuggestedRepliesConfigPush;
  private readonly knowledge: KnowledgeConfigPush;
  private readonly resourceAlerts: ResourceAlertsConfigPush;
  private readonly pullRequestFixes: PullRequestFixConfigPush;
  private readonly remoteWork: RemoteWorkPush;
  private readonly snapshot: AppSettingsSnapshotPush;

  constructor(private readonly deps: SettingsPushesDeps) {
    const under =
      (source: string) =>
      (message: string): void =>
        deps.report(source, message);
    this.share = new ShareConfigPush(under('share-config'));
    this.keptSessions = new KeptSessionConfigPush(under('kept-session-config'));
    this.toolUsage = new ToolUsageConfigPush(under('tool-usage-config'));
    this.agentOptions = new AgentOptionsPush(under('agent-options'));
    this.geniroTools = new GeniroToolsPush(under('geniro-tools'));
    this.commandCenter = new CommandCenterInstructionsPush(
      under('command-center-instructions'),
    );
    this.memory = new MemoryConfigPush(under('memory-config'));
    this.search = new SearchConfigPush(under('search-config'));
    this.speech = new SpeechConfigPush(under('speech-config'));
    this.lessons = new LessonsConfigPush(under('lessons-config'));
    this.suggestedReplies = new SuggestedRepliesConfigPush(
      under('suggested-replies-config'),
    );
    this.knowledge = new KnowledgeConfigPush(under('knowledge-config'));
    this.resourceAlerts = new ResourceAlertsConfigPush(
      under('resource-alerts-config'),
    );
    this.pullRequestFixes = new PullRequestFixConfigPush(
      under('pull-request-follow'),
    );
    this.remoteWork = new RemoteWorkPush(under('remote-work'));
    this.snapshot = new AppSettingsSnapshotPush(under('app-settings-snapshot'));
  }

  /** Hand a daemon that just came up every setting it holds in memory only. */
  pushAll(handle: DaemonHandle, settings: Settings): void {
    void this.share.push(handle, settings.sharing);
    void this.keptSessions.push(handle, {
      idleMinutes: settings.keptSessionIdleMinutes,
      limit: settings.keptSessionLimit,
    });
    void this.toolUsage.push(handle, {
      toolCallLogRetentionDays: settings.toolCallLogRetentionDays,
    });
    void this.agentOptions.push(handle, { options: settings.agentOptions });
    void this.geniroTools.push(handle, geniroToolsConfigOf(settings));
    void this.commandCenter.push(handle, {
      instructions: settings.commandCenterInstructions,
    });
    void this.memory.push(handle, memoryConfigOf(settings));
    void this.search.push(handle, this.deps.searchConfig());
    void this.speech.push(handle, this.deps.speechConfig());
    void this.lessons.push(handle, settings.lessons);
    void this.suggestedReplies.push(
      handle,
      suggestedRepliesConfigOf(settings.suggestedReplies),
    );
    void this.knowledge.push(handle, settings.knowledge);
    void this.resourceAlerts.push(handle, settings.resourceAlerts);
    const pullRequestFixes = pullRequestFixConfigOf(settings);
    if (pullRequestFixes !== null) {
      void this.pullRequestFixes.push(handle, pullRequestFixes);
    }
    void this.remoteWork.push(handle, { enabled: settings.remoteWorkEnabled });
    void this.snapshot.push(handle, appSettingsSnapshotOf(settings));
  }

  /** What a settings write tells the daemon, each only when its part changed. */
  effects(): readonly SettingsWrittenEffect[] {
    return [
      (settings, handle) =>
        this.snapshot.pushIfChanged(handle, appSettingsSnapshotOf(settings)),
      (settings, handle) => this.share.pushIfChanged(handle, settings.sharing),
      (settings, handle) =>
        this.keptSessions.pushIfChanged(handle, {
          idleMinutes: settings.keptSessionIdleMinutes,
          limit: settings.keptSessionLimit,
        }),
      (settings, handle) =>
        this.toolUsage.pushIfChanged(handle, {
          toolCallLogRetentionDays: settings.toolCallLogRetentionDays,
        }),
      (settings, handle) =>
        this.agentOptions.pushIfChanged(handle, {
          options: settings.agentOptions,
        }),
      (settings, handle) =>
        this.geniroTools.pushIfChanged(handle, geniroToolsConfigOf(settings)),
      (settings, handle) =>
        this.commandCenter.pushIfChanged(handle, {
          instructions: settings.commandCenterInstructions,
        }),
      (settings, handle) =>
        this.memory.pushIfChanged(handle, memoryConfigOf(settings)),
      (settings, handle) =>
        this.lessons.pushIfChanged(handle, settings.lessons),
      (settings, handle) =>
        this.suggestedReplies.pushIfChanged(
          handle,
          suggestedRepliesConfigOf(settings.suggestedReplies),
        ),
      (settings, handle) =>
        this.knowledge.pushIfChanged(handle, settings.knowledge),
      (settings, handle) =>
        this.resourceAlerts.pushIfChanged(handle, settings.resourceAlerts),
      (settings, handle) => {
        const config = pullRequestFixConfigOf(settings);
        return config === null
          ? undefined
          : this.pullRequestFixes.pushIfChanged(handle, config);
      },
      (settings, handle) =>
        this.remoteWork.pushIfChanged(handle, {
          enabled: settings.remoteWorkEnabled,
        }),
      (_settings, handle) =>
        this.search.pushIfChanged(handle, this.deps.searchConfig()),
    ];
  }
}
