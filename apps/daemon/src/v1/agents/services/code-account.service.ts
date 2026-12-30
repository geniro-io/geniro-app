import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import {
  ProjectScopeService,
  type RunProjectColumns,
} from '../../projects/services/project-scope.service';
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
  /** Its folder, written for its login as it stands now. */
  prepare: (login: string) => Promise<CodeAccount>;
}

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
  /** What each run was last told of its account, so one trouble is one line. */
  private readonly told = new Map<string, string>();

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

  async loginOfProject(projectId: string | null): Promise<string | null> {
    return (await this.source?.chosenFor(projectId)) ?? null;
  }

  async loginOfRun(run: RunProjectColumns): Promise<string | null> {
    return this.loginOfProject(
      (await this.projects.projectOfRun(run))?.id ?? null,
    );
  }

  async loginOfFolder(folder: string): Promise<string | null> {
    const { project } = await this.projects.projectOf({
      taskId: null,
      cwd: folder,
    });
    return this.loginOfProject(project?.id ?? null);
  }

  /**
   * `project`: the account its thread's project uses now, to read and merge it.
   * `author`: the one it was opened under, to follow it, whatever the project
   * uses since.
   */
  async loginOfPullRequest(
    ref: PullRequestRef,
    as: 'project' | 'author',
  ): Promise<string | null> {
    if (ref.kind !== 'github') {
      return null;
    }
    const em = this.em.fork();
    const [follow] = await this.follows.byKeys(
      [pullRequestOutcomeKey(ref)],
      em,
    );
    if (follow !== undefined && as === 'author') {
      return follow.account;
    }
    if (!(await this.source?.anyChosen())) {
      return null;
    }
    const run =
      follow === undefined
        ? await this.runs.newestNamingPullRequest(
            `${ref.path}/pull/${ref.number}`,
            em,
          )
        : await this.runs.projectColumnsOf(follow.runId, em);
    return run === null ? this.loginOfProject(null) : this.loginOfRun(run);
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

  async envOfPullRequest(ref: PullRequestRef): Promise<Record<string, string>> {
    return codeAccountEnv(
      await this.ofLogin(await this.loginOfPullRequest(ref, 'project')),
    );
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
