import type { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { RunDao } from '../../agents/dao/run.dao';
import { parseJsonColumn } from '../../agents/utils/json-util';
import { isTerminalRunStatus } from '../../runs/runs.types';
import { EpicCheckDao } from '../dao/epic-check.dao';
import { EpicPlanDao } from '../dao/epic-plan.dao';
import { TaskDao } from '../dao/task.dao';
import type { EpicCheck } from '../entity/epic-check.entity';
import type { EpicPlan } from '../entity/epic-plan.entity';
import type { Task } from '../entity/task.entity';
import type { EpicCheckResult, EpicPlanItem } from '../epics.types';
import {
  type EpicSummary,
  isClosedStatus,
  type TaskParent,
} from '../tasks.types';
import { epicNeedsOf, epicPhaseOf, epicSteps } from '../utils/epic-phase';
import { parseBlockedBy } from '../utils/task-blockers';
import { parseLabels } from '../utils/task-labels';

/** What the wire says of epics and of the tasks in them. */
export interface EpicWireFacts {
  parents: ReadonlyMap<string, TaskParent>;
  steps: ReadonlyMap<string, number>;
  summaries: ReadonlyMap<string, EpicSummary>;
}

export const NO_EPIC_FACTS: EpicWireFacts = {
  parents: new Map(),
  steps: new Map(),
  summaries: new Map(),
};

export interface EpicPlans {
  approved: EpicPlan | null;
  proposed: EpicPlan | null;
  latest: EpicPlan | null;
}

export function plansOf(rows: readonly EpicPlan[]): EpicPlans {
  const last = (state: EpicPlan['state']) =>
    rows.filter((row) => row.state === state).at(-1) ?? null;
  return {
    approved: last('approved'),
    proposed: last('proposed'),
    latest: rows.at(-1) ?? null,
  };
}

export function planItems(plan: Pick<EpicPlan, 'items'>): EpicPlanItem[] {
  return (parseJsonColumn(plan.items) as EpicPlanItem[] | null) ?? [];
}

export function checkResults(
  check: Pick<EpicCheck, 'results'>,
): EpicCheckResult[] {
  return (parseJsonColumn(check.results) as EpicCheckResult[] | null) ?? [];
}

@Injectable()
export class EpicReaderService {
  constructor(
    private readonly taskDao: TaskDao,
    private readonly planDao: EpicPlanDao,
    private readonly checkDao: EpicCheckDao,
    private readonly runDao: RunDao,
  ) {}

  /** Whether a plan of the epic was ever approved. */
  async hasPlan(epicId: string, em: EntityManager): Promise<boolean> {
    return plansOf(await this.planDao.listOf([epicId], em)).approved !== null;
  }

  async factsFor(
    tasks: readonly Task[],
    em: EntityManager,
  ): Promise<EpicWireFacts> {
    const epics = tasks.filter((task) => task.type === 'epic');
    const parentIds = [
      ...new Set(
        tasks.flatMap((task) =>
          task.parentId === null ? [] : [task.parentId],
        ),
      ),
    ];
    if (epics.length === 0 && parentIds.length === 0) {
      return NO_EPIC_FACTS;
    }
    const known = new Map(epics.map((epic) => [epic.id, epic]));
    const absent = parentIds.filter((id) => !known.has(id));
    const parents = new Map(
      [
        ...epics,
        ...(absent.length === 0
          ? []
          : await this.taskDao.listByIds(absent, em)),
      ].map((epic) => [
        epic.id,
        { id: epic.id, number: epic.number, title: epic.title },
      ]),
    );
    const children = await this.taskDao.listOfEpics(
      [...new Set([...parentIds, ...known.keys()])],
      em,
    );
    const byEpic = Map.groupBy(children, (task) => task.parentId!);
    const steps = new Map(
      [...byEpic.values()].flatMap((held) => [
        ...epicSteps(
          held.map((task) => ({
            id: task.id,
            waitsFor: parseBlockedBy(task.blockedBy),
          })),
        ),
      ]),
    );
    return {
      parents,
      steps,
      summaries: await this.summaries(epics, byEpic, em),
    };
  }

  private async summaries(
    epics: readonly Task[],
    byEpic: ReadonlyMap<string, readonly Task[]>,
    em: EntityManager,
  ): Promise<ReadonlyMap<string, EpicSummary>> {
    if (epics.length === 0) {
      return new Map();
    }
    const ids = epics.map((epic) => epic.id);
    const plans = Map.groupBy(
      await this.planDao.listOf(ids, em),
      (plan) => plan.epicId,
    );
    const checks = await this.checkDao.latestOf(ids, em);
    const planners = new Set(
      (
        await this.runDao.queueFactsOf(
          epics.flatMap((epic) => (epic.runId === null ? [] : [epic.runId])),
          em,
        )
      ).flatMap((run) => (isTerminalRunStatus(run.status) ? [] : [run.id])),
    );
    return new Map(
      epics.map((epic) => {
        const { approved, proposed } = plansOf(plans.get(epic.id) ?? []);
        const check = checks.get(epic.id) ?? null;
        const held = byEpic.get(epic.id) ?? [];
        const facts = {
          status: epic.status,
          planning: epic.runId !== null && planners.has(epic.runId),
          proposed: proposed !== null,
          criteria:
            approved === null ? 0 : parseLabels(approved.doneWhen).length,
          tasks: held,
          check: check?.state ?? null,
        };
        const phase = epicPhaseOf(facts);
        return [
          epic.id,
          {
            phase,
            needs: epicNeedsOf(facts, phase),
            done: held.filter((task) => task.status === 'done').length,
            total: held.filter((task) => task.status !== 'canceled').length,
            proposal:
              proposed === null || isClosedStatus(epic.status)
                ? null
                : {
                    revision: proposed.revision,
                    tasks: planItems(proposed).filter(
                      (item) => item.taskId === null,
                    ).length,
                    change: approved !== null,
                  },
            unmet:
              check?.state === 'finished'
                ? checkResults(check).filter(({ verdict }) => verdict !== 'met')
                    .length
                : null,
            runId: check?.runId ?? epic.runId,
          },
        ];
      }),
    );
  }
}
