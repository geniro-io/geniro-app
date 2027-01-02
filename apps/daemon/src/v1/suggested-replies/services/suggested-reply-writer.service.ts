import { resolve } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';

import { ItemDao } from '../../agents/dao/item.dao';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ConfigDirPinService } from '../../agents/services/config-dir-pin.service';
import { ModelVocabularyStore } from '../../agents/services/model-vocabulary.store';
import { ModelsService } from '../../agents/services/models.service';
import { resolveAgentBinary } from '../../agents/utils/agent-binary';
import { isExecutableOnPath } from '../../agents/utils/executable-on-path';
import {
  asRecord,
  asString,
  parseJsonColumn,
} from '../../agents/utils/json-util';
import { memberProfileOf } from '../../agents/utils/member-profile';
import { ollamaModelName } from '../../agents/utils/ollama';
import { ProbeBackoff } from '../../agents/utils/probe-backoff';
import type {
  BackgroundAccount,
  BackgroundHold,
  BackgroundStandIn,
} from '../../background-jobs/background-jobs.types';
import { BackgroundAccountsService } from '../../background-jobs/services/background-accounts.service';
import { BackgroundJobsRegistry } from '../../background-jobs/services/background-jobs.registry';
import { BackgroundStandInsService } from '../../background-jobs/services/background-stand-ins.service';
import type { Run } from '../../runs/entity/run.entity';
import type { AgentKind } from '../../runs/runs.types';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import type {
  SuggestedRepliesConfig,
  SuggestedRepliesState,
  SuggestedRepliesStatus,
  SuggestedReplyNoneReason,
  SuggestedReplyWriter,
} from '../suggested-replies.types';
import { needsUser, suggestedRepliesStateOf } from '../utils/writer-state';
import { SuggestedRepliesConfigService } from './suggested-replies-config.service';

/** How many of a thread's newest endings are read for the model its CLI last reported. */
const ENDINGS_READ = 20;

/** The CLI, model and account that wrote a thread's last reply; a null model is one nobody named. */
interface Speaker {
  agent: AgentKind;
  model: string | null;
  configDir: string | null;
}

/**
 * Who writes a thread's suggestion, and whether the user has to do something
 * about it. Never another model than the settings name, and never another
 * account than the one that wrote the thread, unless the user chose one model
 * for all. That model alone follows the account the user put in a held one's
 * place.
 */
@Injectable()
export class SuggestedReplyWriterService implements OnModuleInit {
  private readonly listeners = new Set<() => void>();
  private readonly pauses = new ProbeBackoff();
  private announced = '';
  private unanswered = 0;
  private lastUnanswered: SuggestedReplyWriter | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly config: SuggestedRepliesConfigService,
    private readonly adapters: AgentAdapterRegistry,
    private readonly models: ModelsService,
    private readonly vocabulary: ModelVocabularyStore,
    private readonly signIns: AccountSignIns,
    private readonly pins: ConfigDirPinService,
    private readonly itemDao: ItemDao,
    private readonly nodeStateDao: NodeStateDao,
    private readonly accounts: BackgroundAccountsService,
    private readonly standIns: BackgroundStandInsService,
    private readonly jobs: BackgroundJobsRegistry,
  ) {}

  onModuleInit(): void {
    this.config.onChanged(() => {
      this.unanswered = 0;
      this.pauses.clear();
      this.review();
    });
    this.signIns.onChanged(() => this.review());
    this.vocabulary.onChanged(() => this.review());
    this.accounts.onChanged(() => this.review());
    this.standIns.onChanged(() => this.review());
    this.jobs.useSuggestedReplies(
      () => this.hold(),
      (listener) => this.onStatusChanged(listener),
    );
  }

  /** The account the chosen model runs on now: its own, or the one put in its place. */
  private placeOf({
    agent,
    configDir,
  }: NonNullable<SuggestedRepliesConfig['chosen']>): {
    choice: BackgroundAccount;
    standIn: BackgroundStandIn | null;
  } {
    return this.standIns.follow<BackgroundAccount>(
      { agentKind: agent, configDir },
      () => null,
    );
  }

  /** The chosen model as it runs now. */
  private chosenNow(
    { chosen }: SuggestedRepliesConfig = this.config.config,
  ): SuggestedRepliesConfig['chosen'] {
    return chosen === null
      ? null
      : { ...chosen, configDir: this.placeOf(chosen).choice.configDir };
  }

  /** What holds the one model of every chat, a limit or a lapsed sign-in; a thread's own account says its in the thread. */
  private hold(): BackgroundHold | null {
    const { writer } = this.config.config;
    const chosen = this.chosenNow();
    if (
      !['ready', 'not_answering', 'signed_out'].includes(this.state()) ||
      writer !== 'chosen' ||
      !chosen?.model
    ) {
      return null;
    }
    return this.accounts.holdOf(
      { agentKind: chosen.agent, configDir: chosen.configDir },
      chosen.model,
    );
  }

  /** Told each time {@link status} answers something else, or the settings themselves change. */
  onStatusChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  status(): SuggestedRepliesStatus {
    const state = this.state();
    const { writer } = this.config.config;
    const chosen = this.chosenNow();
    const own = this.config.config.chosen;
    const about =
      state === 'off' || state === 'no_writer' || state === 'no_model'
        ? null
        : writer === 'chosen'
          ? chosen
          : state === 'not_answering'
            ? this.lastUnanswered
            : null;
    return {
      state,
      needsUser: needsUser(state),
      agent: about?.agent ?? null,
      model: about?.model ?? null,
      modelName: !about?.model
        ? null
        : this.nameOf(about.agent, about.model, about.configDir),
      hold: this.hold(),
      standIn:
        writer !== 'chosen' || own === null ? null : this.placeOf(own).standIn,
    };
  }

  /** Who writes for this thread, whose last reply came from `memberId`, or why nobody does. */
  async writerFor(
    run: Run,
    memberId: string | null,
  ): Promise<SuggestedReplyWriter | SuggestedReplyNoneReason> {
    const config = this.config.configFor(run.id);
    const state = this.state(config);
    if (state !== 'ready' && state !== 'not_answering') {
      return state === 'no_writer' ? 'no_model' : state;
    }
    const { writer } = config;
    if (writer === 'chosen') {
      const chosen = this.chosenNow(config);
      return !chosen?.model ? 'no_model' : { ...chosen, model: chosen.model };
    }
    const speaker = await this.speakerOf(run, memberId);
    if (speaker === null || !this.canAsk(speaker.agent)) {
      return 'unsupported_agent';
    }
    const model =
      writer === 'thread' || ollamaModelName(speaker.model) !== null
        ? speaker.model
        : this.adapters.for(speaker.agent).getConfig().lightModel;
    if (model === null) {
      return 'no_model';
    }
    if (!isInstalled(speaker.agent)) {
      return 'not_installed';
    }
    return this.signIns.isSignedOut(speaker.agent, speaker.configDir)
      ? 'signed_out'
      : {
          agent: speaker.agent,
          model,
          effort: null,
          modelParameters: {},
          configDir: speaker.configDir,
        };
  }

  /** Whether this writer failed so recently that it is left alone for now. */
  isPaused(writer: SuggestedReplyWriter): boolean {
    return this.pauses.waits(writerKey(writer));
  }

  /**
   * What asking `writer` came to. `passes`: the cause goes by itself (a spent
   * allowance, no network), so the writer rests but the user is not told.
   */
  noteAnswer(
    writer: SuggestedReplyWriter,
    outcome: 'answered' | 'passes' | 'refused',
  ): void {
    this.pauses.note(writerKey(writer), null, outcome === 'answered');
    if (outcome === 'answered') {
      this.unanswered = 0;
    } else if (outcome === 'refused') {
      this.unanswered += 1;
      this.lastUnanswered = writer;
    }
    this.review();
  }

  private state(
    config: SuggestedRepliesConfig = this.config.config,
  ): SuggestedRepliesState {
    const chosen = this.chosenNow(config);
    return suggestedRepliesStateOf(config, {
      anyWriter: [...this.adapters.all().keys()].some(
        (agent) => this.canAsk(agent) && isInstalled(agent),
      ),
      chosen: !chosen?.model
        ? null
        : {
            canAsk: this.canAsk(chosen.agent),
            installed: isInstalled(chosen.agent),
            signedOut: this.signIns.isSignedOut(chosen.agent, chosen.configDir),
            missing: this.isMissing(
              chosen.agent,
              chosen.model,
              chosen.configDir,
            ),
          },
      unanswered: this.unanswered,
    });
  }

  private nameOf(
    agent: AgentKind,
    model: string,
    configDir: string | null,
  ): string {
    const listed = this.models.answeredModels(agent, configDir) ?? [];
    const named =
      listed.find(({ id }) => id === model) ??
      listed.find(
        ({ id, resolvedModel }) => id !== 'default' && resolvedModel === model,
      );
    return named?.label ?? model;
  }

  private canAsk(agent: AgentKind): boolean {
    return (
      this.adapters.for(agent).getConfig().oneShotAskUnavailableReason === null
    );
  }

  /** A local model is in no CLI's own list, so nothing is known of one. */
  private isMissing(
    agent: AgentKind,
    model: string,
    configDir: string | null,
  ): boolean {
    const listed = this.models.answeredModels(agent, configDir);
    return (
      ollamaModelName(model) === null &&
      listed !== null &&
      listed.length > 0 &&
      !listed.some(({ id, resolvedModel }) =>
        [id, resolvedModel].includes(model),
      )
    );
  }

  private async speakerOf(
    run: Run,
    memberId: string | null,
  ): Promise<Speaker | null> {
    const em = this.em.fork();
    const named =
      run.teamId === null
        ? run.agentKind === null
          ? null
          : {
              agent: run.agentKind,
              model: run.model,
              configDir: run.configDir,
            }
        : memberId === null
          ? null
          : await this.memberOf(run, memberId, em);
    if (named === null) {
      return null;
    }
    // A folder may pin another account than the one the thread names, and the
    // request runs in a folder of its own. Spelled as it stands: a CLI can
    // file its login under the very words.
    const pinned = this.pins.forRun(named.agent, run.cwd)?.effective;
    return {
      agent: named.agent,
      model:
        named.model ?? (await this.lastReportedModel(run.id, memberId, em)),
      configDir:
        pinned === undefined
          ? named.configDir
          : resolve(run.cwd ?? '/', pinned),
    };
  }

  /** Null when it is not certain which account the member's reply came from. */
  private async memberOf(
    run: Run,
    memberId: string,
    em: EntityManager,
  ): Promise<Speaker | null> {
    const stamp = await this.nodeStateDao.getByRunNode(run.id, memberId, em);
    if (stamp === null || stamp.agentKind === null) {
      return null;
    }
    const { agentKind: agent, model } = stamp;
    const member = readTeamSnapshot(run.teamSnapshot)?.members.find(
      ({ id }) => id === memberId,
    );
    if (
      member === undefined ||
      (!member.pool?.length && member.agent !== agent)
    ) {
      return null;
    }
    const profile = await memberProfileOf(
      run,
      { memberId, agentKind: agent, model },
      () => this.itemDao.poolHandOffRows(run.id, em),
    );
    return profile === null ? null : { agent, ...profile };
  }

  private async lastReportedModel(
    runId: string,
    memberId: string | null,
    em: EntityManager,
  ): Promise<string | null> {
    const endings = await this.itemDao.newestRowsInCalls(
      runId,
      [''],
      { kinds: ['turn_complete'], limit: ENDINGS_READ },
      em,
    );
    return (
      endings
        .filter((row) => row.memberId === memberId)
        .sort((a, b) => b.seq - a.seq)
        .map((row) =>
          asString(
            asRecord(asRecord(parseJsonColumn(row.payload))?.usage)
              ?.contextModel,
          ),
        )
        .find((model) => model !== null) ?? null
    );
  }

  /** Look again at what stands in the way and tell of a change. */
  review(): void {
    const now = JSON.stringify([this.status(), this.config.config]);
    if (now === this.announced) {
      return;
    }
    this.announced = now;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

function isInstalled(agent: AgentKind): boolean {
  return isExecutableOnPath(resolveAgentBinary(agent));
}

/** Equal for two writers only when they are the same CLI, model, run settings and account. */
export function writerKey({
  agent,
  model,
  effort,
  modelParameters,
  configDir,
}: SuggestedReplyWriter): string {
  return [
    agent,
    model,
    effort ?? '',
    JSON.stringify(Object.entries(modelParameters).sort()),
    configDir ?? '',
  ].join('\u0000');
}
