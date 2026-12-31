import type { EntityManager } from '@mikro-orm/sqlite';

import type { HostQuestion, StartRunsAs } from '../../v1/agents/chat.types';
import { writeRunAgentCopy } from '../../v1/agents/utils/run-agent-copy';
import type { Project } from '../../v1/projects/entity/project.entity';
import { AgentKind } from '../../v1/runs/runs.types';
import { teamSnapshotOf } from '../../v1/teams/utils/team-snapshot';
import { WORKING_RUNS_PROFILE } from './stand-epics';
import { SHOP_TEAM, SHOP_TEAM_SLUG } from './stand-manager-starts-world';
import {
  patchSeededRun,
  questionCardItem,
  type RunPatch,
  waitingQuestionExtra,
  writeFinishedThread,
} from './stand-seed-helpers';
import {
  fixtureId,
  reply,
  say,
  type SeedItem,
  turnComplete,
  writeChat,
} from './ui-fixtures.seeder';

export type ThreadStanding =
  | {
      kind: 'finished';
      summary: string;
      report: string;
      needsYou?: string;
      /** Rows of the turns before the last answer, after the brief. */
      before?: SeedItem[];
    }
  | { kind: 'idle'; words: string }
  | { kind: 'working'; words: string | null }
  | { kind: 'asking'; questions: HostQuestion[] }
  | { kind: 'failed'; error: string }
  | { kind: 'stopped'; words: string };

export interface ThreadSpec {
  key: string;
  title: string;
  brief: string;
  project: Project;
  runsAs: StartRunsAs;
  minutesAgo: number;
  standing: ThreadStanding;
  archived?: boolean;
}

const chatIdOf = (key: string): string => `stand-mstarts-${key}`;

export const threadRunId = (key: string): string => fixtureId(chatIdOf(key));

export const questionRequestId = (key: string): string =>
  `${threadRunId(key)}-question`;

/** One thread as its standing leaves it, run by whoever `runsAs` names. */
export function writeThread(
  em: EntityManager,
  spec: ThreadSpec,
): { runId: string } {
  const id = chatIdOf(spec.key);
  const cwd = spec.project.folder;
  const memberId = spec.runsAs.kind === 'team' ? 'lead' : null;
  const own = (item: SeedItem): SeedItem =>
    memberId === null ? item : { ...item, memberId };
  const team =
    spec.runsAs.kind === 'team'
      ? {
          teamId: SHOP_TEAM_SLUG,
          snapshot: teamSnapshotOf(SHOP_TEAM),
          members: SHOP_TEAM.members.map((member) => ({
            id: member.id,
            agentKind: AgentKind.Claude,
            ...(spec.standing.kind === 'working' && member.id === memberId
              ? { status: 'running' as const }
              : {}),
          })),
        }
      : undefined;
  const brief = say(spec.brief);
  const chat = {
    id,
    title: spec.title,
    minutesAgo: spec.minutesAgo,
    cwd,
    team,
  };
  const patch: RunPatch = {
    projectId: spec.project.id,
    projectSource: 'explicit',
    ...savedAgentColumns(spec.runsAs),
  };
  const at = new Date(Date.now() - spec.minutesAgo * 60_000);
  switch (spec.standing.kind) {
    case 'finished': {
      const { summary, report, needsYou, before = [] } = spec.standing;
      writeFinishedThread(em, cwd, {
        ...chat,
        memberId: memberId ?? undefined,
        before: [brief, ...before.map(own)],
        summary,
        report,
        needsYou,
      });
      patch.attentionAt = at;
      break;
    }
    case 'idle':
      writeChat(em, {
        ...chat,
        items: [brief, own(reply(spec.standing.words)), own(turnComplete())],
      });
      break;
    case 'working': {
      const { words } = spec.standing;
      writeChat(em, {
        ...chat,
        status: 'running',
        items: words === null ? [brief] : [brief, own(reply(words))],
      });
      patch.profileId = WORKING_RUNS_PROFILE;
      break;
    }
    case 'asking': {
      const { questions } = spec.standing;
      const requestId = questionRequestId(spec.key);
      writeChat(em, {
        ...chat,
        items: [
          brief,
          own(reply('I need one decision before I go on.')),
          own(questionCardItem(requestId, questions)),
        ],
        extra: waitingQuestionExtra(requestId, questions, memberId),
      });
      break;
    }
    case 'failed':
      writeChat(em, {
        ...chat,
        items: [
          brief,
          own(reply('Starting on it.')),
          own({ kind: 'error', payload: { message: spec.standing.error } }),
        ],
      });
      patch.status = 'failed';
      patch.attentionAt = at;
      break;
    case 'stopped':
      writeChat(em, {
        ...chat,
        items: [
          brief,
          own(reply(spec.standing.words)),
          own({
            kind: 'turn_cancelled',
            payload: { usage: { costUsd: 0.11, durationMs: 90_000 } },
          }),
        ],
      });
      patch.status = 'cancelled';
      break;
  }
  patchSeededRun(em, id, {
    ...patch,
    ...(spec.archived ? { archivedAt: at } : {}),
  });
  return { runId: fixtureId(id) };
}

function savedAgentColumns(runsAs: StartRunsAs): RunPatch {
  return runsAs.kind === 'agent'
    ? {
        agentId: runsAs.id,
        workerName: runsAs.name,
        agentCopy: writeRunAgentCopy({
          name: runsAs.name,
          agent: AgentKind.Claude,
        }),
      }
    : {};
}
