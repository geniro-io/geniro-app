import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  BaseException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import {
  type DeferredCard,
  type DeferredCardResponder,
  HOST_PROPOSE_TEAM_TOOL,
  HOST_READ_TEAMS_TOOL,
  HOST_RUN_TEAM_TOOL,
  type OwnedCardHost,
  type RecommendationApply,
  type RowOrigin,
  SINGLE_AGENT_NODE,
  type TeamProposalOutcome,
  type TeamProposalVerdict,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { ChatService } from '../../agents/services/chat.service';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { instructionsDiff } from '../../agents/utils/host-project-instructions';
import {
  standingProposalCardId,
  teamVerdictMessage,
} from '../../agents/utils/host-teams';
import {
  appliedCardOf,
  appliesOf,
  moveOrderRefusal,
  newestWritableApply,
  readCard,
  ruleMoveRefusal,
  unappliedRefusal,
} from '../../agents/utils/recommendations-card';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { HomeCards } from '../../machines/services/home-cards.service';
import { MachineActs } from '../../machines/services/machine-acts.service';
import type { ProjectWire } from '../../projects/projects.types';
import { ProjectsService } from '../../projects/services/projects.service';
import {
  blocksDocument,
  checkedProjectChange,
} from '../../projects/utils/project-instruction-blocks';
import {
  isRunTeamProposal,
  type LibraryTeamProposal,
  type PendingTeamProposal,
  PendingTeamProposalSchema,
  type PictureRequest,
  type ProposalOutcome,
  type Team,
  TEAM_CARD_ONLY_HERE,
  type TeamChangeProposalRequest,
  type TeamEditsProposalRequest,
  type TeamOverlayProposalRequest,
  type TeamProposal,
  type TeamProposalOverlay,
  type TeamProposalProject,
  type TeamProposalRequest,
  type TeamWire,
} from '../teams.types';
import { appliedEditsOf } from '../utils/card-edits';
import {
  configDirToken,
  firstLineOf,
  nameConfigDirLines,
  profilesOf,
  redactConfigDirText,
  swapConfigDirs,
} from '../utils/config-dir-redaction';
import { editTeam, TEAM_FILE_EDIT_COPY } from '../utils/edit-team';
import { fromLegacyPendingProposal } from '../utils/legacy-proposal';
import type { OverlayView } from '../utils/overlay-view';
import { withPictures } from '../utils/proposed-pictures';
import { ruleTextHeld } from '../utils/rule-move-text';
import { backUpTeam } from '../utils/team-backup';
import { checkTeam } from '../utils/team-check';
import { diffTeams } from '../utils/team-diff';
import { sameJson } from '../utils/team-split';
import { agentsThatRunAuto } from '../utils/unattended';
import { AvatarStoreService } from './avatar-store.service';
import { ChatTeamService } from './chat-team.service';
import { CliProfilesService } from './cli-profiles.service';
import { RuleMoveCheckService } from './rule-move-check.service';
import { TeamCardsService } from './team-cards.service';
import { TeamChangeLogService } from './team-change-log.service';
import { TeamExecutorService } from './team-executor.service';
import {
  type OwnChange,
  TeamOverlayService,
  type WrittenOverlay,
} from './team-overlay.service';
import { TeamStoreService } from './team-store.service';

export type PreparedProposal =
  | { ok: true; proposal: TeamProposal }
  | { ok: false; code: string; message: string };

/** What an agent proposes about the teams a Geniro keeps. */
type TeamAsk =
  | { how: 'team'; request: TeamProposalRequest }
  | { how: 'change'; request: TeamChangeProposalRequest }
  | { how: 'edits'; request: TeamEditsProposalRequest }
  | { how: 'overlay'; request: TeamOverlayProposalRequest };

export type AppliedProposal =
  | {
      outcome: 'saved';
      slug: string;
      backup: string | null;
      /** The project instructions the same approval wrote. */
      project?: { name: string; revision: number };
      /** Each proposed picture's id, and the id of the crop saved in its place. */
      pictures?: Record<string, string>;
    }
  /**
   * A replacement whose file changed since the card was raised; `overlay`
   * when it was the project's overlay that moved, or the project that stopped
   * defaulting to this team (`inactive`); `project` the same for the
   * project's instructions.
   */
  | {
      outcome: 'changed';
      overlay?: 'changed' | 'inactive';
      project?: 'changed' | 'inactive' | 'gone';
    }
  /** A new team whose slug was taken since the card was raised. */
  | { outcome: 'exists' }
  /** A replacement whose file was deleted since the card was raised. */
  | { outcome: 'gone' }
  /** A proposed picture the approving window sent no crop of. */
  | { outcome: 'picture' };

/**
 * The one path an agent's whole-team proposal reaches the library by.
 *
 * `prepare` decides everything the card shows — whether the team could run
 * at all, the file it would write, and against which version — so the user
 * approves exactly what will be written. `apply` writes it only if that is
 * still true, backing a replaced file up first.
 *
 * The card is a deferred one (`ChatService.raiseOwnedCard`): the agent is
 * answered at once and told to stop, the card waits on the user with no
 * deadline, and the verdict reaches the agent as the run's next message. One
 * card stands per run, in `Run.pendingTeamProposal`; only a newer proposal
 * or an archive retires it (a typed message does not), and it is put back at
 * boot.
 *
 * In `v1/teams` because the store and the run-start checks are; `v1/agents`
 * may not import it.
 */
@Injectable()
export class TeamProposalService implements OnModuleInit {
  private readonly logger = new Logger(TeamProposalService.name);

  /** The proposal being raised per run, so two in one tick never both stand. */
  private readonly raising = new Map<string, Promise<unknown>>();

  /** Cards the user has pressed whose answer is still being carried out. */
  private readonly answering = new Set<string>();

  constructor(
    private readonly store: TeamStoreService,
    private readonly executor: TeamExecutorService,
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly chats: ChatService,
    private readonly changeLog: TeamChangeLogService,
    private readonly overlays: TeamOverlayService,
    private readonly projects: ProjectsService,
    private readonly cliProfiles: CliProfilesService,
    private readonly ruleMoves: RuleMoveCheckService,
    /** A team run's cards; optional only so specs that build no team run need not supply it. */
    @Optional() private readonly teamCards?: TeamCardsService,
    /** `run_team`'s cards; optional for the same reason. */
    @Optional() private readonly chatTeams?: ChatTeamService,
    /** Absent (the positional specs): every run is this profile's. */
    @Optional() private readonly profiles?: ProfileIdentityService,
    @Optional() private readonly knowledge?: KnowledgeService,
    @Optional() private readonly avatars?: AvatarStoreService,
    @Optional() private readonly home?: HomeCards,
    @Optional() private readonly acts?: MachineActs,
  ) {}

  onModuleInit(): void {
    this.home?.keeps<TeamAsk, LibraryTeamProposal, AppliedProposal>('team', {
      prepare: async (ask, { runId }) => {
        const prepared = await this.preparing(runId, ask);
        return prepared.ok
          ? {
              ok: true,
              toolName: HOST_PROPOSE_TEAM_TOOL,
              input: prepared.proposal,
              card: prepared.proposal as LibraryTeamProposal,
            }
          : prepared;
      },
      write: (proposal, { runId, answer, optionId }) =>
        this.apply(chosenOf(proposal, optionId), {
          runId,
          note: answer ?? null,
        }),
    });
  }

  /** A card as the Geniro that keeps this chat's teams checks it. */
  private async preparing(
    runId: string,
    ask: TeamAsk,
    memberId = SINGLE_AGENT_NODE,
  ): Promise<PreparedProposal> {
    if (this.home?.isAway(runId) === true) {
      const there = await this.home.prepareThere<LibraryTeamProposal>(
        'team',
        { runId, memberId },
        ask,
      );
      return there.ok ? { ok: true, proposal: there.card } : there;
    }
    switch (ask.how) {
      case 'team':
        return this.prepare(ask.request, runId);
      case 'change':
        return this.carrying(runId, ask.request.recommendationIds, () =>
          this.prepareChange(ask.request, runId),
        );
      case 'edits':
        return this.carrying(runId, ask.request.recommendationIds, () =>
          this.prepareEdits(ask.request, runId),
        );
      case 'overlay':
        return this.carrying(runId, ask.request.recommendationIds, () =>
          this.prepareOverlay(ask.request),
        );
    }
  }

  /** Who raises and answers this run's card: its lead's host for a team run, else the chat. */
  private async cardsOf(runId: string): Promise<OwnedCardHost> {
    if (this.teamCards === undefined) {
      return this.chats;
    }
    const run = await this.runDao.getById(runId, this.em.fork());
    return run !== null && run.teamId !== null ? this.teamCards : this.chats;
  }

  /**
   * Check a proposal and, if it holds, put its card up in place of the run's
   * standing one. Raised one at a time per run: the standing card is read
   * before the new one is written, so two racing proposals would otherwise
   * both find nothing standing and both stay on screen.
   */
  propose(
    runId: string,
    request: TeamProposalRequest,
    origin?: RowOrigin,
    memberId?: string,
  ): Promise<ProposalOutcome> {
    return this.raiseSerialized(
      runId,
      () => this.preparing(runId, { how: 'team', request }, memberId),
      origin,
    );
  }

  /**
   * A `run_team` card (`ChatTeamService` prepares it), raised on the same
   * terms as every card here: one standing per run, replacing the one before.
   */
  proposeRunTeam(
    runId: string,
    prepare: () => Promise<PreparedProposal>,
    origin?: RowOrigin,
  ): Promise<ProposalOutcome> {
    return this.raiseSerialized(runId, prepare, origin);
  }

  /**
   * A team builder chat's change to the team it edits, on the same card: the
   * edits are carried out on the file as it stands now, and the card shows what
   * that does to it and writes exactly that on Approve.
   */
  proposeChange(
    runId: string,
    request: TeamChangeProposalRequest,
    origin?: RowOrigin,
    memberId?: string,
  ): Promise<ProposalOutcome> {
    return this.raiseSerialized(
      runId,
      () => this.preparing(runId, { how: 'change', request }, memberId),
      origin,
    );
  }

  proposeEdits(
    runId: string,
    request: TeamEditsProposalRequest,
    origin?: RowOrigin,
    memberId?: string,
  ): Promise<ProposalOutcome> {
    return this.raiseSerialized(
      runId,
      () => this.preparing(runId, { how: 'edits', request }, memberId),
      origin,
    );
  }

  proposeOverlay(
    runId: string,
    request: TeamOverlayProposalRequest,
    origin?: RowOrigin,
    memberId?: string,
  ): Promise<ProposalOutcome> {
    return this.raiseSerialized(
      runId,
      () => this.preparing(runId, { how: 'overlay', request }, memberId),
      origin,
    );
  }

  /**
   * A prepared card with the recommendation ids it carries out, which the logs
   * keep once it is approved. Held to what an analysis's own save is held to:
   * selected in this chat's newest Apply, the text's document written first, and
   * each item filed about the project this card changes.
   */
  private async carrying(
    runId: string,
    ids: readonly string[] | undefined,
    prepare: () => Promise<PreparedProposal>,
  ): Promise<PreparedProposal> {
    const prepared = await prepare();
    if (ids === undefined || !prepared.ok) {
      return prepared;
    }
    const { proposal } = prepared;
    const em = this.em.fork();
    const apply = newestWritableApply(await appliesOf(this.itemDao, runId, em));
    if (apply === undefined) {
      return {
        ok: false,
        code: 'NOT_APPLIED',
        message:
          'nothing has been applied in this chat yet — leave recommendation_ids out of a change the user asked for in words',
      };
    }
    const refusal =
      recommendationIdsRefusal(ids, proposal, apply) ??
      (await moveOrderRefusal(
        this.itemDao,
        runId,
        apply,
        ids,
        em,
        this.knowledge,
      )) ??
      (await ruleMoveRefusal(
        this.itemDao,
        runId,
        apply,
        ids,
        em,
        this.ruleMoves.for('builder'),
      ));
    if (refusal !== null) {
      return { ok: false, code: refusal.error, message: refusal.message };
    }
    const card = await readCard(this.itemDao, runId, apply.cardSeq, em).catch(
      () => null,
    );
    if (card === null) {
      return {
        ok: false,
        code: 'CARD_GONE',
        message: 'the recommendations card the Apply named cannot be read',
      };
    }
    const halves = proposal.mode === 'replace' ? proposal : null;
    const projectOf = (id: string): string | undefined =>
      id.startsWith('P-')
        ? halves?.project?.projectId
        : halves?.overlay?.projectId;
    const elsewhere = ids.filter(
      (id) =>
        !id.startsWith('W-') &&
        card.items.find((item) => item.id === id)?.location !== projectOf(id),
    );
    if (elsewhere.length > 0) {
      return {
        ok: false,
        code: 'OTHER_PROJECT',
        message: `${elsewhere.join(', ')} ${elsewhere.length === 1 ? 'was' : 'were'} not filed about the project this card changes`,
      };
    }
    const half = card.items.find(
      (item) =>
        (item.target === 'project' || item.target === 'overlay') &&
        item.movesWith !== undefined &&
        ids.includes(item.id) &&
        !ids.includes(item.movesWith),
    );
    if (half !== undefined) {
      return {
        ok: false,
        code: 'MOVE_SPLIT',
        message: `${half.id} adds a rule that ${half.movesWith} takes out of the team: they are one move, so name both in recommendation_ids on this card, or neither`,
      };
    }
    const unheld = card.items.find(
      (item) =>
        (item.target === 'project' || item.target === 'overlay') &&
        item.movesWith !== undefined &&
        ids.includes(item.id) &&
        !ruleTextHeld(
          item,
          item.target === 'project'
            ? { blocks: halves?.project?.blocks ?? [] }
            : { overlay: halves?.overlay?.overlay },
        ),
    );
    if (unheld !== undefined) {
      return {
        ok: false,
        code: 'MOVE_RULE_TEXT_MISSING',
        message: `${unheld.id} adds the rule that ${unheld.movesWith} takes out of the team, and what this card writes to ${unheld.target === 'project' ? "the project's instructions" : "the project's overlay"} does not hold ${unheld.id}'s \`change\`, so no card was raised and the rule stays in the team. Send the card again with ${unheld.id}'s \`change\` in it word for word.`,
      };
    }
    return {
      ok: true,
      proposal: {
        ...proposal,
        recommendationIds: [...ids],
        recommendationCardSeq: apply.cardSeq,
      },
    };
  }

  private async raiseSerialized(
    runId: string,
    prepare: () => Promise<PreparedProposal>,
    origin: RowOrigin | undefined,
  ): Promise<ProposalOutcome> {
    const previous = this.raising.get(runId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => this.proposeNow(runId, prepare, origin));
    this.raising.set(runId, next);
    try {
      return await next;
    } finally {
      if (this.raising.get(runId) === next) {
        this.raising.delete(runId);
      }
    }
  }

  private async proposeNow(
    runId: string,
    prepare: () => Promise<PreparedProposal>,
    origin: RowOrigin | undefined,
  ): Promise<ProposalOutcome> {
    const prepared = await prepare();
    if (!prepared.ok) {
      return {
        status: 'refused',
        code: prepared.code,
        message: prepared.message,
      };
    }
    const { proposal } = prepared;
    const em = this.em.fork();
    const cards = await this.cardsOf(runId);
    const requestId = randomUUID();
    const done: RaiseProgress = {
      standing: null,
      retire: 'none',
      raised: false,
    };
    try {
      done.standing = readPending(
        (await this.runDao.getById(runId, em))?.pendingTeamProposal ?? null,
      );
      // A card the user has just pressed is being answered, not superseded:
      // writing it off now would close it twice.
      if (
        done.standing !== null &&
        !this.answering.has(done.standing.requestId)
      ) {
        done.retire = 'started';
        await cards.retireOwnedCard(
          runId,
          done.standing.requestId,
          cardToolOf(done.standing.proposal),
        );
        done.retire = 'done';
      }
      await cards.raiseOwnedCard(
        runId,
        requestId,
        cardOf(proposal),
        this.responderFor(runId, requestId, proposal),
        origin,
      );
      done.raised = true;
      // AFTER the row: the column points at it, and a pointer written first
      // would survive a failed write as a card nothing ever drew.
      await this.runDao.setPendingTeamProposal(
        runId,
        JSON.stringify({
          requestId,
          proposal,
        } satisfies PendingTeamProposal),
        em,
      );
      // Again AFTER the column: an archive that began after the raise's own
      // check read the column before this write, and would leave the card
      // standing on an archived chat.
      if (await cards.isArchived(runId)) {
        throw new Error('the run was archived while the card was raised');
      }
    } catch (error) {
      // Logged and replaced: a persist failure names a database path, and this
      // reason goes to a model whose provider is off this machine.
      this.logger.error(
        `run ${runId} could not put a team proposal on screen: ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.undoRaise(cards, runId, requestId, cardToolOf(proposal), done);
      return {
        status: 'refused',
        code: 'CARD_NOT_SHOWN',
        message: 'the proposal card could not be written',
        failure: 'internal',
      };
    }
    return { status: 'shown', proposal };
  }

  /**
   * Leave the card, the registry and the column agreeing after a proposal that
   * failed half-way: a card raised but not recorded is taken down again; an
   * old card whose retire failed before its row was written is tracked again,
   * since it is still live on screen; and a column naming a card already
   * retired is cleared, or it would come back at boot as a live one.
   */
  private async undoRaise(
    cards: OwnedCardHost,
    runId: string,
    requestId: string,
    raisedTool: string,
    done: RaiseProgress,
  ): Promise<void> {
    try {
      if (done.raised) {
        await cards.retireOwnedCard(runId, requestId, raisedTool);
      }
      if (done.retire === 'started' && done.standing !== null) {
        await cards.trackOwnedCard(
          runId,
          done.standing.requestId,
          cardOf(done.standing.proposal),
          this.responderFor(
            runId,
            done.standing.requestId,
            done.standing.proposal,
          ),
        );
      } else if (done.retire === 'done' || done.raised) {
        await this.runDao.setPendingTeamProposal(runId, null, this.em.fork());
      }
    } catch (error) {
      this.logger.error(
        `run ${runId} could not undo a team proposal: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Put every standing proposal card back in the registry at boot — the card
   * waits on a person, and the daemon's idle exit routinely comes first.
   *
   * Only a card still open in the transcript: one already answered or written
   * off (a crash between a retire and the next column write) loses its column
   * instead. A column whose proposal no longer reads closes its card, which
   * would otherwise stand on screen with nothing able to answer it. One run's
   * failure never stops the rest.
   */
  async rehydrate(): Promise<void> {
    let runs: Awaited<ReturnType<RunDao['listRunsWithPendingTeamProposal']>>;
    try {
      const listed = await this.runDao.listRunsWithPendingTeamProposal(
        this.em.fork(),
      );
      // A copied run's card is not put back: nothing could answer it.
      runs = this.profiles ? await this.profiles.ownedOf(listed) : listed;
    } catch (error) {
      this.logger.error(
        `team proposal rehydration failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }
    let restored = 0;
    for (const run of runs) {
      try {
        if (await this.rehydrateRun(run.id, run.pendingTeamProposal)) {
          restored += 1;
        }
      } catch (error) {
        this.logger.error(
          `run ${run.id} team proposal rehydration failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (restored > 0) {
      this.logger.log(`restored ${restored} team proposal card(s)`);
    }
  }

  /** {@link rehydrate} for one run; true when its card was tracked again. */
  private async rehydrateRun(
    runId: string,
    column: string | null,
  ): Promise<boolean> {
    const em = this.em.fork();
    const cardId = standingProposalCardId(column);
    const closed =
      cardId !== null &&
      (
        await this.itemDao.rowsByPayloadId(
          runId,
          ['approval_verdict', 'unanswerable'],
          [cardId],
          undefined,
          em,
        )
      ).length > 0;
    const pending = readPending(column);
    const cards = await this.cardsOf(runId);
    if (cardId !== null && !closed && pending === null) {
      await cards.retireOwnedCard(runId, cardId, HOST_PROPOSE_TEAM_TOOL);
    }
    if (pending === null || closed) {
      await this.runDao.setPendingTeamProposal(runId, null, em);
      return false;
    }
    await cards.trackOwnedCard(
      runId,
      pending.requestId,
      cardOf(pending.proposal),
      this.responderFor(runId, pending.requestId, pending.proposal),
    );
    return true;
  }

  /** Take down a suggestion to split the work once the user typed on past it at `typedAt`: no answer, and no refusal. */
  async closePassedSuggestion(runId: string, typedAt: number): Promise<void> {
    const em = this.em.fork();
    const standing = readPending(
      (await this.runDao.getById(runId, em))?.pendingTeamProposal ?? null,
    );
    if (
      standing?.proposal.mode !== 'run-start' ||
      standing.proposal.asked ||
      this.answering.has(standing.requestId)
    ) {
      return;
    }
    const [card] = await this.itemDao.rowsByPayloadId(
      runId,
      ['approval_request'],
      [standing.requestId],
      undefined,
      em,
    );
    if (card === undefined || card.createdAt.getTime() >= typedAt) {
      return;
    }
    await this.takeDown(runId, standing, 'moved-on');
  }

  /** Take down a card asking to start agents once the user's own words started them without one. */
  async closeReplacedStart(runId: string): Promise<void> {
    const standing = readPending(
      (await this.runDao.getById(runId, this.em.fork()))?.pendingTeamProposal ??
        null,
    );
    if (
      standing?.proposal.mode === 'run-start' &&
      !this.answering.has(standing.requestId)
    ) {
      await this.takeDown(runId, standing);
    }
  }

  private async takeDown(
    runId: string,
    { requestId, proposal }: PendingTeamProposal,
    cause?: 'moved-on',
  ): Promise<void> {
    const cards = await this.cardsOf(runId);
    await cards.retireOwnedCard(runId, requestId, cardToolOf(proposal), cause);
    await this.runDao.setPendingTeamProposal(runId, null, this.em.fork());
  }

  private responderFor(
    runId: string,
    requestId: string,
    proposal: TeamProposal,
  ): DeferredCardResponder {
    return (allow, answer, optionId) => {
      // Synchronously, before the answer's first await: a proposal raised
      // meanwhile must not retire the card being answered.
      this.answering.add(requestId);
      void this.carryOutVerdict(
        runId,
        requestId,
        proposal,
        allow,
        answer,
        optionId,
      ).finally(() => this.answering.delete(requestId));
    };
  }

  /**
   * The user pressed the card. ORDER is load-bearing: the column is cleared
   * BEFORE the file is written, so a crash between the two reads at the next
   * boot as a card that expired, never as a second write; and the verdict row
   * is written before the message, which starts the agent's next turn.
   */
  private async carryOutVerdict(
    runId: string,
    requestId: string,
    proposal: TeamProposal,
    allow: boolean,
    answer: string | undefined,
    optionId?: string,
  ): Promise<void> {
    const note = answer ?? null;
    let verdict: TeamProposalVerdict = { kind: 'declined', note };
    let cleared = true;
    try {
      // A start takes the card down in the write that keeps its calls.
      if (proposal.mode !== 'run-start' || !allow) {
        await this.runDao.setPendingTeamProposal(runId, null, this.em.fork());
      }
    } catch (error) {
      cleared = false;
      this.logger.error(
        `run ${runId} could not close a team proposal card: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (isRunTeamProposal(proposal)) {
      await this.chatTeams?.carryOutVerdict(
        runId,
        requestId,
        proposal,
        allow && cleared,
        answer,
        await this.cardsOf(runId),
      );
      return;
    }
    if (allow && !cleared) {
      // A card still standing in the column comes back at the next boot, so a
      // write now could be followed by a second one.
      verdict = {
        kind: 'not-saved',
        cause: 'not-closed',
        reason: 'the card could not be closed, so nothing was written',
        note,
      };
    } else if (allow) {
      try {
        verdict = verdictOf(
          proposal,
          this.home?.isAway(runId) === true
            ? await this.home.writeThere<AppliedProposal>('team', {
                runId,
                requestId,
              })
            : await this.apply(chosenOf(proposal, optionId), { runId, note }),
          note,
        );
      } catch (error) {
        this.logger.error(
          `run ${runId} could not save an approved team: ${error instanceof Error ? error.message : String(error)}`,
        );
        verdict = {
          kind: 'not-saved',
          cause: 'write-failed',
          reason:
            error instanceof ProjectLeftChangedError
              ? `the team file could not be written, and the instructions of ${error.projectName} could not be put back: they stay changed at revision ${error.revision} — tell the user`
              : 'the file could not be written',
          note,
        };
      }
    }
    const cards = await this.cardsOf(runId);
    await cards.deliverOwnedCardVerdict(
      runId,
      requestId,
      allow,
      teamVerdictMessage(verdict),
      answer,
      outcomeOf(verdict),
    );
  }

  async prepare(
    request: TeamProposalRequest,
    /** The chat asking, whose folder its pictures may come from. */
    runId?: string,
  ): Promise<PreparedProposal> {
    const checked = checkTeam(request.team);
    if (!checked.ok) {
      return { ok: false, code: checked.code, message: checked.message };
    }
    // The team it replaces first: a `configDir` the agent read as a token
    // is put back before the team is checked as runnable, diffed or shown
    // (the schema check above takes a token as it takes any path).
    let current: Awaited<ReturnType<TeamStoreService['get']>> | null = null;
    if (request.replaces !== undefined) {
      try {
        current = await this.store.get(request.replaces);
      } catch (error) {
        // A YAML parse error quotes the file's lines around the fault, a
        // profile path among them: the agent gets its first line only.
        return refusalOf(error, 'TEAM_NOT_FOUND', firstLineOf);
      }
    }
    const resolved = await this.cliProfiles.resolveTeam(
      checked.team,
      current === null ? [] : [current.team],
    );
    if (!resolved.ok) {
      return resolved;
    }
    const notRunnable = await this.runnableRefusal(resolved.value);
    if (notRunnable !== null) {
      return notRunnable;
    }
    const pictured = await this.pictured(
      resolved.value,
      current?.team ?? null,
      request.pictures,
      runId,
    );
    if (!pictured.ok) {
      return pictured;
    }
    const { team, held } = pictured;
    const summarized = {
      ...summarizedFor(team, request),
      ...this.profilesShownOf(team, current?.team),
      ...held,
    };
    if (current === null) {
      return {
        ok: true,
        proposal: {
          mode: 'create',
          ...summarized,
          slug: await this.store.freeDerivedSlug(team.name),
          team,
        },
      };
    }
    const diff = diffTeams(current.team, team);
    if (diff.identical) {
      return {
        ok: false,
        code: 'NOTHING_TO_CHANGE',
        message: `the proposal is identical to '${current.slug}' as it stands`,
      };
    }
    return {
      ok: true,
      proposal: {
        mode: 'replace',
        ...summarized,
        slug: current.slug,
        replacesName: current.team.name,
        diff,
        baseHash: current.hash,
        team,
      },
    };
  }

  /**
   * A builder chat's edits, applied to the library file as it stands and
   * checked as its own save would be — the schema and the team rules, not
   * whether it could run yet: a team is built up over several changes. The
   * card is a replacement pinned to the version the edits were applied to.
   */
  async prepareChange(
    request: TeamChangeProposalRequest,
    /** The chat asking, whose applied W- items write the edits of their card. */
    runId?: string,
  ): Promise<PreparedProposal> {
    this.store.locate(request.slug);
    if (!(await this.store.has(request.slug))) {
      return {
        ok: false,
        code: 'TEAM_GONE',
        message: `the team '${request.slug}' is no longer in the library — it is not re-created`,
      };
    }
    let file: TeamWire;
    try {
      file = await this.store.get(request.slug);
    } catch (error) {
      // The parser quotes the file's lines around the fault, a profile path
      // among them: the agent gets the first line, which names the fault.
      return {
        ok: false,
        code: 'TEAM_UNREADABLE',
        message: `the file cannot be loaded (${firstLineOf(error instanceof Error ? error.message : String(error))}) — fix only what this names, in the file, with your own file tools, then propose the change again`,
      };
    }
    const current = file.team;
    const based = file.basedOn !== null;
    if (based && request.edits.length > 0 && request.overlay !== undefined) {
      return {
        ok: false,
        code: 'EDITS_AND_OVERLAY',
        message: `'${request.slug}' is based on '${file.basedOn}': send its overlay alone, or the shared team's edits with that slug beside it`,
      };
    }
    const items = (request.recommendationIds ?? []).filter((id) =>
      id.startsWith('W-'),
    );
    const asked =
      runId === undefined || items.length === 0
        ? ({ ok: true, edits: request.edits } as const)
        : appliedEditsOf(
            await appliedCardOf(this.itemDao, runId, this.em.fork()),
            items,
            request.edits.length === 0 ? null : request.edits,
            { team: current, hash: file.hash },
          );
    if (!asked.ok) {
      return { ok: false, code: asked.error, message: asked.message };
    }
    const edited =
      asked.edits.length === 0
        ? ({ ok: true, team: current } as const)
        : editTeam(current, asked.edits, TEAM_FILE_EDIT_COPY);
    if (!edited.ok) {
      return { ok: false, code: edited.error, message: edited.message };
    }
    const resolved = await this.cliProfiles.resolveTeam(edited.team, [current]);
    if (!resolved.ok) {
      return resolved;
    }
    const pictured = await this.pictured(
      resolved.value,
      current,
      request.pictures,
      runId,
    );
    if (!pictured.ok) {
      return pictured;
    }
    const { team, held } = pictured;
    const { basedOn } = file;
    const landed =
      basedOn === null
        ? { slug: request.slug, wire: file, team, own: null }
        : await this.landedOnBase(basedOn, request, current, team);
    if ('code' in landed) {
      return { ok: false, code: landed.code, message: landed.message };
    }
    const diff = diffTeams(landed.wire.team, landed.team);
    const overlay =
      landed.own === null
        ? await this.overlayHalf(request, landed.team)
        : { half: this.shownHalf(landed.own), effective: team };
    if ('code' in overlay) {
      return { ok: false, code: overlay.code, message: overlay.message };
    }
    const project = await this.projectHalf(request);
    if (project !== null && 'code' in project) {
      return { ok: false, code: project.code, message: project.message };
    }
    if (diff.identical && overlay.half === null && project === null) {
      return {
        ok: false,
        code: 'NOTHING_TO_CHANGE',
        message: `the ${request.overlay === undefined && request.project === undefined ? 'edits leave' : 'edits, overlay and project instructions leave'} '${request.slug}' as it stands`,
      };
    }
    return {
      ok: true,
      proposal: {
        mode: 'replace',
        ...summarizedFor(overlay.effective, request),
        ...this.profilesShownOf(team, current),
        ...held,
        slug: landed.slug,
        replacesName: landed.wire.team.name,
        diff,
        baseHash: landed.wire.hash,
        team: landed.team,
        ...(overlay.half === null ? {} : { overlay: overlay.half }),
        ...(project === null ? {} : { project }),
        ...(diff.identical
          ? {}
          : await this.reachOf(
              landed.slug,
              landed.wire.team,
              landed.team,
              overlay.half === null && project === null
                ? (request.projectId ?? null)
                : null,
            )),
      },
    };
  }

  /** An edit of a based team, split between the shared team it stands on and what it keeps of its own. */
  private async landedOnBase(
    base: string,
    request: TeamChangeProposalRequest,
    before: Team,
    after: Team,
  ): Promise<
    | { slug: string; wire: TeamWire; team: Team; own: OwnChange | null }
    | { code: string; message: string }
  > {
    const wire = await this.store.get(base);
    if (sameJson(before, after)) {
      return { slug: base, wire, team: wire.team, own: null };
    }
    try {
      const placed = await this.overlays.placeEdit(request.slug, after);
      return { slug: base, wire, team: placed.team, own: placed.own };
    } catch (error) {
      return refusalOf(error, 'TEAM_NOT_PLACED', firstLineOf);
    }
  }

  private shownHalf(own: OwnChange): TeamProposalOverlay | null {
    return own.diffText === ''
      ? null
      : {
          projectId: own.projectId ?? '',
          projectName: own.name,
          child: own.child,
          name: own.name,
          overlay: own.overlay,
          baseHash: own.baseHash,
          diffText: this.namingProfiles(own.diffText),
          ...this.shownView(own.view),
        };
  }

  private namingProfiles(diffText: string): string {
    return nameConfigDirLines(diffText, (configDir) =>
      this.cliProfiles.cardNameOf(configDir),
    );
  }

  private shownView(
    view: OverlayView | null,
  ): Pick<TeamProposalOverlay, 'view'> {
    if (view === null) {
      return {};
    }
    const added = new Set(view.diff.addedBlocks);
    return {
      view: {
        team: {
          ...view.now,
          members: view.now.members.map(
            ({ instructions: _i, character: _c, ...member }) => member,
          ),
          instructionBlocks: view.now.instructionBlocks.map((block) =>
            added.has(block.id) ? block : { ...block, text: '' },
          ),
        },
        diff: view.diff,
        ...this.profilesShownOf(view.now, view.was),
      },
    };
  }

  /** The teams a change to the shared one reaches, and the same change kept by the project's own team. */
  private async reachOf(
    slug: string,
    before: Team,
    after: Team,
    projectId: string | null,
  ): Promise<{ reaches?: string[]; onlyHere?: TeamProposalOverlay }> {
    const reaches = await this.overlays.reaches(slug);
    const own =
      projectId === null
        ? null
        : await this.overlays
            .onlyHere(slug, before, after, projectId)
            .catch(() => null);
    const onlyHere = own === null ? null : this.shownHalf(own);
    return {
      ...(reaches.length === 0 ? {} : { reaches }),
      ...(onlyHere === null ? {} : { onlyHere }),
    };
  }

  async prepareEdits(
    request: TeamEditsProposalRequest,
    runId?: string,
  ): Promise<PreparedProposal> {
    try {
      this.store.locate(request.slug);
    } catch (error) {
      return refusalOf(error, 'TEAM_NOT_FOUND', (message) => message);
    }
    const prepared = await this.prepareChange(request, runId);
    if (!prepared.ok) {
      return prepared.code === 'TEAM_GONE'
        ? {
            ok: false,
            code: 'TEAM_NOT_FOUND',
            message: `the library holds no team '${request.slug}' — ${HOST_READ_TEAMS_TOOL} lists them`,
          }
        : prepared;
    }
    return (await this.runnableRefusal(prepared.proposal.team)) ?? prepared;
  }

  /**
   * A chat's change to a project's overlay alone: the team is the one the
   * project runs by default now.
   */
  async prepareOverlay(
    request: TeamOverlayProposalRequest,
  ): Promise<PreparedProposal> {
    let project: ProjectWire;
    try {
      project = await this.projects.get(request.projectId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        return {
          ok: false,
          code: 'PROJECT_GONE',
          message: `no project ${request.projectId} — list_projects names them`,
        };
      }
      throw error;
    }
    if (project.teamSlug === null || project.teamSlug === '') {
      return {
        ok: false,
        code: 'PROJECT_HAS_NO_TEAM',
        message: `${project.name} has no default team, so it has no overlay to change`,
      };
    }
    return this.prepareChange({
      slug: project.teamSlug,
      edits: [],
      overlay: request.overlay,
      projectId: project.id,
      summary: request.summary,
      reason: request.reason,
    });
  }

  /**
   * The proposed team with each picture file held in the avatar store and named
   * on its member. A face naming anything but a stored picture, or one the team
   * already names, is refused, so no path ever reaches a team file.
   */
  private async pictured(
    team: Team,
    current: Team | null,
    pictures: PictureRequest | undefined,
    runId: string | undefined,
  ): Promise<
    | { ok: true; team: Team; held: Pick<TeamProposal, 'pictures'> }
    | Extract<PreparedProposal, { ok: false }>
  > {
    const already = new Set(
      current?.members.map(({ avatar }) => avatar?.value) ?? [],
    );
    for (const { id, avatar } of team.members) {
      if (
        avatar?.kind === 'picture' &&
        !already.has(avatar.value) &&
        !(await this.avatars?.holds(avatar.value ?? ''))
      ) {
        return {
          ok: false,
          code: 'PICTURE_NOT_STORED',
          message: `the \`avatar\` of '${id}' names no stored picture — send the image file in \`pictures\` instead and leave \`avatar\` out`,
        };
      }
    }
    if (pictures === undefined) {
      return { ok: true, team, held: {} };
    }
    const asked = Object.entries(pictures);
    const unknown = asked.find(
      ([memberId]) => !team.members.some(({ id }) => id === memberId),
    );
    if (unknown !== undefined) {
      return {
        ok: false,
        code: 'UNKNOWN_MEMBER',
        message: `\`pictures\` names '${unknown[0]}', which is no member of this team — its members are ${team.members.map(({ id }) => id).join(', ')}`,
      };
    }
    if (this.avatars === undefined) {
      throw new Error('no avatar store to hold a proposed picture');
    }
    const folder =
      runId === undefined
        ? null
        : ((await this.runDao.getById(runId, this.em.fork()))?.cwd ?? null);
    const ids = new Map<string, string>();
    try {
      for (const [memberId, path] of asked) {
        ids.set(memberId, await this.heldPicture(runId, path, folder));
      }
    } catch (error) {
      return refusalOf(error, 'PICTURE_UNREADABLE', (message) => message);
    }
    return {
      ok: true,
      team: withPictures(team, (memberId) => ids.get(memberId)),
      held: {
        pictures: [...ids].map(([memberId, id]) => ({ memberId, id })),
      },
    };
  }

  /** A picture file as the chat names it, brought here from the machine it works on. */
  private async heldPicture(
    runId: string | undefined,
    path: string,
    folder: string | null,
  ): Promise<string> {
    if (runId === undefined || this.acts?.isElsewhere(runId) !== true) {
      return this.avatars!.hold(path, folder);
    }
    const { path: here, release } = await this.acts.file(runId, path);
    try {
      return await this.avatars!.hold(here, dirname(here));
    } finally {
      await release();
    }
  }

  /** The crop the approving window sent of each picture the card proposes, by the picture's id; null when one is missing. */
  private async cropsOf(
    proposal: LibraryTeamProposal,
  ): Promise<Record<string, string> | null> {
    const crops: Record<string, string> = {};
    for (const { id } of proposal.pictures ?? []) {
      const crop = (await this.avatars?.cropOf(id)) ?? null;
      if (crop === null) {
        return null;
      }
      crops[id] = crop;
    }
    return crops;
  }

  private async runnableRefusal(
    team: Team,
  ): Promise<Extract<PreparedProposal, { ok: false }> | null> {
    // A refusal from here on may quote a path just put back (a profile folder
    // that no longer exists): it goes to the agent as its token.
    const hidePaths = (text: string): string => redactConfigDirText(text, team);
    try {
      await this.executor.assertRunnable(team);
      return null;
    } catch (error) {
      // The team checks refuse with geniro's exceptions; the model check
      // (`AgentAdapter.validateModel`) throws plain errors, in geniro's own
      // words and quoting at most the local Ollama server's answer — its
      // reason is what lets the agent pick another model.
      return error instanceof BaseException || !(error instanceof Error)
        ? refusalOf(error, 'NOT_RUNNABLE', hidePaths)
        : {
            ok: false,
            code: 'MODEL_UNAVAILABLE',
            message: hidePaths(error.message).slice(0, MAX_REFUSAL_LENGTH),
          };
    }
  }

  /** What the card calls each profile folder its teams name; nothing when they name none. */
  private profilesShownOf(
    ...teams: (Team | undefined)[]
  ): Pick<LibraryTeamProposal, 'profiles'> {
    const folders = new Set(
      teams.flatMap((team) =>
        team === undefined ? [] : profilesOf(team).map(({ path }) => path),
      ),
    );
    return folders.size === 0
      ? {}
      : {
          profiles: [...folders].map((configDir) => ({
            configDir,
            name: this.cliProfiles.cardNameOf(configDir),
          })),
        };
  }

  /** The projects that run `slug` by default — whose instructions a card may change beside the team. */
  async projectsRunning(slug: string): Promise<ProjectWire[]> {
    const on = new Set(
      (await this.overlays.projectsOn(slug)).map((project) => project.id),
    );
    return (await this.projects.list()).filter((project) => on.has(project.id));
  }

  /**
   * The project half of a team's card: a project that runs this team by
   * default, its blocks filled in and checked as its own write would check
   * them, pinned to the revision the agent read. Null when the agent sent
   * none or it changes nothing.
   */
  private async projectHalf(
    request: TeamChangeProposalRequest,
  ): Promise<TeamProposalProject | { code: string; message: string } | null> {
    const asked = request.project;
    if (asked === undefined) {
      return null;
    }
    let project: ProjectWire;
    try {
      project = await this.projects.get(asked.projectId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        return {
          code: 'PROJECT_GONE',
          message: `no project ${asked.projectId} — read_teams with \`projects\` names the ones that run this team`,
        };
      }
      throw error;
    }
    if (!(await this.overlays.isDefaultTeam(request.slug, project.id))) {
      return {
        code: 'PROJECT_NOT_THIS_TEAMS',
        message: `the project ${project.name} does not run '${request.slug}' by default, so its instructions do not go on this team's card — change them alone with save_project_instructions`,
      };
    }
    if (project.instructionsRevision !== asked.baseRevision) {
      return {
        code: 'REVISION_DRIFT',
        message: `the instructions of ${project.name} changed since revision ${asked.baseRevision} (now ${project.instructionsRevision}) — read them again with read_teams and propose on what they hold now`,
      };
    }
    const checked = checkedProjectChange(
      asked.blocks,
      project.instructionBlocks,
    );
    if (!checked.ok) {
      return {
        code: checked.error,
        message:
          checked.figures === undefined
            ? checked.message
            : `${checked.message} (${project.name} holds ${checked.figures.charsNow} now)`,
      };
    }
    const diffText = instructionsDiff(
      blocksDocument(project.instructionBlocks),
      blocksDocument(checked.blocks),
    );
    return diffText === ''
      ? null
      : {
          projectId: project.id,
          projectName: project.name,
          blocks: checked.blocks,
          baseRevision: project.instructionsRevision,
          diffText,
        };
  }

  /**
   * The overlay half of a team's card, pinned to the overlay file's version:
   * null when the agent sent none or it changes nothing. `effective` is the
   * team the card's auto list is worked out on.
   */
  private async overlayHalf(
    request: TeamChangeProposalRequest,
    team: Team,
  ): Promise<
    | { half: TeamProposalOverlay | null; effective: Team }
    | { code: string; message: string }
  > {
    const projectId = request.projectId ?? null;
    if (request.overlay === undefined || projectId === null) {
      return { half: null, effective: team };
    }
    let projectName: string;
    try {
      projectName = await this.overlays.projectName(projectId);
    } catch (error) {
      return refusalOf(error, 'TEAM_OVERLAY_UNREADABLE', firstLineOf);
    }
    const prepared = await this.overlays.prepareChange(
      request.slug,
      team,
      projectId,
      request.overlay,
      {
        resolveProfiles: (overlay, recorded) =>
          this.cliProfiles.resolveOverlay(overlay, team, recorded),
      },
    );
    if (!prepared.ok) {
      return {
        code: prepared.code,
        message: prepared.message,
      };
    }
    const {
      overlay: next,
      current,
      effective,
      diffText,
      view,
      child,
    } = prepared;
    if (diffText === '') {
      return { half: null, effective };
    }
    return {
      half: {
        projectId,
        projectName,
        ...(child === null ? {} : { child: child.slug, name: child.name }),
        overlay: next,
        baseHash: current?.hash ?? null,
        diffText: this.namingProfiles(diffText),
        ...this.shownView(view),
      },
      effective,
    };
  }

  /**
   * Write an approved card, and log what it wrote under the chat that raised
   * it (`by`) and the note the user typed on it.
   */
  async apply(
    proposal: TeamProposal,
    by: { runId: string; note: string | null } | null = null,
  ): Promise<AppliedProposal> {
    if (isRunTeamProposal(proposal)) {
      throw new Error('a run_team card writes no library file');
    }
    const held = proposal.pictures ?? [];
    if (held.length === 0) {
      return this.write(proposal, by);
    }
    const pictures = await this.cropsOf(proposal);
    if (pictures === null) {
      return { outcome: 'picture' };
    }
    const heldFor = new Map(held.map(({ memberId, id }) => [memberId, id]));
    const applied = await this.write(
      {
        ...proposal,
        team: withPictures(
          proposal.team,
          (memberId) => pictures[heldFor.get(memberId) ?? ''],
        ),
      },
      by,
    );
    return applied.outcome === 'saved' ? { ...applied, pictures } : applied;
  }

  private async write(
    proposal: LibraryTeamProposal,
    by: { runId: string; note: string | null } | null,
  ): Promise<AppliedProposal> {
    if (
      by &&
      typeof proposal.recommendationCardSeq === 'number' &&
      proposal.recommendationIds
    ) {
      const card = { cardSeq: proposal.recommendationCardSeq };
      const problem =
        (this.knowledge
          ? await moveOrderRefusal(
              this.itemDao,
              by.runId,
              card,
              proposal.recommendationIds,
              this.em.fork(),
              this.knowledge,
            )
          : null) ??
        (await ruleMoveRefusal(
          this.itemDao,
          by.runId,
          card,
          proposal.recommendationIds,
          this.em.fork(),
          this.ruleMoves.for('builder'),
        ));
      if (problem) {
        throw new ConflictException(problem.error, problem.message);
      }
    }
    if (proposal.mode === 'create') {
      try {
        await this.store.create(proposal.team, proposal.slug);
      } catch (error) {
        if (isConflict(error, 'TEAM_EXISTS')) {
          return { outcome: 'exists' };
        }
        throw error;
      }
      await this.logApproved(proposal, null, null, by);
      return { outcome: 'saved', slug: proposal.slug, backup: null };
    }
    const { directory } = this.store.locate(proposal.slug);
    const current = await this.store.whole(proposal.slug);
    if (current === null) {
      return { outcome: 'gone' };
    }
    // Compared BEFORE the backup, so a press that loses to a newer save leaves
    // no copy of a version nobody approved replacing.
    if (current.hash !== proposal.baseHash) {
      return { outcome: 'changed' };
    }
    const overlay = proposal.overlay;
    if (
      overlay !== undefined &&
      overlay.projectId !== '' &&
      !(await this.overlays.isDefaultTeam(proposal.slug, overlay.projectId))
    ) {
      return { outcome: 'changed', overlay: 'inactive' };
    }
    const projectHalf = proposal.project;
    let projectBefore: ProjectWire | null = null;
    if (projectHalf !== undefined) {
      const standing = await this.standingProject(proposal.slug, projectHalf);
      if (typeof standing === 'string') {
        return { outcome: 'changed', project: standing };
      }
      projectBefore = standing;
    }
    const writeTeam = async (): Promise<string | null> => {
      if (proposal.diff.identical) {
        return null;
      }
      const copy = await backUpTeam(directory, proposal.slug, current.source);
      await this.store.save(proposal.slug, proposal.team, proposal.baseHash);
      return copy;
    };
    const writeTeamAndOverlay = async (): Promise<{
      backup: string | null;
      overlayWrite: WrittenOverlay | null;
    }> => {
      if (overlay === undefined) {
        return { backup: await writeTeam(), overlayWrite: null };
      }
      const written = await this.overlays.writeWithTeam(
        overlay.child ?? proposal.slug,
        overlay.projectId,
        overlay.overlay,
        overlay.baseHash,
        proposal.team,
        writeTeam,
      );
      return { backup: written.team, overlayWrite: written.overlay };
    };
    let backup: string | null;
    let overlayWrite: WrittenOverlay | null;
    let projectRevision: number | null = null;
    try {
      if (projectHalf === undefined || projectBefore === null) {
        ({ backup, overlayWrite } = await writeTeamAndOverlay());
      } else {
        const written = await this.writeProjectWithTeam(
          projectHalf,
          projectBefore,
          by,
          proposal,
          writeTeamAndOverlay,
        );
        ({ backup, overlayWrite } = written.team);
        projectRevision = written.revision;
      }
    } catch (error) {
      if (isConflict(error, 'PROJECT_INSTRUCTIONS_DRIFT')) {
        return { outcome: 'changed', project: 'changed' };
      }
      if (isConflict(error, 'TEAM_OVERLAY_CHANGED')) {
        return { outcome: 'changed', overlay: 'changed' };
      }
      if (isConflict(error, 'TEAM_CHANGED')) {
        return { outcome: 'changed' };
      }
      throw error;
    }
    if (!proposal.diff.identical) {
      await this.logApproved(proposal, current.team, backup, by);
    }
    if (overlay !== undefined && overlayWrite !== null) {
      await this.logApprovedOverlay(proposal, overlay, overlayWrite, by);
    }
    return {
      outcome: 'saved',
      slug: proposal.slug,
      backup: backup ?? overlayWrite?.backup ?? null,
      ...(projectHalf === undefined || projectRevision === null
        ? {}
        : {
            project: {
              name: projectHalf.projectName,
              revision: projectRevision,
            },
          }),
    };
  }

  /**
   * The project a card's half changes, as it stands, or why the card no
   * longer holds for it: deleted, no longer running this team by default, or
   * its instructions moved past the revision the card was raised at.
   */
  private async standingProject(
    slug: string,
    half: TeamProposalProject,
  ): Promise<ProjectWire | 'changed' | 'inactive' | 'gone'> {
    let project: ProjectWire;
    try {
      project = await this.projects.get(half.projectId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        return 'gone';
      }
      throw error;
    }
    if (!(await this.overlays.isDefaultTeam(slug, project.id))) {
      return 'inactive';
    }
    return project.instructionsRevision === half.baseRevision
      ? project
      : 'changed';
  }

  /**
   * The project's instructions first, then the team through `writeTeam`; a
   * team write that fails puts the instructions back as they were, so the
   * pair is never half written. Logged as the chat's own change.
   */
  private async writeProjectWithTeam<T>(
    half: TeamProposalProject,
    before: ProjectWire,
    by: { runId: string; note: string | null } | null,
    proposal: LibraryTeamProposal,
    writeTeam: () => Promise<T>,
  ): Promise<{ team: T; revision: number }> {
    const recommendationIds = (proposal.recommendationIds ?? []).filter((id) =>
      id.startsWith('P-'),
    );
    const origin = {
      source:
        recommendationIds.length > 0
          ? ('analysis' as const)
          : ('chat' as const),
      recommendationIds,
      chatRunId: by?.runId ?? half.projectId,
      cardSeq:
        recommendationIds.length > 0
          ? (proposal.recommendationCardSeq ?? null)
          : null,
    };
    const written = await this.projects.update(
      half.projectId,
      {
        instructionBlocks: half.blocks,
        expectedInstructionsRevision: half.baseRevision,
      },
      origin,
    );
    try {
      return {
        team: await writeTeam(),
        revision: written.instructionsRevision,
      };
    } catch (error) {
      try {
        await this.projects.update(
          half.projectId,
          {
            instructionBlocks: before.instructionBlocks,
            expectedInstructionsRevision: written.instructionsRevision,
          },
          origin,
        );
      } catch (restoreError) {
        this.logger.warn(
          `the instructions of project ${half.projectId} could not be put back after the team write failed: ${restoreError instanceof Error ? restoreError.message : String(restoreError)}`,
        );
        throw new ProjectLeftChangedError(
          half.projectName,
          written.instructionsRevision,
          error,
        );
      }
      throw error;
    }
  }

  /** A builder chat's overlay write, or a project chat's. */
  private async overlaySourceOf(
    slug: string,
    by: { runId: string } | null,
  ): Promise<'builder' | 'chat'> {
    const chat =
      by === null
        ? null
        : await this.runDao.getById(by.runId, this.em.fork()).catch(() => null);
    return (chat?.editsTeamSlug ?? null) === slug ? 'builder' : 'chat';
  }

  private async logApprovedOverlay(
    proposal: LibraryTeamProposal,
    overlay: TeamProposalOverlay,
    written: { child: string; hash: string; backup: string | null },
    by: { runId: string; note: string | null } | null,
  ): Promise<void> {
    await this.changeLog.recordOverlay({
      slug: proposal.slug,
      projectId: overlay.projectId,
      child: written.child,
      source: await this.overlaySourceOf(proposal.slug, by),
      fromHash: overlay.baseHash,
      toHash: written.hash,
      summary: proposal.summary,
      reason: proposal.reason,
      userNote: by?.note,
      recommendationIds:
        proposal.recommendationIds?.filter((id) => id.startsWith('O-')) ??
        teamItemIdsIn(
          `${proposal.summary ?? ''}\n${proposal.reason ?? ''}`,
          /\b[WO]-\d{1,3}\b/g,
        ),
      chatRunId: by?.runId,
      cardSeq: proposal.recommendationCardSeq ?? null,
      backup: written.backup,
    });
  }

  /**
   * The change log's entry for an approved card, with the recommendation ids
   * it carries out. A card raised without them may still name them in its
   * summary or reason (a builder chat's standing from before), read from there.
   */
  private async logApproved(
    proposal: LibraryTeamProposal,
    before: Team | null,
    backup: string | null,
    by: { runId: string; note: string | null } | null,
  ): Promise<void> {
    const chat =
      by === null
        ? null
        : await this.runDao.getById(by.runId, this.em.fork()).catch(() => null);
    const builder = (chat?.editsTeamSlug ?? null) === proposal.slug;
    await this.changeLog.record({
      slug: proposal.slug,
      source: builder ? 'builder' : 'chat',
      before,
      after: proposal.team,
      summary: proposal.summary,
      reason: proposal.reason,
      userNote: by?.note,
      recommendationIds:
        proposal.recommendationIds?.filter((id) => id.startsWith('W-')) ??
        (builder
          ? teamItemIdsIn(`${proposal.summary ?? ''}\n${proposal.reason ?? ''}`)
          : []),
      chatRunId: by?.runId,
      cardSeq: proposal.recommendationCardSeq ?? null,
      backup,
    });
  }
}

/**
 * Why a card may not name these ids: one whose half this card does not carry,
 * of a target no card writes, or not selected in the newest Apply.
 */
function recommendationIdsRefusal(
  ids: readonly string[],
  proposal: TeamProposal,
  apply: RecommendationApply,
): { error: string; message: string } | null {
  const carried =
    proposal.mode === 'replace'
      ? {
          team: !proposal.diff.identical,
          overlay: proposal.overlay !== undefined,
          project: proposal.project !== undefined,
        }
      : { team: true, overlay: false, project: false };
  const prefixes = { team: 'W-', overlay: 'O-', project: 'P-' } as const;
  const known = Object.values(prefixes);
  const others = ids.filter(
    (id) => !known.some((prefix) => id.startsWith(prefix)),
  );
  if (others.length > 0) {
    return {
      error: 'NOT_ON_THIS_CARD',
      message: `${others.join(', ')} ${others.length === 1 ? 'is' : 'are'} not carried out on a team's card — only W-, O- and P- items are`,
    };
  }
  for (const target of ['team', 'overlay', 'project'] as const) {
    const own = ids.filter((id) => id.startsWith(prefixes[target]));
    if (own.length === 0) {
      continue;
    }
    if (!carried[target]) {
      return {
        error: 'NOT_ON_THIS_CARD',
        message: `${own.join(', ')} ${own.length === 1 ? 'is' : 'are'} ${target} ${own.length === 1 ? 'item' : 'items'}, and this card changes nothing there`,
      };
    }
    const refusal = unappliedRefusal(target, own, apply);
    if (refusal !== null) {
      return refusal;
    }
  }
  return null;
}

/** The card as the user approved it: with its "Only in …" half in place of the shared team's change, when they picked that. */
function chosenOf(
  proposal: LibraryTeamProposal,
  optionId: string | undefined,
): LibraryTeamProposal {
  if (
    optionId !== TEAM_CARD_ONLY_HERE ||
    proposal.mode !== 'replace' ||
    proposal.onlyHere === undefined
  ) {
    return proposal;
  }
  const { onlyHere, reaches: _, ...rest } = proposal;
  return {
    ...rest,
    diff: { ...proposal.diff, identical: true },
    overlay: onlyHere,
  };
}

/** Every team recommendation id (`W-2`) a text names, in order. */
function teamItemIdsIn(text: string, pattern = /\bW-\d{1,3}\b/g): string[] {
  return [...text.matchAll(pattern)].map((match) => match[0]);
}

/**
 * What every card leads with. Ahead of `team`: the generic card prints its
 * input as JSON in a short scroll box, and this is what must be seen.
 */
function summarizedFor(
  team: Team,
  request: { summary?: string; reason?: string },
): Pick<TeamProposal, 'autoAgents' | 'summary' | 'reason'> {
  const summary = request.summary?.trim();
  const reason = request.reason?.trim();
  return {
    autoAgents: agentsThatRunAuto(team),
    ...(summary ? { summary } : {}),
    ...(reason ? { reason } : {}),
  };
}

function verdictOf(
  proposal: LibraryTeamProposal,
  applied: AppliedProposal,
  note: string | null,
): TeamProposalVerdict {
  switch (applied.outcome) {
    case 'saved':
      return {
        kind: 'saved',
        slug: applied.slug,
        backup: applied.backup,
        note,
        ...(applied.project === undefined ? {} : { project: applied.project }),
        ...(applied.pictures === undefined
          ? {}
          : { pictures: applied.pictures }),
        ...(proposal.mode === 'replace' && proposal.overlay !== undefined
          ? { overlayProject: proposal.overlay.projectName }
          : {}),
        ...(proposal.mode === 'replace' && proposal.diff.identical
          ? { teamUnchanged: true as const }
          : {}),
      };
    case 'changed':
      return {
        kind: 'not-saved',
        cause: 'changed',
        reason:
          applied.project !== undefined
            ? projectChangedReason(proposal, applied.project)
            : applied.overlay === 'changed'
              ? `this project's overlay of '${proposal.slug}' changed after you proposed this — read the overlay file again and propose on what it holds now`
              : applied.overlay === 'inactive'
                ? `the project stopped defaulting to team '${proposal.slug}' after you proposed this, so its runs would not use the overlay`
                : `the team '${proposal.slug}' changed after you proposed replacing it`,
        note,
      };
    case 'exists':
      return {
        kind: 'not-saved',
        cause: 'exists',
        reason: `a team was saved as '${proposal.slug}' after you proposed this one`,
        note,
      };
    case 'gone':
      return {
        kind: 'not-saved',
        cause: 'gone',
        reason: `the team '${proposal.slug}' was deleted after you proposed replacing it`,
        note,
      };
    case 'picture':
      return {
        kind: 'not-saved',
        cause: 'picture',
        reason:
          'the app sent no cropped copy of the picture you proposed, so nothing was written — propose it again',
        note,
      };
  }
}

/** A team write that failed after its project's instructions were written and could not be put back. */
class ProjectLeftChangedError extends Error {
  constructor(
    readonly projectName: string,
    readonly revision: number,
    cause: unknown,
  ) {
    super(
      `the team write failed and the instructions of ${projectName} stay at revision ${revision}`,
      { cause },
    );
  }
}

/** Why a card's project half no longer held when the user approved it. */
function projectChangedReason(
  proposal: LibraryTeamProposal,
  cause: 'changed' | 'inactive' | 'gone',
): string {
  const name =
    proposal.mode === 'replace' && proposal.project !== undefined
      ? proposal.project.projectName
      : 'the project';
  switch (cause) {
    case 'changed':
      return `the instructions of ${name} changed after you proposed this — read them again with read_teams and propose on what they hold now; nothing was written`;
    case 'inactive':
      return `${name} stopped running team '${proposal.slug}' by default after you proposed this; nothing was written`;
    case 'gone':
      return `${name} was deleted after you proposed this; nothing was written`;
  }
}

/** What the card shows of an approval; a decline needs nothing beyond `allow`. */
function outcomeOf(
  verdict: TeamProposalVerdict,
): TeamProposalOutcome | undefined {
  switch (verdict.kind) {
    case 'saved':
      return {
        kind: 'saved',
        slug: verdict.slug,
        ...(verdict.pictures === undefined
          ? {}
          : { pictures: verdict.pictures }),
      };
    case 'not-saved':
      return { kind: 'not-saved', cause: verdict.cause };
    case 'declined':
      return undefined;
  }
}

/** How much of a model check's own message the agent is told. */
const MAX_REFUSAL_LENGTH = 300;

/** How far a proposal got before it failed — what {@link TeamProposalService.undoRaise} unwinds. */
interface RaiseProgress {
  standing: PendingTeamProposal | null;
  /** `started` = the old card's entry may be gone with no row written. */
  retire: 'none' | 'started' | 'done';
  raised: boolean;
}

/** `Run.pendingTeamProposal`, or null when absent or unreadable. */
function readPending(value: string | null): PendingTeamProposal | null {
  if (value === null) {
    return null;
  }
  try {
    const parsed = PendingTeamProposalSchema.safeParse(
      fromLegacyPendingProposal(JSON.parse(value)),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * A check's refusal as the agent is told it: geniro's own refusal in its own
 * words, anything else only by `fallbackCode` — its text can name local paths
 * or hosts, and it goes to a model whose provider is off this machine.
 */
function refusalOf(
  error: unknown,
  fallbackCode: string,
  shown: (message: string) => string,
): Extract<PreparedProposal, { ok: false }> {
  return error instanceof BaseException
    ? { ok: false, code: error.errorCode, message: shown(error.message) }
    : {
        ok: false,
        code: fallbackCode,
        message: 'the check could not be completed',
      };
}

function isConflict(error: unknown, code: string): boolean {
  return error instanceof ConflictException && error.errorCode === code;
}

/** The tool a proposal card is raised under: a chat team's own `run_team`, else `propose_team`. */
function cardToolOf(proposal: TeamProposal): string {
  return isRunTeamProposal(proposal)
    ? HOST_RUN_TEAM_TOOL
    : HOST_PROPOSE_TEAM_TOOL;
}

/** The card as its row keeps it: a chat's agents name their accounts, never the folders behind them. */
function cardOf(proposal: TeamProposal): DeferredCard {
  return {
    toolName: cardToolOf(proposal),
    input: isRunTeamProposal(proposal)
      ? {
          ...proposal,
          team: swapConfigDirs(proposal.team, (_agent, configDir) =>
            configDirToken(configDir),
          ),
        }
      : proposal,
  };
}
