import { homedir } from 'node:os';

import { AgentKind } from '../../../runs/runs.types';
import type { ModelVocabularyStore } from '../../services/model-vocabulary.store';
import { ModelVocabularyCache } from '../../utils/model-vocabulary-cache';
import type { AcpTurnOptions } from '../acp/acp-driver';
import {
  acpModelProbeFrames,
  acpModelProbeSettled,
  acpProbeEnumeratedConfigOptions,
  readAcpModelProbe,
} from '../acp/acp-models';
import {
  acpSessionListFrames,
  acpSessionListSettled,
  acpSessionLoadFrames,
  acpSessionLoadSettled,
  readAcpSessionList,
  readAcpSessionPrompts,
  readAcpSessionReplay,
} from '../acp/acp-sessions';
import type { ACCOUNT_SIGNED_OUT } from '../adapter.types';
import {
  type AccountSpendEvent,
  type AccountSpendQuery,
  type AccountSpendReply,
  type AdapterConfig,
  type AdapterDaemonDeps,
  type AgentCommandOptions,
  type AgentErrorRecovery,
  type AgentModel,
  type AgentModelsInput,
  type AgentPlanLimits,
  type AgentSessionHistory,
  type AgentSessionImportInput,
  type AgentSessionListing,
  type AgentSessionReadInput,
  type AgentSessionsInput,
  type AgentTurnInput,
  type NO_PLAN_LIMITS,
  type ScriptPermissionRulesReading,
  type ScriptPolicyPlace,
  type SessionResumability,
  type SessionResumableInput,
  type TurnDriver,
} from '../adapter.types';
import { AgentAdapter, type AgentAdapterOptions } from '../agent-adapter';
import { sessionResumabilityOf } from '../utils/session-prompt.utils';
import { matchSessions } from '../utils/session-search.utils';
import {
  GROK_ACP_ARGS,
  GROK_ACP_CLIENT_NAME,
  GROK_ALWAYS_APPROVE_COMMAND,
  GROK_ALWAYS_APPROVE_REASON,
  GROK_ASK_USER_QUESTION_ENV,
  GROK_AUTO_COMPACT_REASON,
  GROK_AUTOUPDATER_ENV,
  GROK_BREAKDOWN_REASON,
  GROK_COMPACT_PROMPT,
  GROK_CONFIG_DIR_ENV,
  GROK_CONTEXT_WINDOWS_REASON,
  GROK_CREDENTIAL_ENV_KEYS,
  GROK_ENTITLEMENT_FAILURE,
  GROK_HANDOFF_REASON,
  GROK_HANDSHAKE_PROBE_TTL_MS,
  GROK_LIST_PRICE_REASON,
  GROK_MCP_ALLOW_LIST_REASON,
  GROK_MCP_APPROVE_REASON,
  GROK_MCP_LISTING_REASON,
  GROK_MCP_LOGIN_REASON,
  GROK_MCP_TOGGLE_REASON,
  GROK_MCP_USER_DISABLED_REASON,
  GROK_MODEL_PROBE_TIMEOUT_MS,
  GROK_ONE_SHOT_REASON,
  GROK_PLAN_LIMITS_MIN_INTERVAL_MS,
  GROK_PROMPT_CACHE_REASON,
  GROK_QUESTION_DEFERRED_REASON,
  GROK_QUESTION_TOOL_REASON,
  GROK_REPO_INSTRUCTIONS_REASON,
  GROK_SCRIPT_PERMISSION_RULES_REASON,
  GROK_SESSION_CARRY_REASON,
  GROK_SESSION_LIST_TIMEOUT_MS,
  GROK_SESSION_LOAD_TIMEOUT_MS,
  GROK_SESSION_SEARCH_REASON,
  GROK_SHELL_DETACH_REASON,
  GROK_SHELL_WAIT_REASON,
  GROK_SIGNED_OUT_REASON,
  GROK_SUBAGENT_STEPS_REASON,
  GROK_TOOL_CALL_UNGATED_REASON,
  GROK_USAGE_JSON_FLAG,
  GROK_USAGE_SUBCOMMAND,
  GROK_USAGE_TIMEOUT_MS,
  GROK_USER_INSTRUCTIONS_REASON,
} from './grok.const';
import { GrokAcpSession } from './grok-session';
import {
  grokApprovalPosture,
  grokAutoDecision,
  grokPreferredModeId,
} from './utils/grok-approval.utils';
import { grokModelSelection } from './utils/grok-model.utils';
import {
  GROK_LAUNCH_MARKER,
  readGrokLaunchInput,
} from './utils/grok-subagent.utils';
import {
  readGrokPlanLimits,
  readGrokSessionSpend,
} from './utils/grok-usage.utils';
import { parseGrokVersion } from './utils/grok-version.utils';

export interface GrokAdapterOptions extends AgentAdapterOptions {
  /** Where handshake replies survive a daemon restart (see {@link ModelVocabularyStore}). Required: an implicit shared default leaks cached probes between adapters. */
  vocabularyStore: ModelVocabularyStore;
}

/**
 * Drives `grok agent stdio`, Grok Build's Agent Client Protocol server, one
 * process per conversation. What a turn does beyond the standard ACP updates
 * is built from Grok Build's own documentation; `.claude/rules/daemon-grok.md`
 * lists which of it no live turn has confirmed yet.
 */
export class GrokAdapter extends AgentAdapter {
  private readonly vocabularyStore: ModelVocabularyStore;

  private readonly planLimitReads = new Map<
    string,
    {
      at: number;
      limits: Promise<AgentPlanLimits | typeof NO_PLAN_LIMITS | null>;
    }
  >();

  private readonly handshakeProbeCache = new ModelVocabularyCache<
    string | null | undefined
  >({ ttlMs: GROK_HANDSHAKE_PROBE_TTL_MS, now: Date.now });

  constructor(options: GrokAdapterOptions) {
    super(options);
    this.vocabularyStore = options.vocabularyStore;
  }

  static forDaemon(deps: AdapterDaemonDeps): GrokAdapter {
    return new GrokAdapter({
      versions: deps.versions,
      vocabularyStore: deps.vocabularyStore,
      spawn: deps.spawn,
      processes: deps.processes,
      logger: deps.logger(GrokAdapter.name),
      clientVersion: deps.clientVersion,
      prices: deps.prices,
      signIns: deps.signIns,
    });
  }

  getConfig(): AdapterConfig {
    return {
      kind: AgentKind.Grok,
      identity: {
        displayName: 'Grok Build',
        shortName: 'Grok',
        summary: 'Grok Build CLI — honours per-member tool approvals.',
        details: [
          'Runs headlessly through the Grok CLI, one process per conversation.',
          'Tool approvals are per member — set the member to auto, auto review or ask.',
          'Model is chosen per member (empty = the CLI default).',
          'Signs itself in — Settings offers the sign-in; no API key to enter.',
        ],
        icon: 'terminal',
      },
      lightModel: null,
      autoCompact: { kind: 'unavailable', reason: GROK_AUTO_COMPACT_REASON },
      shells: {
        unreportedDetachReason: GROK_SHELL_DETACH_REASON,
        silentWaitReason: GROK_SHELL_WAIT_REASON,
        lateEndWakeReason: null,
      },
      questionToolName: null,
      questionsCostAskPosture: false,
      hostQuestionToolReason: GROK_QUESTION_TOOL_REASON,
      hostQuestionDeferredReason: GROK_QUESTION_DEFERRED_REASON,
      resumeKeepsInstructionsReason: null,
      hostToolCallUngatedReason: GROK_TOOL_CALL_UNGATED_REASON,
      subagents: {
        reports: true,
        unavailableReason: null,
        stepsUnavailableReason: GROK_SUBAGENT_STEPS_REASON,
        launchToolNames: [],
      },
      // grok's own tool descriptions tell its agent that a finished background command or sub-agent wakes it; geniro holds and wakes nothing for grok.
      backgroundWork: {
        agentNote: null,
        stretchEndUnreportedReason:
          'ACP answers only a session/prompt, so what the agent says between prompts gets no ending',
      },
      artifactToolNames: [],
      // grok has no code mode of its own: every tool call is an ACP tool call of the model.
      codeModeCallIdPrefix: null,
      taskListTools: null,
      approval: {
        modes: ['auto', 'ask', 'autoReview'],
        probedModes: [],
        degradeOnProbeFail: {},
        soleModeDegradeReason: null,
      },
      efforts: [
        { id: 'low', label: 'low' },
        { id: 'medium', label: 'medium' },
        { id: 'high', label: 'high' },
        { id: 'xhigh', label: 'xhigh' },
      ],
      effortsUnavailableReason: null,
      oneShotAskUnavailableReason: GROK_ONE_SHOT_REASON,
      options: [],
      resumeOnlyUnavailableReason: null,
      promptCacheWarmupUnavailableReason: GROK_PROMPT_CACHE_REASON,
      effortsAreExhaustive: false,
      contextWindowsUnavailableReason: GROK_CONTEXT_WINDOWS_REASON,
      builtinModels: [],
      skillRoots: {
        profileAnchor: null,
        skills: [],
        commands: [],
        plugins: [],
      },
      liveStream: null,
      reportedCommands: null,
      geniroCommands: [
        {
          name: 'compact',
          description:
            'Summarise the conversation so far and continue from the summary',
          prompt: GROK_COMPACT_PROMPT,
          replacesSession: true,
        },
      ],
      withheldCommands: [
        {
          name: GROK_ALWAYS_APPROVE_COMMAND,
          reason: GROK_ALWAYS_APPROVE_REASON,
        },
      ],
      mcp: {
        callToolsRequireTrustProbe: false,
        endpointRequiresCwdConfig: false,
        listingUnavailableReason: GROK_MCP_LISTING_REASON,
        toggleUnavailableReason: GROK_MCP_TOGGLE_REASON,
        turnToggleUnavailableReason: GROK_MCP_TOGGLE_REASON,
        allowListUnavailableReason: GROK_MCP_ALLOW_LIST_REASON,
        accountConnectorPrefix: null,
        interactiveOnlyNote: null,
        userDisabledReason: GROK_MCP_USER_DISABLED_REASON,
        loginArgs: null,
        loginUnavailableReason: GROK_MCP_LOGIN_REASON,
        changeReach: {
          toggle: { where: 'repository', perProfile: false },
          signIn: { where: 'repository', perProfile: false },
        },
        loginFailureMarkers: [],
        approveUnavailableReason: GROK_MCP_APPROVE_REASON,
        toolCallDeadlineMs: 60_000,
        toolOutputLimitChars: null,
      },
      auth: {
        loginArgs: ['login'],
        loginUnavailableReason: null,
        logoutArgs: ['logout'],
        logoutUnavailableReason: null,
        loginCodePromptMarkers: [],
        loginUrlPattern: null,
        // `session/new` without a login answers -32000 'Authentication required'
        // (recorded), which the driver renders as `acp session failed: <message>`.
        expiredMarkers: [
          `acp session failed: ${GROK_SIGNED_OUT_REASON.toLowerCase()}`,
        ],
        rateLimitPatterns: [],
        resetsAtPatterns: [],
        serviceRefusalMarkers: [GROK_ENTITLEMENT_FAILURE],
        isolatedEnvKeys: [...GROK_CREDENTIAL_ENV_KEYS],
        inheritedEnvKeys: GROK_CREDENTIAL_ENV_KEYS,
      },
      sessions: {
        listingUnavailableReason: null,
        listingPartialReason: null,
        historyUnavailableReason: null,
        contentSearchUnavailableReason: GROK_SESSION_SEARCH_REASON,
      },
      configDir: {
        envVar: GROK_CONFIG_DIR_ENV,
        unavailableReason: null,
        sessionCarryUnavailableReason: GROK_SESSION_CARRY_REASON,
      },
      userInstructions: {
        kind: 'unavailable',
        reason: GROK_USER_INSTRUCTIONS_REASON,
      },
      repoInstructions: {
        kind: 'unavailable',
        reason: GROK_REPO_INSTRUCTIONS_REASON,
      },
      followUp: {
        unavailableReason: null,
        interrupts: true,
        consumptionReported: false,
      },
      modelVendor: {
        kind: 'by-model-id',
        prefixes: [
          { prefix: 'grok-', vendor: 'xai' },
          { prefix: 'composer-', vendor: 'cursor' },
        ],
      },
      usage: {
        unavailableReason: null,
        listPrice: { kind: 'unavailable', reason: GROK_LIST_PRICE_REASON },
        breakdown: { kind: 'unavailable', reason: GROK_BREAKDOWN_REASON },
        planLimits: { kind: 'reads', channel: 'account' },
        polledSpend: true,
      },
      handoff: { kind: 'unavailable', reason: GROK_HANDOFF_REASON },
    };
  }

  /** Grok refusing the account is cured by no retry, so the row offers none. */
  override errorRecovery(message: string): AgentErrorRecovery | null {
    return (
      super.errorRecovery(message) ??
      (this.getConfig().auth.serviceRefusalMarkers.includes(message.trim())
        ? 'service-refusal'
        : null)
    );
  }

  protected override resolveBinaryVersion(
    options: AgentCommandOptions,
  ): Promise<string | null> {
    return super
      .resolveBinaryVersion(options)
      .then((line) => parseGrokVersion(line) ?? line);
  }

  protected buildArgs(_input: AgentTurnInput): string[] {
    return [...GROK_ACP_ARGS];
  }

  protected override buildEnv(input: AgentTurnInput): Record<string, string> {
    return {
      ...this.agentEnv(input.configDir),
      ...input.env,
    };
  }

  private agentEnv(
    configDir: string | null | undefined,
  ): Record<string, string> {
    return {
      ...this.inheritedEnv(),
      ...this.configDirEnv(configDir),
      [GROK_AUTOUPDATER_ENV]: '1',
      [GROK_ASK_USER_QUESTION_ENV]: '0',
    };
  }

  protected override keepStdinOpen(_input: AgentTurnInput): boolean {
    return true;
  }

  protected override canHostSession(_input: AgentTurnInput): boolean {
    return true;
  }

  override readScriptPermissionRules(
    _place: ScriptPolicyPlace,
  ): Promise<ScriptPermissionRulesReading> {
    return Promise.resolve({
      unavailableReason: GROK_SCRIPT_PERMISSION_RULES_REASON,
    });
  }

  /** The approval posture is fixed when the session opens, so a turn in another one needs a process of its own. */
  protected override sessionKey(input: AgentTurnInput): string {
    return JSON.stringify([
      super.sessionKey(input),
      grokApprovalPosture(input.approvalMode),
    ]);
  }

  protected mapMessage(): never {
    throw new Error(
      'GrokAdapter drives ACP through its per-turn driver, not mapMessage',
    );
  }

  protected override createTurnDriver(input: AgentTurnInput): TurnDriver {
    return new GrokAcpSession(
      {
        clientName: GROK_ACP_CLIENT_NAME,
        clientVersion: this.clientVersion,
        // Whether grok binds a turn's settings at prompt time is unmeasured;
        // waiting for the last config reply is correct either way.
        promptAwaitsConfig: true,
        turnOptions: (turnInput) => this.acpTurnOptions(turnInput),
        delegate: {
          launchMarker: GROK_LAUNCH_MARKER,
          read: () => null,
          // A foreground sub-agent's result is the child's own output (`16-subagents.md`).
          resultIsBookkeeping: false,
          stepsUnavailableReason: GROK_SUBAGENT_STEPS_REASON,
          readLaunchInput: readGrokLaunchInput,
        },
        logger: this.options.logger,
      },
      input,
    );
  }

  private acpTurnOptions(input: AgentTurnInput): AcpTurnOptions {
    return {
      input,
      composeSystemPrompt: (granted) =>
        this.composeSystemPrompt(input, granted),
      modelSelection: grokModelSelection(input.model, input.effort),
      autoDecide: () => grokAutoDecision(input.approvalMode),
      preferredModeId: grokPreferredModeId(input.approvalMode),
    };
  }

  override async listModels(
    input: AgentModelsInput,
    options: AgentCommandOptions = {},
  ): Promise<AgentModel[]> {
    const stdout = await this.probeHandshake(input.configDir ?? null, options);
    if (typeof stdout !== 'string') {
      return [];
    }
    return readAcpModelProbe(stdout).map((model) => ({
      id: model.modelId,
      label: model.name,
      source: 'cli',
    }));
  }

  private async probeHandshake(
    configDir: string | null,
    options: AgentCommandOptions,
  ): Promise<string | null | undefined> {
    const version = await this.resolveBinaryVersion(options);
    const kind = this.getConfig().kind;
    const profile = this.vocabularyProfile(configDir);
    const stored = this.vocabularyStore.read(
      kind,
      null,
      profile,
      version,
      isProbeReply,
    );
    if (stored !== null) {
      if (stored.stale) {
        void this.takeHandshake(kind, profile, version, configDir, options);
      }
      return stored.value;
    }
    return this.takeHandshake(kind, profile, version, configDir, options);
  }

  private takeHandshake(
    kind: AgentKind,
    profile: string | null,
    version: string | null,
    configDir: string | null,
    options: AgentCommandOptions,
  ): Promise<string | null | undefined> {
    return this.handshakeProbeCache
      .read(kind, null, profile, version, async () => {
        const askedAt = this.vocabularyStore.epoch(kind);
        const fresh = await this.runHandshake(configDir, options);
        if (
          typeof fresh === 'string' &&
          acpProbeEnumeratedConfigOptions(fresh)
        ) {
          this.vocabularyStore.remember(
            kind,
            null,
            profile,
            version,
            fresh,
            askedAt,
          );
        }
        return fresh;
      })
      .catch(() => undefined);
  }

  /** `initialize` + `session/new` in a disposable folder. A signed-out CLI answers -32000 and the probe settles with no models. */
  private async runHandshake(
    configDir: string | null,
    options: AgentCommandOptions,
  ): Promise<string | null | undefined> {
    let cwd = '';
    try {
      cwd = this.makeProbeRoot('models');
      const timeoutMs = options.timeoutMs ?? GROK_MODEL_PROBE_TIMEOUT_MS;
      const stdout = await this.runCommand([...GROK_ACP_ARGS], {
        ...options,
        cwd,
        stdinWrites: acpModelProbeFrames({
          cwd,
          clientName: GROK_ACP_CLIENT_NAME,
          clientVersion: this.clientVersion,
        }),
        settleWhen: acpModelProbeSettled,
        env: this.agentEnv(configDir),
        timeoutMs,
      });
      if (stdout === null) {
        this.options.logger?.warn(
          `grok model probe got no answer: the CLI exited, could not start or ran past ${timeoutMs} ms`,
        );
      }
      return stdout;
    } catch (err) {
      this.options.logger?.warn(
        `grok model probe failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return undefined;
    } finally {
      if (cwd !== '') {
        this.removeProbeRoot(cwd);
      }
    }
  }

  override async listSessions(
    input: AgentSessionsInput,
    options: AgentCommandOptions = {},
  ): Promise<AgentSessionListing> {
    let cwd = '';
    try {
      cwd = this.makeProbeRoot('sessions');
      const stdout = await this.runCommand([...GROK_ACP_ARGS], {
        ...options,
        cwd,
        stdinWrites: acpSessionListFrames({
          cwd: input.cwd,
          clientName: GROK_ACP_CLIENT_NAME,
          clientVersion: this.clientVersion,
        }),
        settleWhen: acpSessionListSettled,
        env: this.agentEnv(input.configDir),
        timeoutMs: options.timeoutMs ?? GROK_SESSION_LIST_TIMEOUT_MS,
      });
      return {
        sessions:
          stdout === null
            ? []
            : matchSessions(readAcpSessionList(stdout), input.query).slice(
                0,
                input.limit,
              ),
        unavailableReason: null,
        partialReason: null,
      };
    } catch {
      return { sessions: [], unavailableReason: null, partialReason: null };
    } finally {
      if (cwd !== '') {
        this.removeProbeRoot(cwd);
      }
    }
  }

  /** The conversation, read by loading it and taking what it replays. */
  override async readSessionHistory(
    input: AgentSessionImportInput & { limit: number },
  ): Promise<AgentSessionHistory | null> {
    const stdout = await this.loadedSession(input);
    if (stdout === null) {
      return null;
    }
    const events = readAcpSessionReplay(stdout);
    const droppedBefore = Math.max(0, events.length - input.limit);
    return { events: events.slice(droppedBefore), droppedBefore };
  }

  /** What loading a conversation puts on stdout, or null when it cannot be loaded. */
  private async loadedSession(
    input: AgentSessionImportInput,
  ): Promise<string | null> {
    try {
      return await this.runCommand([...GROK_ACP_ARGS], {
        cwd: input.cwd,
        stdinWrites: acpSessionLoadFrames({
          sessionId: input.sessionId,
          cwd: input.cwd,
          clientName: GROK_ACP_CLIENT_NAME,
          clientVersion: this.clientVersion,
        }),
        settleWhen: acpSessionLoadSettled,
        env: this.agentEnv(input.configDir),
        timeoutMs: GROK_SESSION_LOAD_TIMEOUT_MS,
      });
    } catch {
      return null;
    }
  }

  /**
   * The user messages a load replays, against the asked prompt. Measured on
   * 2.0.25: a prompt is saved before its first request goes out, and a session
   * killed before its answer replays it and sends it to the model again. A load
   * that replays no such prompt, or is refused, is the base's `unknown`.
   */
  override async sessionResumable(
    input: SessionResumableInput,
  ): Promise<SessionResumability> {
    const stdout = await this.loadedSession({
      sessionId: input.sessionId,
      configDir: input.configDir,
      cwd: input.cwd ?? homedir(),
    });
    const saved = stdout === null ? [] : readAcpSessionPrompts(stdout);
    return sessionResumabilityOf(saved, input.prompts) === 'resumable'
      ? 'resumable'
      : 'unknown';
  }

  /** Each asked-about conversation's charges, from `grok usage <session-id>`. */
  override async fetchAccountSpend(
    query: AccountSpendQuery,
  ): Promise<AccountSpendReply | typeof ACCOUNT_SIGNED_OUT | null> {
    const events: AccountSpendEvent[] = [];
    let complete = true;
    let answered = false;
    for (const conversationId of query.conversations) {
      const stdout = await this.runUsage(
        [GROK_USAGE_SUBCOMMAND, '--', conversationId],
        query.configDir,
      );
      const read =
        stdout === null ? null : readGrokSessionSpend(stdout, conversationId);
      if (read === null) {
        complete = false;
        continue;
      }
      answered = true;
      events.push(
        ...read.filter(
          (event) => event.atMs >= query.startMs && event.atMs <= query.endMs,
        ),
      );
    }
    return answered || query.conversations.size === 0
      ? { events, complete }
      : null;
  }

  /** The plan's usage limit, from `grok usage --json`, reused for a minute per account. */
  override readPlanLimits(
    input: AgentSessionReadInput,
  ): Promise<AgentPlanLimits | typeof NO_PLAN_LIMITS | null> {
    const key = input.configDir?.trim() ?? '';
    const now = Date.now();
    const held = this.planLimitReads.get(key);
    if (
      held !== undefined &&
      now - held.at < GROK_PLAN_LIMITS_MIN_INTERVAL_MS
    ) {
      return held.limits;
    }
    const limits = this.runUsage(
      [GROK_USAGE_SUBCOMMAND, GROK_USAGE_JSON_FLAG],
      key === '' ? null : key,
    ).then((stdout) => (stdout === null ? null : readGrokPlanLimits(stdout)));
    this.planLimitReads.set(key, { at: now, limits });
    void limits.then((answer) => {
      if (answer === null && this.planLimitReads.get(key)?.limits === limits) {
        this.planLimitReads.delete(key);
      }
    });
    return limits;
  }

  private async runUsage(
    args: string[],
    configDir: string | null,
  ): Promise<string | null> {
    try {
      return await this.runCommand(args, {
        env: this.agentEnv(configDir),
        timeoutMs: GROK_USAGE_TIMEOUT_MS,
      });
    } catch (err) {
      this.options.logger?.warn(
        `grok usage failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  override clearCaches(): number {
    return this.handshakeProbeCache.clear();
  }

  override forgetAccountCaches(): number {
    return this.handshakeProbeCache.forget(this.getConfig().kind);
  }
}

function isProbeReply(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}
