import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import {
  ProjectScopeService,
  type RunProjectColumns,
} from '../../projects/services/project-scope.service';
import type { Run } from '../../runs/entity/run.entity';
import { PullRequestFollowDao } from '../dao/pull-request-follow.dao';
import { RunDao } from '../dao/run.dao';
import { type CodeAccount, codeAccountEnv } from '../utils/code-account-env';
import {
  pullRequestOutcomeKey,
  type PullRequestRef,
} from '../utils/pull-request-ref';

export interface CodeAccountSource {
  /** The account chosen for a project (null: a thread of no project); null when none is. */
  chosenFor: (projectId: string | null) => Promise<string | null>;
  /** Whether any is chosen, in Settings or for a project. */
  anyChosen: () => Promise<boolean>;
  /** Its folder, written for its login as it stands now; null when `gh` works as it already. */
  prepare: (login: string) => Promise<CodeAccount | null>;
}

/** The choices of the Macs whose threads run here. */
export interface HomeCodeAccounts {
  /** Undefined for a thread of this Geniro; throws when its Mac's choice is not known. */
  chosenFor: (runId: string) => string | null | undefined;
  anyChosen: () => boolean;
}

/** Threads of projects with different accounts opened it, or none is left to say. */
export const LOGIN_UNKNOWN = Symbol('LOGIN_UNKNOWN');

/**
 * Which GitHub account a run's processes act as: its project's, else the one
 * chosen in Settings, else none and `gh` decides as it does in Terminal. Read
 * before every start, so a choice holds from the next message on. A choice that
 * cannot be read throws: the process is not started rather than started as
 * somebody else.
 */
@Injectable()
export class CodeAccountService {
  private source: CodeAccountSource | null = null;
  private homes: HomeCodeAccounts | null = null;
  private readonly listeners = new Set<() => void>();
  /** What each run was last told of its account, so one trouble is one line. */
  private readonly told = new Map<string, string>();
  /** By run and conversation, the account its newest turn was started as. */
  private readonly turns = new Map<string, Map<string, string | null>>();

  constructor(
    private readonly em: EntityManager,
    private readonly runs: RunDao,
    private readonly projects: ProjectScopeService,
    private readonly follows: PullRequestFollowDao,
  ) {}

  /** Installed by `CodeAccountsModule`, which runs `gh` and keeps the choice. */
  use(source: CodeAccountSource): void {
    this.source = source;
  }

  useHomes(homes: HomeCodeAccounts): void {
    this.homes = homes;
  }

  /** Told when the account of Settings is chosen anew; a project tells of its own. */
  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  defaultChanged(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  async loginOfProject(projectId: string | null): Promise<string | null> {
    return (await this.source?.chosenFor(projectId)) ?? null;
  }

  async loginOfRun(
    run: RunProjectColumns & Pick<Run, 'id'>,
  ): Promise<string | null> {
    const ofHome = this.homes?.chosenFor(run.id);
    if (ofHome !== undefined) {
      return ofHome;
    }
    return this.loginOfProject(
      (await this.projects.projectOfRun(run))?.id ?? null,
    );
  }

  /** The account of the work done in `folder`: its card's or its schedule's project, which may use a folder of another one, else the folder's own. Unknown once the card or project it was named for is gone. */
  async loginOfFolder(
    folder: string,
    { taskId, projectId }: { taskId?: string; projectId?: string } = {},
  ): Promise<string | null | typeof LOGIN_UNKNOWN> {
    const owned = taskId !== undefined || projectId !== undefined;
    const { project } = await this.projects.projectOf({
      taskId: taskId ?? null,
      cwd: owned ? null : folder,
      ...(projectId === undefined ? {} : { projectId }),
    });
    return owned && project === null
      ? LOGIN_UNKNOWN
      : this.loginOfProject(project?.id ?? null);
  }

  /** The account a pull request the run just opened is most likely by: its turns', as far as they agree. */
  async loginOfWork(run: Run): Promise<string | null> {
    const logins = new Set(this.turns.get(run.id)?.values());
    const [login = null] = logins;
    return logins.size === 1 ? login : this.loginOfRun(run);
  }

  /**
   * `author`: the account it is followed as. `project` and `merge`: the one the
   * projects of the threads that opened it use now, never the thread that
   * receives its news, which can be another project's. Threads that disagree
   * name none. With no such thread left it is read as the account chosen in
   * Settings, and not merged once any is chosen.
   */
  async loginOfPullRequest(
    ref: PullRequestRef,
    as: 'project' | 'merge' | 'author',
  ): Promise<string | null | typeof LOGIN_UNKNOWN> {
    if (ref.kind !== 'github') {
      return null;
    }
    const em = this.em.fork();
    if (as === 'author') {
      const [follow] = await this.follows.byKeys(
        [pullRequestOutcomeKey(ref)],
        em,
      );
      if (follow !== undefined) {
        return follow.account;
      }
    }
    if (this.homes?.anyChosen() !== true && !(await this.source?.anyChosen())) {
      return null;
    }
    const runs = await this.runs.openersOfPullRequest(
      `${ref.path}/pull/${ref.number}`,
      em,
    );
    const logins = new Map<string | undefined, string | null>();
    for (const run of runs) {
      const login = await this.loginOfRun(run);
      logins.set(login?.toLowerCase(), login);
    }
    const [login = null] = logins.values();
    return logins.size > 1 || (logins.size === 0 && as === 'merge')
      ? LOGIN_UNKNOWN
      : logins.size === 1
        ? login
        : this.loginOfProject(null);
  }

  /** Whether `login` is an account that works here; asked before a pull request is followed as its author. */
  async isUsable(login: string): Promise<boolean> {
    try {
      return ((await this.ofLogin(login))?.problem ?? null) === null;
    } catch {
      return false;
    }
  }

  /** The account a turn starts as, kept for what that turn starts itself: a choice made meanwhile counts from the next one. */
  async startTurn(runId: string, caller: string): Promise<CodeAccount | null> {
    const account = await this.ofRun(runId);
    const turns = this.turns.get(runId) ?? new Map<string, string | null>();
    this.turns.set(runId, turns.set(caller, account?.login ?? null));
    return account;
  }

  /** For a command of a turn at work: as the account the turn was started as. */
  async envOfTurn(
    runId: string,
    /** Null for a command no turn asked for: the user's press. */
    caller: string | null,
  ): Promise<Record<string, string>> {
    const login =
      caller === null ? undefined : this.turns.get(runId)?.get(caller);
    return login === undefined
      ? this.envOfRun(runId)
      : codeAccountEnv(await this.ofLogin(login));
  }

  async ofLogin(login: string | null): Promise<CodeAccount | null> {
    return login === null || this.source === null
      ? null
      : this.source.prepare(login);
  }

  async ofProject(projectId: string | null): Promise<CodeAccount | null> {
    return this.ofLogin(await this.loginOfProject(projectId));
  }

  async ofRun(runId: string): Promise<CodeAccount | null> {
    const run = await this.runs.projectColumnsOf(runId, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `no run: ${runId}`);
    }
    return this.ofLogin(await this.loginOfRun(run));
  }

  async envOfRun(runId: string): Promise<Record<string, string>> {
    return codeAccountEnv(await this.ofRun(runId));
  }

  /** The transcript row that says the thread's account cannot be used; null when it can or the thread was already told. */
  warningFor(
    runId: string,
    account: CodeAccount | null,
  ): { message: string; severity: 'warning' } | null {
    const problem = account?.problem ?? null;
    if (problem === null) {
      this.told.delete(runId);
      return null;
    }
    if (this.told.get(runId) === problem) {
      return null;
    }
    this.told.set(runId, problem);
    return { message: problem, severity: 'warning' };
  }
}
