import { stat } from 'node:fs/promises';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import type {
  AnalysedTeamRef,
  RecommendationApply,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { budgetedReads } from '../../agents/utils/before-deadline';
import { containsRule } from '../../agents/utils/instruction-policy';
import {
  appliedCardOf,
  appliesOf,
  moveOrderRefusal,
  newestWritableApply,
  readCard,
  ruleMoveRefusal,
  unappliedRefusal,
} from '../../agents/utils/recommendations-card';
import { sizedUserInstructionFiles } from '../../agents/utils/user-instruction-files';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import type { AgentKind } from '../../runs/runs.types';
import {
  type InstructionBlock,
  type Team,
  type TeamOverlaySnapshot,
  TeamOverlaySnapshotSchema,
} from '../teams.types';
import {
  ANALYSIS_EDIT_COPY,
  appliedEditsOf,
  type CardEdits,
} from '../utils/card-edits';
import { firstLineOf } from '../utils/config-dir-redaction';
import { editTeam, TEAM_FILE_EDIT_COPY } from '../utils/edit-team';
import {
  unknownOverlayKeysOf,
  unknownOverlayKeysRefusal,
} from '../utils/overlay-change-keys';
import { backUpTeam, readTeamSource } from '../utils/team-backup';
import { diffTeams } from '../utils/team-diff';
import type { TeamEdit } from '../utils/team-edits';
import { parseTeamSnapshot } from '../utils/team-snapshot';
import { parseTeamYaml } from '../utils/team-yaml';
import { CliProfilesService } from './cli-profiles.service';
import { FreshSessionBaseService } from './fresh-session-base.service';
import {
  type InstructionSizesInput,
  InstructionSizesService,
} from './instruction-sizes.service';
import { RuleMoveCheckService } from './rule-move-check.service';
import { TeamChangeLogService } from './team-change-log.service';
import { TeamOverlayService } from './team-overlay.service';
import { TeamStoreService } from './team-store.service';

/**
 * Who may write this save, and against which version of the file. An analysis
 * writes only what the user selected in its latest Apply, against the hash it
 * read; a team's own builder chat writes whatever the user asks of it there,
 * to that team only, against the version its turn last knew.
 */
export type TeamChangeAuthority =
  | {
      kind: 'apply';
      /** The analysis chat asking; its latest Apply is what may be written. */
      analysisRunId: string;
      /** The recommendation ids this save carries out. */
      ids: string[];
      /**
       * The hash `read_analyzed_thread` view=team answered; null when the
       * card's own edits are written, which name the version they were checked
       * against.
       */
      baseHash: string | null;
    }
  | {
      kind: 'builder';
      /**
       * The version this turn's last save wrote (or a refusal reported), or
       * null before its first save — the agent reads the file with its own
       * tools and holds no hash.
       */
      savedHash: string | null;
      /**
       * When the turn began (epoch ms). Before the first save, a file written
       * after it was written by something other than the team editor, which does
       * not save while the chat works.
       */
      turnStartedAt: number;
      /**
       * A save of this turn was refused `TEAM_UNREADABLE`, so the agent
       * was told to repair the file itself: the version it repaired is the
       * one it now holds, whatever its hash or mtime.
       */
      acceptsAnyVersion: boolean;
    }
  | {
      kind: 'lesson';
      /** The lesson the user saved. */
      proposalId: string;
      /** The thread the lesson came from, logged as the change's chat. */
      sourceRunId: string;
      /** The version the rule was appended to. */
      baseHash: string;
      /** The change log's line for it. */
      summary: string;
    };

/** An analysis's write of a project's overlay through `save_team_change` (O- items). */
export interface TeamOverlayChange {
  analysisRunId: string;
  ids: string[];
  slug: string;
  projectId: string;
  overlay: unknown;
  /** The overlay hash view=team's `overlayNow` answered; null when the project had none. */
  baseHash: string | null;
  dryRun: boolean;
}

/** A save asked for through the `save_team_change` tool. */
export interface TeamChange {
  authority: TeamChangeAuthority;
  slug: string;
  /** What to change, applied in order to the file as it stands; null writes the edits the applied items carry on their card. */
  edits: TeamEdit[] | null;
  dryRun: boolean;
}

type Answer = Record<string, unknown>;

function readOverlaySnapshot(raw: string | null): TeamOverlaySnapshot | null {
  if (raw === null) {
    return null;
  }
  try {
    const parsed = TeamOverlaySnapshotSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** What a run's turns were composed with beside the team, as the instruction measure takes it. */
export function instructionSettingsOf(
  instructions: AnalysedTeamRef['instructions'],
): Omit<InstructionSizesInput, 'team'> {
  return {
    customInstructions: instructions?.customInstructions ?? undefined,
    replyLanguage: instructions?.replyLanguage ?? undefined,
    taskInstructions: instructions?.taskInstructions ?? undefined,
    projectInstructions: instructions?.projectInstructions ?? undefined,
    memoryIndex: instructions?.memoryIndex ?? undefined,
    knowledgeIndex: instructions?.knowledgeIndex ?? undefined,
  };
}

/** Every (agent, profile) a member or one of its pool members runs under. */
function runnersOf(
  team: Team,
): { agent: AgentKind; configDir: string | null }[] {
  return team.members.flatMap((member) =>
    [member, ...(member.pool ?? [])].map((runner) => ({
      agent: runner.agent,
      configDir: runner.configDir ?? null,
    })),
  );
}

/**
 * The only path an analysis or a builder chat has to the team library:
 * every change is checked against its authority, against the file it was read
 * from, and against the team rules. For an analysis the file as it stood is
 * copied to a timed backup before `TeamStoreService.save` replaces it; a
 * builder chat's change is written behind `propose_team`'s card, which backs
 * the file up there.
 *
 * In `v1/teams` because the store is, and called from `v1/mcp`, which imports
 * both modules; `v1/agents` may not import this one.
 */
@Injectable()
export class TeamChangeService {
  private readonly logger = new Logger(TeamChangeService.name);

  constructor(
    private readonly em: EntityManager,
    private store: TeamStoreService,
    private itemDao: ItemDao,
    private readonly adapters: AgentAdapterRegistry,
    private instructionSizes: InstructionSizesService,
    private changeLog: TeamChangeLogService,
    private overlays: TeamOverlayService,
    private freshSessionBases: FreshSessionBaseService,
    private cliProfiles: CliProfilesService,
    private readonly ruleMoves: RuleMoveCheckService,
    @Optional() private knowledge?: KnowledgeService,
  ) {
    this.store = budgetedReads(store);
    this.itemDao = budgetedReads(itemDao);
    this.instructionSizes = budgetedReads(instructionSizes);
    this.changeLog = budgetedReads(changeLog);
    this.overlays = budgetedReads(overlays);
    this.freshSessionBases = budgetedReads(freshSessionBases);
    this.cliProfiles = budgetedReads(cliProfiles);
    this.knowledge = knowledge && budgetedReads(knowledge);
  }

  /**
   * The team as the library holds it now, the hash a save must quote, how
   * it differs from the copy a run started with, every agent's always-on
   * instruction block measured, and the user-instructions file of every agent
   * and pool member that copy ran, with its size.
   */
  async describe(
    slug: string,
    snapshot: string | null,
    /** What the run's turns were composed with beside the team; null when unknown. */
    instructions: AnalysedTeamRef['instructions'] = null,
    /** The shared team the run started from; drift is measured from it, never from the project's overlay. */
    baseSnapshot: string | null = snapshot,
    /** The overlay the run started with, and its project, whose overlay is read as it stands now. */
    overlay: { snapshot: string | null; projectId: string | null } = {
      snapshot: null,
      projectId: null,
    },
  ): Promise<Answer> {
    const current = await this.readCurrent(slug);
    if (current === null) {
      return {
        error: 'TEAM_GONE',
        message: `the team '${slug}' is no longer in the library`,
      };
    }
    const started = parseTeamSnapshot(snapshot);
    const startedBase =
      baseSnapshot === snapshot ? started : parseTeamSnapshot(baseSnapshot);
    return {
      slug,
      hash: current.hash,
      instructionSizes: this.instructionSizesOf(
        current.team,
        started.state === 'readable' ? started.team : null,
        instructions,
      ),
      userInstructions: await sizedUserInstructionFiles(
        this.adapters,
        runnersOf(started.state === 'readable' ? started.team : current.team),
      ),
      freshSessionBase: await this.freshSessionBaseOf(
        slug,
        current.team,
        instructions,
        overlay.projectId,
      ),
      changedSinceThisRun:
        startedBase.state === 'readable'
          ? diffTeams(startedBase.team, current.team)
          : `unknown — the run's own copy is ${startedBase.state}`,
      team: current.team,
      ...(await this.overlayView(slug, overlay)),
    };
  }

  /** view=team's overlay part: what the run started with and the project's overlay now, for O- items. */
  private async overlayView(
    slug: string,
    overlay: { snapshot: string | null; projectId: string | null },
  ): Promise<Answer> {
    const started = readOverlaySnapshot(overlay.snapshot);
    const projectId = started?.projectId ?? overlay.projectId;
    if (projectId === null) {
      return started === null ? {} : { overlay: started };
    }
    let now: Answer;
    try {
      const stored = await this.overlays.storedOverlay(slug, projectId);
      now = {
        projectId,
        active: await this.overlays.isDefaultTeam(slug, projectId),
        hash: stored?.hash ?? null,
        overlay: stored?.overlay ?? {},
      };
    } catch (error) {
      now = {
        projectId,
        error: 'TEAM_OVERLAY_UNREADABLE',
        message: firstLineOf(
          error instanceof Error ? error.message : String(error),
        ),
      };
    }
    return {
      ...(started === null ? {} : { overlay: started }),
      overlayNow: now,
    };
  }

  /**
   * An analysis's write of a project's overlay of the analysed team, for O-
   * items its newest Apply selected — each filed on the card about that
   * project. Hash-guarded, backed up and logged like a team save.
   */
  async saveOverlay(change: TeamOverlayChange): Promise<Answer> {
    const apply = await this.latestApply(change.analysisRunId);
    if (apply === null) {
      return refuse(
        'NOT_APPLIED',
        'nothing has been applied in this chat yet — overlay changes are saved only for items the user selected and applied',
      );
    }
    const refusal =
      unappliedRefusal('overlay', change.ids, apply) ??
      (await moveOrderRefusal(
        this.itemDao,
        change.analysisRunId,
        apply,
        change.ids,
        this.em.fork(),
        this.knowledge,
      ));
    if (refusal !== null) {
      return refuse(refusal.error, refusal.message);
    }
    const card = await readCard(
      this.itemDao,
      change.analysisRunId,
      apply.cardSeq,
      this.em.fork(),
    ).catch(() => null);
    const elsewhere = (card?.items ?? []).filter(
      (item) =>
        change.ids.includes(item.id) && item.location !== change.projectId,
    );
    if (card === null || elsewhere.length > 0) {
      return refuse(
        'WRONG_PROJECT',
        card === null
          ? 'the card these items were filed on can no longer be read'
          : `${elsewhere.map((item) => item.id).join(', ')} ${elsewhere.length === 1 ? 'is' : 'are'} about another project's overlay`,
      );
    }
    const unknownKeys = unknownOverlayKeysOf(change.overlay);
    if (unknownKeys.length > 0) {
      return refuse(
        'OVERLAY_UNKNOWN_KEYS',
        unknownOverlayKeysRefusal('overlay', unknownKeys),
      );
    }
    const current = await this.readCurrent(change.slug);
    if (current === null) {
      return refuse(
        'TEAM_GONE',
        `the team '${change.slug}' is no longer in the library`,
      );
    }
    const prepared = await this.overlays.prepareChange(
      change.slug,
      current.team,
      change.projectId,
      change.overlay,
    );
    if (!prepared.ok) {
      return refuse(
        prepared.code,
        prepared.code === 'OVERLAY_INACTIVE'
          ? `${prepared.message} — recommend a change to the team or the project's instructions instead`
          : prepared.message,
      );
    }
    if ((prepared.current?.hash ?? null) !== change.baseHash) {
      return {
        ...refuse(
          'HASH_DRIFT',
          "the project's overlay changed since you read it — read view=team again and re-apply on overlayNow",
        ),
        currentHash: prepared.current?.hash ?? null,
      };
    }
    const { diffText } = prepared;
    if (change.dryRun) {
      return { dryRun: true, saved: false, diffText };
    }
    if (diffText === '') {
      return { saved: false, diffText, message: 'nothing to change' };
    }
    let written: { hash: string; backup: string | null };
    try {
      written = await this.overlays.writeOverlay(
        change.slug,
        change.projectId,
        prepared.overlay,
        change.baseHash,
      );
    } catch (error) {
      if (
        error instanceof ConflictException &&
        error.errorCode === 'TEAM_OVERLAY_CHANGED'
      ) {
        return refuse(
          'HASH_DRIFT',
          "the project's overlay changed while saving — read view=team again and re-apply",
        );
      }
      throw error;
    }
    await this.changeLog.recordOverlay({
      slug: change.slug,
      projectId: change.projectId,
      source: 'analysis',
      fromHash: change.baseHash,
      toHash: written.hash,
      summary: card.items
        .filter((item) => change.ids.includes(item.id))
        .map((item) => `${item.id} ${item.title}`)
        .join('; '),
      recommendationIds: change.ids,
      chatRunId: change.analysisRunId,
      cardSeq: apply.cardSeq,
      backup: written.backup,
    });
    return {
      saved: true,
      hash: written.hash,
      ...(written.backup === null ? {} : { backup: written.backup }),
      diffText,
    };
  }

  /**
   * What each member's fresh sessions started with in the team's newest runs
   * — in the read run's project when it has one — beside the parts of it that
   * can be measured. A failed read costs view=team only this part.
   */
  private async freshSessionBaseOf(
    slug: string,
    team: Team,
    instructions: AnalysedTeamRef['instructions'],
    projectId: string | null,
  ): Promise<Answer> {
    try {
      return await this.freshSessionBases.measure({
        slug,
        team,
        settings: instructionSettingsOf(instructions),
        projectId,
      });
    } catch (error) {
      this.logger.warn(
        `fresh-session base of ${slug} not measured: ${error instanceof Error ? error.message : String(error)}`,
      );
      return {
        error: 'NOT_MEASURED',
        message: 'the fresh-session base could not be read',
      };
    }
  }

  /**
   * Each member's always-on block as the library's copy composes it, with
   * the run's own custom instructions, memory index, card instructions and
   * reply language,
   * and — where the run's own copy composed a different length — that length.
   */
  private instructionSizesOf(
    current: Team,
    started: Team | null,
    instructions: AnalysedTeamRef['instructions'],
  ): Answer[] {
    const settings = instructionSettingsOf(instructions);
    const inThisRun = new Map(
      (started === null
        ? []
        : this.instructionSizes.measure({ team: started, ...settings }).members
      ).map((member) => [member.memberId, member]),
    );
    return this.instructionSizes
      .measure({ team: current, ...settings })
      .members.map((member) => {
        const ran = inThisRun.get(member.memberId);
        return ran === undefined || ran.totalChars === member.totalChars
          ? member
          : {
              ...member,
              inThisRun: {
                totalChars: ran.totalChars,
                approxTokens: ran.approxTokens,
              },
            };
      });
  }

  async save(change: TeamChange): Promise<Answer> {
    const { authority } = change;
    if (authority.kind === 'apply') {
      const unapplied = await this.refuseUnapplied(authority);
      if (unapplied !== null) {
        return unapplied;
      }
    }
    const reread =
      authority.kind === 'apply'
        ? 'read view=team again'
        : authority.kind === 'lesson'
          ? 'save the lesson again'
          : 'read the team again with read_teams';
    const file = await this.readFile(change.slug);
    if (file === null) {
      return refuse(
        'TEAM_GONE',
        `the team '${change.slug}' is no longer in the library — it is not re-created`,
      );
    }
    let team: Team;
    try {
      team = parseTeamYaml(file.source);
    } catch (error) {
      // The parser quotes the file's lines around the fault, a profile path
      // among them: the agent gets the first line, which names the fault.
      return refuse(
        'TEAM_UNREADABLE',
        `the file cannot be loaded (${firstLineOf(error instanceof Error ? error.message : String(error))}) — ${
          authority.kind === 'builder'
            ? 'fix only what this names, in the file, with your own file tools, then save the change again'
            : 'the file must be fixed before it can be changed'
        }`,
      );
    }
    const current: CurrentTeam = { ...file, team };
    if (changedSinceRead(authority, current)) {
      return {
        ...refuse(
          'HASH_DRIFT',
          `the team changed since you read it — ${reread} and re-apply on the new copy`,
        ),
        currentHash: current.hash,
      };
    }
    // A builder turn's answers from here on name the version it was checked
    // against, which its next save is then held to — after a repair too.
    const version =
      authority.kind === 'builder' ? { currentHash: current.hash } : {};
    const asked = await this.editsToMake(change, current);
    if (!asked.ok) {
      return { ...refuse(asked.error, asked.message), ...version };
    }
    const edited = editTeam(
      current.team,
      asked.edits,
      authority.kind === 'apply' ? ANALYSIS_EDIT_COPY : TEAM_FILE_EDIT_COPY,
    );
    if (!edited.ok) {
      return { ...refuse(edited.error, edited.message), ...version };
    }
    let next = edited.team;
    if (authority.kind === 'builder') {
      const resolved = await this.cliProfiles.resolveTeam(next, [current.team]);
      if (!resolved.ok) {
        return { ...refuse(resolved.code, resolved.message), ...version };
      }
      next = resolved.value;
    }
    const diff = diffTeams(current.team, next);
    if (change.dryRun) {
      return {
        dryRun: true,
        saved: false,
        landed: edited.landed,
        diff,
        ...version,
      };
    }
    if (diff.identical) {
      return { saved: false, diff, message: 'nothing to change', ...version };
    }
    // An analysis's save and a saved lesson back the file up here; a builder
    // chat's change is backed up behind `propose_team`'s card instead.
    const backup =
      authority.kind === 'apply' || authority.kind === 'lesson'
        ? await backUpTeam(
            this.store.locate(change.slug).directory,
            change.slug,
            current.source,
          )
        : null;
    // The store checks the hash again right before it writes, so a team editor
    // save landing after the check above is refused rather than overwritten.
    let saved: { hash: string };
    try {
      saved = await this.store.save(change.slug, next, current.hash);
    } catch (error) {
      if (
        error instanceof ConflictException &&
        error.errorCode === 'TEAM_CHANGED'
      ) {
        // Only the version: the write that beat this one may have left a file
        // that does not parse, and this answer must stay a refusal.
        const after = await readTeamSource(
          this.store.locate(change.slug).path,
        ).catch(() => null);
        return {
          ...refuse(
            'HASH_DRIFT',
            `the team changed while saving — ${reread} and re-apply on the new copy`,
          ),
          ...(after === null ? {} : { currentHash: after.hash }),
          ...(backup === null ? {} : { backup }),
        };
      }
      throw error;
    }
    if (authority.kind === 'apply') {
      await this.logApplied(change.slug, authority, current.team, next, backup);
    }
    if (authority.kind === 'lesson') {
      await this.changeLog.record({
        slug: change.slug,
        source: 'lesson',
        before: current.team,
        after: next,
        summary: authority.summary,
        chatRunId: authority.sourceRunId,
        backup,
      });
    }
    return {
      saved: true,
      ...(backup === null ? {} : { backup }),
      // The version THIS save wrote — a later read could name a write that
      // landed after it, which the agent never saw.
      hash: saved.hash,
      diff,
    };
  }

  private async editsToMake(
    change: TeamChange,
    current: CurrentTeam,
  ): Promise<CardEdits> {
    const { authority, edits } = change;
    return authority.kind === 'apply'
      ? appliedEditsOf(
          await appliedCardOf(
            this.itemDao,
            authority.analysisRunId,
            this.em.fork(),
          ),
          authority.ids,
          edits,
          current,
        )
      : { ok: true, edits: edits ?? [] };
  }

  async appendBlockLesson(input: {
    slug: string;
    projectId: string | null;
    memberId?: string;
    line: string;
    proposalId: string;
    sourceRunId: string;
    summary: string;
  }): Promise<Answer> {
    const { slug, projectId, memberId, line, summary } = input;
    const current = await this.readCurrent(slug);
    if (!current) {
      return refuse('TEAM_GONE', 'The team is no longer available.');
    }
    if (memberId && !current.team.members.some((m) => m.id === memberId)) {
      return refuse(
        'MEMBER_GONE',
        'The target member is no longer on the team.',
      );
    }
    if (
      projectId !== null &&
      !(await this.overlays.isDefaultTeam(slug, projectId))
    ) {
      return refuse(
        'OVERLAY_INACTIVE',
        'The project no longer uses this team by default.',
      );
    }
    const stored =
      projectId === null
        ? null
        : await this.overlays.storedOverlay(slug, projectId);
    const blocks =
      projectId === null
        ? current.team.instructionBlocks
        : (stored?.overlay.instructionBlocks ?? []);
    const readers = current.team.members.filter(
      (m) => !memberId || m.id === memberId,
    );
    if (
      readers.some(
        (m) =>
          containsRule(m.instructions ?? '', line) ||
          [
            ...current.team.instructionBlocks,
            ...(stored?.overlay.instructionBlocks ?? []),
          ].some(
            (b) =>
              (b.audience === 'everyone' || b.audience.includes(m.id)) &&
              containsRule(b.text, line),
          ),
      )
    ) {
      return refuse(
        'ALREADY_PRESENT',
        'At least one recipient already receives this rule. Refine the existing rule or narrow its audience.',
      );
    }
    const audience = memberId ? [memberId] : ('everyone' as const);
    const id = memberId ? 'lessons-' + memberId : 'lessons';
    const found = blocks.find((b) => b.id === id);
    if (
      found &&
      (memberId
        ? found.audience === 'everyone' ||
          found.audience.length !== 1 ||
          found.audience[0] !== memberId
        : found.audience !== 'everyone')
    ) {
      return refuse(
        'AUDIENCE_MISMATCH',
        'The lessons block has a different audience.',
      );
    }
    const block: InstructionBlock = {
      id,
      title: found?.title ?? 'Lessons',
      audience,
      text: [found?.text.trimEnd(), line].filter(Boolean).join('\n'),
    };
    if (projectId === null) {
      return this.save({
        slug,
        dryRun: false,
        edits: [
          {
            path: found ? 'instructionBlocks/' + id : 'instructionBlocks/-',
            value: block,
          },
        ],
        authority: {
          kind: 'lesson',
          proposalId: input.proposalId,
          sourceRunId: input.sourceRunId,
          baseHash: current.hash,
          summary,
        },
      });
    }
    const overlay = {
      ...stored?.overlay,
      instructionBlocks: found
        ? blocks.map((b) => (b.id === id ? block : b))
        : [...blocks, block],
    };
    const fromHash = stored?.hash ?? null;
    const prepared = await this.overlays.prepareChange(
      slug,
      current.team,
      projectId,
      overlay,
    );
    if (!prepared.ok) {
      return refuse(prepared.code, prepared.message);
    }
    const written = await this.overlays.writeOverlay(
      slug,
      projectId,
      prepared.overlay,
      fromHash,
    );
    await this.changeLog.recordOverlay({
      slug,
      projectId,
      source: 'lesson',
      fromHash,
      toHash: written.hash,
      summary,
      recommendationIds: [],
      chatRunId: input.sourceRunId,
      cardSeq: null,
      backup: written.backup,
    });
    return { saved: true, hash: written.hash };
  }

  /**
   * A lesson the user saved into one member's private instructions: `line`
   * appended at their end, against the version read here, backed up and
   * logged as the lesson's change.
   */
  async appendMemberLine(input: {
    slug: string;
    memberId: string;
    line: string;
    proposalId: string;
    sourceRunId: string;
    summary: string;
  }): Promise<Answer> {
    const file = await this.readFile(input.slug);
    if (file === null) {
      return refuse(
        'TEAM_GONE',
        `the team '${input.slug}' is no longer in the library`,
      );
    }
    let team: Team;
    try {
      team = parseTeamYaml(file.source);
    } catch {
      return refuse(
        'TEAM_UNREADABLE',
        'the team file cannot be loaded — open it in the team editor first',
      );
    }
    const member = team.members.find(({ id }) => id === input.memberId);
    if (member === undefined) {
      return refuse(
        'MEMBER_GONE',
        `the team '${input.slug}' no longer has the member '${input.memberId}'`,
      );
    }
    const before = (member.instructions ?? '').trimEnd();
    if (
      containsRule(before, input.line) ||
      team.instructionBlocks.some(
        (b) =>
          (b.audience === 'everyone' || b.audience.includes(input.memberId)) &&
          containsRule(b.text, input.line),
      )
    ) {
      return refuse(
        'ALREADY_PRESENT',
        'This member already receives that rule.',
      );
    }
    return this.save({
      slug: input.slug,
      dryRun: false,
      edits: [
        {
          path: `members/${input.memberId}/instructions`,
          value: before === '' ? input.line : `${before}\n${input.line}`,
        },
      ],
      authority: {
        kind: 'lesson',
        proposalId: input.proposalId,
        sourceRunId: input.sourceRunId,
        baseHash: file.hash,
        summary: input.summary,
      },
    });
  }

  /**
   * Log an analysis's saved change under the Apply it carried out, titled by
   * the card's items. A card that can no longer be read leaves the entry
   * untitled: the ids still name the items.
   */
  private async logApplied(
    slug: string,
    authority: Extract<TeamChangeAuthority, { kind: 'apply' }>,
    before: Team,
    after: Team,
    backup: string | null,
  ): Promise<void> {
    const apply = await this.latestApply(authority.analysisRunId).catch(
      () => null,
    );
    const titles =
      apply === null
        ? []
        : await readCard(
            this.itemDao,
            authority.analysisRunId,
            apply.cardSeq,
            this.em.fork(),
          )
            .then((card) =>
              card.items
                .filter((item) => authority.ids.includes(item.id))
                .map((item) => `${item.id} ${item.title}`),
            )
            .catch(() => []);
    await this.changeLog.record({
      slug,
      source: 'analysis',
      before,
      after,
      summary: titles.join('; '),
      recommendationIds: authority.ids,
      chatRunId: authority.analysisRunId,
      cardSeq: apply?.cardSeq ?? null,
      backup,
    });
  }

  /** An analysis's save refused for what its latest Apply did not select, or null. */
  private async refuseUnapplied(
    authority: Extract<TeamChangeAuthority, { kind: 'apply' }>,
  ): Promise<Answer | null> {
    const apply = await this.latestApply(authority.analysisRunId);
    if (apply === null) {
      return refuse(
        'NOT_APPLIED',
        'nothing has been applied in this chat yet — team changes are saved only for items the user selected and applied',
      );
    }
    const refusal =
      unappliedRefusal('team', authority.ids, apply) ??
      (await moveOrderRefusal(
        this.itemDao,
        authority.analysisRunId,
        apply,
        authority.ids,
        this.em.fork(),
        this.knowledge,
      )) ??
      (await ruleMoveRefusal(
        this.itemDao,
        authority.analysisRunId,
        apply,
        authority.ids,
        this.em.fork(),
        this.ruleMoves.for('analysis'),
      ));
    return refusal === null ? null : refuse(refusal.error, refusal.message);
  }

  private async readCurrent(slug: string): Promise<CurrentTeam | null> {
    const file = await this.readFile(slug);
    return file === null ? null : { ...file, team: parseTeamYaml(file.source) };
  }

  /**
   * The file's text, hash and mtime, or null when it is gone. The mtime is
   * taken AFTER the text: a write landing between the two makes the mtime
   * newer than the text, which refuses the save, where the other order would
   * apply the edits to a version the agent never read.
   */
  private async readFile(
    slug: string,
  ): Promise<Omit<CurrentTeam, 'team'> | null> {
    const path = this.store.locate(slug).path;
    // Any unreadable file reads as gone here, as it always has: a save
    // refuses it either way.
    const current = await readTeamSource(path).catch(() => null);
    if (current === null) {
      return null;
    }
    const modifiedAt = await stat(path)
      .then((stats) => stats.mtimeMs)
      .catch(() => null);
    return { ...current, modifiedAt };
  }

  /** The selection of the newest Apply sent in this chat, or null. */
  private async latestApply(
    runId: string,
  ): Promise<RecommendationApply | null> {
    return (
      newestWritableApply(
        await appliesOf(this.itemDao, runId, this.em.fork()),
      ) ?? null
    );
  }
}

interface CurrentTeam {
  source: string;
  hash: string;
  /** The file's mtime, or null when it could not be read. */
  modifiedAt: number | null;
  team: Team;
}

/**
 * Whether the file is not the version the save was asked against. A builder
 * turn before its first save holds no hash: anything written after the turn
 * began counts, and an unreadable mtime counts too, refusing rather than
 * overwriting a change it cannot rule out.
 */
function changedSinceRead(
  authority: TeamChangeAuthority,
  current: CurrentTeam,
): boolean {
  if (authority.kind === 'apply' || authority.kind === 'lesson') {
    return authority.baseHash !== null && current.hash !== authority.baseHash;
  }
  if (authority.acceptsAnyVersion) {
    return false;
  }
  if (authority.savedHash !== null) {
    return current.hash !== authority.savedHash;
  }
  // An mtime keeps a fraction of a millisecond and the turn's start does not,
  // so the two are compared in whole milliseconds: a write in the turn's first
  // millisecond is the team editor's last save before the send, not a later one.
  return (
    current.modifiedAt === null ||
    Math.floor(current.modifiedAt) > authority.turnStartedAt
  );
}

function refuse(error: string, message: string): Answer {
  return { saved: false, error, message };
}
