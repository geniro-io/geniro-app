import {
  instructionPlace,
  ruleKey,
} from '../../agents/utils/instruction-policy';
import { parseJsonColumn } from '../../agents/utils/json-util';
import { librarySlugOf } from '../../agents/utils/run-kind';
import type { LessonProposal } from '../../lessons/entity/lesson-proposal.entity';
import {
  LessonDedupSchema,
  LessonTargetSchema,
} from '../../lessons/lessons.types';
import type { Run } from '../../runs/entity/run.entity';
import { instructionAudit } from '../../teams/utils/instruction-audit';
import { parseTeamSnapshot } from '../../teams/utils/team-snapshot';
import { teamTextFields } from '../../teams/utils/team-text-fields';
import type {
  InstructionHealth,
  InstructionLengths,
} from '../system-analysis.types';

export const LESSON_SAMPLE_LIMIT = 2000;
type SamplePoint = { runId: string; time: number; lengths: InstructionLengths };
type Selected = Pick<
  Run,
  | 'id'
  | 'projectId'
  | 'teamId'
  | 'agentKind'
  | 'createdAt'
  | 'teamSnapshot'
  | 'projectInstructions'
  | 'memoryIndex'
  | 'knowledgeIndex'
  | 'customInstructions'
  | 'replyLanguage'
  | 'taskInstructions'
  | 'analysisPurpose'
>;

export class InstructionSample {
  private sampledRuns = 0;
  private unreadableTeams = 0;
  private repeatGroups = 0;
  private crossSourceRepeats = 0;
  private readonly scopes = new Map<
    string,
    { first: SamplePoint; last: SamplePoint }
  >();

  constructor(
    private readonly from: Date,
    private readonly to: Date,
  ) {}

  add(run: Selected): void {
    if (
      run.analysisPurpose !== null ||
      !run.createdAt ||
      (run.teamId !== null && librarySlugOf(run.teamId) === null)
    ) {
      return;
    }
    const snapshot = parseTeamSnapshot(run.teamSnapshot ?? null);
    if (run.teamId !== null && snapshot.state !== 'readable') {
      this.unreadableTeams++;
      return;
    }
    const team = snapshot.state === 'readable' ? snapshot.team : null;
    const audit = instructionAudit(team, run);
    this.sampledRuns++;
    this.repeatGroups += audit.repeatGroups;
    this.crossSourceRepeats += audit.crossSourceRepeats;
    if (run.createdAt < this.from || run.createdAt > this.to) {
      return;
    }
    const lengths: InstructionLengths = {
      team: 0,
      overlay: 0,
      project: run.projectInstructions?.length ?? 0,
      custom: run.customInstructions?.length ?? 0,
      memoryIndex: run.memoryIndex?.length ?? 0,
      knowledgeIndex: run.knowledgeIndex?.length ?? 0,
    };
    for (const field of team ? teamTextFields(team) : []) {
      const key = field.path.startsWith('instructionBlocks/project:')
        ? 'overlay'
        : 'team';
      lengths[key] += field.text.length;
    }
    const point = { runId: run.id, time: run.createdAt.getTime(), lengths };
    const key = JSON.stringify([run.projectId, run.teamId, run.agentKind]);
    const group = this.scopes.get(key);
    if (!group) {
      this.scopes.set(key, { first: point, last: point });
      return;
    }
    if (point.time < group.first.time) {
      group.first = point;
    }
    if (point.time > group.last.time) {
      group.last = point;
    }
  }

  summary(): Omit<InstructionHealth, 'lessons' | 'knowledge'> {
    const pairs = [...this.scopes.values()].filter(
      ({ first, last }) => first.time !== last.time,
    );
    const growth = pairs
      .map(({ first, last }) => {
        const delta = { ...last.lengths };
        for (const key of Object.keys(delta) as (keyof InstructionLengths)[]) {
          delta[key] -= first.lengths[key];
        }
        return {
          fromRunId: first.runId,
          toRunId: last.runId,
          delta,
          chars: Object.values(delta).reduce((a, b) => a + b, 0),
        };
      })
      .filter((g) => g.chars > 0)
      .sort((a, b) => b.chars - a.chars);
    return {
      sampledRuns: this.sampledRuns,
      unreadableTeams: this.unreadableTeams,
      repeatGroups: this.repeatGroups,
      crossSourceRepeats: this.crossSourceRepeats,
      comparedScopes: pairs.length,
      growingScopes: growth.length,
      largestIncreases: growth.slice(0, 5),
    };
  }
}

export function lessonHealth(
  rows: readonly Pick<
    LessonProposal,
    'status' | 'target' | 'rule' | 'dedup' | 'projectId' | 'teamSlug'
  >[],
): InstructionHealth['lessons'] {
  const result: InstructionHealth['lessons'] = {
    sampled: Math.min(rows.length, LESSON_SAMPLE_LIMIT),
    truncated: rows.length > LESSON_SAMPLE_LIMIT,
    byDestination: {},
    savedChars: {},
    repeatedRules: 0,
    skippedDuplicates: 0,
    overlaps: 0,
    refinements: 0,
    brokenAgain: 0,
    unavailableTargets: 0,
  };
  const seen = new Set<string>();
  for (const row of rows.slice(0, LESSON_SAMPLE_LIMIT)) {
    const target = LessonTargetSchema.safeParse(parseJsonColumn(row.target));
    const dedup = LessonDedupSchema.safeParse(parseJsonColumn(row.dedup));
    if (!target.success) {
      result.unavailableTargets++;
      continue;
    }
    const t = target.data;
    const key =
      t.kind === 'memory'
        ? 'memory.' + t.scope
        : t.kind === 'knowledge'
          ? 'knowledge.' + (t.place ?? 'project')
          : t.kind;
    result.byDestination[key] = (result.byDestination[key] ?? 0) + 1;
    if (row.status === 'saved') {
      result.savedChars[key] = (result.savedChars[key] ?? 0) + row.rule.length;
    }
    if (row.status === 'skipped_duplicate') {
      result.skippedDuplicates++;
    }
    if (dedup.data?.verdict === 'refines') {
      result.refinements++;
    }
    if (dedup.data?.verdict === 'broken_again') {
      result.brokenAgain++;
    }
    if (dedup.data?.reviewReason) {
      result.overlaps++;
    }
    const scope =
      t.kind === 'memory'
        ? t.scope
        : t.kind === 'knowledge'
          ? (t.place ?? 'project')
          : t.kind === 'project_instructions'
            ? 'project'
            : 'team';
    if (
      !instructionPlace(scope, row) ||
      (t.kind === 'overlay_instructions' && !row.projectId)
    ) {
      result.unavailableTargets++;
    }
    const identity = JSON.stringify([
      row.projectId,
      row.teamSlug,
      ruleKey(row.rule),
    ]);
    if (seen.has(identity)) {
      result.repeatedRules++;
    }
    seen.add(identity);
  }
  return result;
}
