import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConflictException } from '@packages/common';

import {
  type DeferredCard,
  type DeferredCardResponder,
  HOST_PLUGIN_TOOL,
  HOST_PROJECT_INSTRUCTIONS_TOOL,
  HOST_QUESTION_TOOL,
  type HostPluginOutcome,
  type HostPluginProposal,
  type HostProjectInstructions,
  type HostProjectInstructionsOutcome,
  type HostQuestion,
  type HostQuestionOutcome,
  type HostResourceCard,
  type HostResourceOutcome,
  type OwnedCardHost,
  type RowOrigin,
  type TeamProposalOutcome,
  type UnanswerableWire,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { AnswerOutbox } from '../../agents/services/answer-outbox.service';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { GoalCardsService } from '../../agents/services/goal-cards.service';
import { failedInside } from '../../agents/services/host-sink.broker';
import { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import { PluginProposalBroker } from '../../agents/services/plugin-proposal.broker';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { ProjectInstructionsChangeService } from '../../agents/services/project-instructions-change.service';
import { QuestionAttachmentsService } from '../../agents/services/question-attachments.service';
import { ResourceCardService } from '../../agents/services/resource-card.service';
import { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import { ASKED_AFTER_STOP } from '../../agents/services/user-question.broker';
import { askedBackFields } from '../../agents/utils/asked-back';
import {
  type CardOrigin,
  cardOriginField,
} from '../../agents/utils/card-origin';
import {
  hostPluginResultText,
  pluginCardInput,
  pluginCardKey,
  pluginVerdict,
} from '../../agents/utils/host-plugin';
import {
  hostProjectInstructionsResultText,
  projectInstructionsCardInput,
  projectInstructionsCardKey,
  projectInstructionsVerdict,
} from '../../agents/utils/host-project-instructions';
import {
  deferredAnswerMessage,
  hostCardQuestions,
  hostQuestionCardInput,
} from '../../agents/utils/host-question';
import {
  hostResourceResultText,
  resourceCardKey,
  resourceVerdict,
} from '../../agents/utils/host-resource-card';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { literalAnswer } from '../../agents/utils/literal-answer';
import {
  type PendingQuestionSnapshot,
  QUESTION_ALREADY_STANDING,
} from '../../agents/utils/pending-question';
import { persistItemAndEmit } from '../../agents/utils/persist-item';
import { originFields } from '../../agents/utils/row-origin';
import {
  type AskedQuestions,
  hostQuestionOutcomeOf,
  sameQuestions,
  StandingQuestions,
} from '../../agents/utils/standing-questions';
import { storedQuestion } from '../../agents/utils/stored-question';
import {
  memberQuestionIds,
  type PendingMemberQuestion,
  readMemberQuestions,
  serializeMemberQuestions,
} from '../../agents/utils/team-member-questions';
import {
  type PendingTeamProjectCard,
  readTeamProjectCard,
  serializeTeamProjectCard,
  teamProjectCardId,
  teamProjectCardTool,
} from '../../agents/utils/team-project-card';
import type { CardPress } from '../../machines/services/home-cards.service';
import type { Run } from '../../runs/entity/run.entity';
import type { ItemKind } from '../../runs/runs.types';
import { readTeamSnapshot } from '../utils/team-snapshot';
import { StageWakeService } from './stage-wake.service';
import { TeamExecutorService } from './team-executor.service';

const LEAD_CARD_POSTED: { status: 'posted'; buttons: string } = {
  status: 'posted',
  buttons: 'Approve or Deny',
};

/**
 * The deferred cards of a team run — the LEAD's `propose_team` (for
 * `TeamProposalService`) and `save_project_instructions`, and any member's own
 * `ask_user_question` on a CLI that will not hold the call open — on the terms
 * `ChatService` keeps a chat's: the row is written in the asker's own flow,
 * the card stands in the registry until the user answers it, and the verdict
 * reaches the asker (for a lead card, whoever leads at the press) as a host
 * wake in its own conversation.
 */
@Injectable()
export class TeamCardsService implements OwnedCardHost, OnModuleInit {
  private readonly logger = new Logger(TeamCardsService.name);
  /** The project card being raised per run, claimed before the first await. */
  private readonly raising = new Map<
    string,
    { key: string; outcome: Promise<LeadCardRaised> }
  >();
  /** The member question being raised per run and member, claimed before the first await. */
  private readonly asking = new Map<
    string,
    {
      key: string;
      outcome: Promise<HostQuestionOutcome>;
      stopped?: () => boolean;
    }
  >();
  /** Each run's writes of `Run.pendingMemberQuestions`, one at a time. */
  private readonly memberQuestionWrites = new KeyedChain();
  /** Member cards whose answer is being carried out — never retired meanwhile. */
  private readonly answering = new Set<string>();
  /** Answers to standing member cards that no turn has been handed yet, by card id. */
  private readonly unheard = new Map<string, UnheardAnswer>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly seqs: ItemSeqAllocator,
    private readonly calls: ItemCallIndexService,
    private readonly bus: AgentEventBus,
    private readonly approvals: ApprovalRegistry,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly stageWakes: StageWakeService,
    private readonly changes: ProjectInstructionsChangeService,
    @Optional() private readonly pluginCards?: PluginProposalBroker,
    @Optional()
    private readonly questionAttachments?: QuestionAttachmentsService,
    @Optional() private readonly resourceWrites?: ResourceCardService,
    /** Absent (the positional specs): every run is this profile's. */
    @Optional() private readonly profiles?: ProfileIdentityService,
    /** The answers no agent has been handed yet. Optional for the positional specs. */
    @Optional() private readonly answerOutbox?: AnswerOutbox,
    @Optional() private readonly goalCards?: GoalCardsService,
    @Optional() private readonly threadInbox?: ThreadInboxService,
  ) {
    // Here, not in `onModuleInit`: `main.ts` puts a last launch's cards up before the hooks run.
    this.goalCards?.useHost('team', this);
  }

  onModuleInit(): void {
    this.executor.useLeadProjectCards((runId, change, origin) =>
      this.proposeProjectInstructions(runId, change, origin),
    );
    this.executor.useLeadPluginCards((runId, proposal, origin) =>
      this.proposePlugin(runId, proposal, origin),
    );
    this.executor.useLeadResourceCards((runId, card, origin) =>
      this.proposeResource(runId, card, origin),
    );
    this.executor.useMemberQuestionCards({
      ask: (
        runId,
        memberId,
        questions,
        title,
        onScreen,
        artifacts,
        origin,
        stopped,
        reply,
      ) =>
        this.askMember(
          runId,
          memberId,
          questions,
          title,
          onScreen,
          artifacts,
          origin,
          stopped,
          reply,
        ),
      standing: (runId, memberId, asked) =>
        this.standingOutcome(runId, memberId, asked),
      tell: (runId, memberId, requestId, said, handedOver) => {
        void this.tellMember(
          runId,
          memberId,
          requestId,
          said.status === 'answered',
          deferredAnswerMessage(
            said.status === 'answered',
            said.status === 'answered' ? said.answer : undefined,
          ),
          handedOver,
        );
      },
      retireForUserMessage: (runId) => this.retireMemberQuestions(runId),
      raisingQuestion: (runId) => this.raisingMemberQuestion(runId),
    });
  }

  async raiseOwnedCard(
    runId: string,
    requestId: string,
    card: DeferredCard,
    respond: DeferredCardResponder,
    origin?: RowOrigin,
  ): Promise<void> {
    if (await this.isArchived(runId)) {
      throw new ConflictException('RUN_ARCHIVED', 'this team run is archived');
    }
    const lead = await this.executor.currentLead(runId);
    await this.persist(runId, lead, 'approval_request', {
      id: requestId,
      ...(lead === null ? {} : { nodeId: lead }),
      toolName: card.toolName,
      input: card.input,
      ...originFields(origin),
    });
    this.track(runId, lead, requestId, card, respond);
  }

  async trackOwnedCard(
    runId: string,
    requestId: string,
    card: DeferredCard,
    respond: DeferredCardResponder,
  ): Promise<void> {
    this.track(
      runId,
      await this.executor.currentLead(runId),
      requestId,
      card,
      respond,
    );
  }

  private track(
    runId: string,
    memberId: string | null,
    requestId: string,
    card: DeferredCard,
    respond: (allow: boolean, answer?: string) => void | Promise<void>,
    origin: CardOrigin = 'geniro',
  ): void {
    this.approvals.track({
      runId,
      memberId: memberId ?? '',
      requestId,
      toolName: card.toolName,
      input: card.input,
      question: card.question ?? false,
      origin,
      deferred: true,
      standing: true,
      respond: (allow, answer) => respond(allow, answer) ?? true,
    });
    this.executor.announceAwaiting(runId);
  }

  /**
   * Retire one card as `unanswerable`, unless the transcript already closes
   * it — `ChatService.retireOwnedCard`'s rule.
   */
  async retireOwnedCard(
    runId: string,
    requestId: string,
    toolName: string,
    cause?: UnanswerableWire['cause'],
  ): Promise<void> {
    if (
      this.approvals.abandon(runId, requestId) === null &&
      (await this.closed(runId, requestId))
    ) {
      return;
    }
    await this.persist(runId, null, 'unanswerable', {
      id: requestId,
      toolName,
      ...(cause === undefined ? {} : { cause }),
    } satisfies UnanswerableWire);
    this.executor.announceAwaiting(runId);
  }

  isArchived(runId: string): Promise<boolean> {
    return this.chats.isArchived(runId);
  }

  recordOwnedCardVerdict(
    runId: string,
    requestId: string,
    allow: boolean,
    fields: Record<string, unknown>,
  ): Promise<void> {
    return this.writeVerdict(runId, requestId, allow, fields);
  }

  async deliverOwnedCardVerdict(
    runId: string,
    requestId: string,
    allow: boolean,
    message: string,
    answer?: string,
    outcome?: TeamProposalOutcome,
  ): Promise<void> {
    await this.writeVerdict(runId, requestId, allow, {
      ...(answer === undefined ? {} : { answer }),
      ...(outcome === undefined ? {} : { outcome }),
    });
    await this.wakeLead(
      runId,
      requestId,
      message,
      'Told the lead your answer on the card',
    );
  }

  /**
   * The lead's `save_project_instructions`: put the card up and answer at
   * once. One lead card standing per run — the same change adopts it,
   * another is refused — claimed synchronously, so two racing calls never
   * both draw one.
   */
  proposeProjectInstructions(
    runId: string,
    change: HostProjectInstructions,
    origin?: RowOrigin,
  ): Promise<HostProjectInstructionsOutcome> {
    return this.proposeLeadCard(runId, { kind: 'project', change }, origin);
  }

  /** The lead's `save_plugin`, on {@link proposeProjectInstructions}' terms. */
  proposePlugin(
    runId: string,
    proposal: HostPluginProposal,
    origin?: RowOrigin,
  ): Promise<HostPluginOutcome> {
    return this.proposeLeadCard(runId, { kind: 'plugin', proposal }, origin);
  }

  /** The lead's resource tools (`save_project`, `delete_team`, …), on {@link proposeProjectInstructions}' terms. */
  proposeResource(
    runId: string,
    card: HostResourceCard,
    origin?: RowOrigin,
  ): Promise<HostResourceOutcome> {
    return this.proposeLeadCard(runId, { kind: 'resource', card }, origin);
  }

  private proposeLeadCard(
    runId: string,
    card: LeadCardBody,
    origin: RowOrigin | undefined,
  ): Promise<LeadCardRaised> {
    const key = leadCardKey(card);
    const inFlight = this.raising.get(runId);
    if (inFlight !== undefined) {
      return inFlight.key === key
        ? inFlight.outcome
        : Promise.resolve({
            status: 'unavailable',
            reason: QUESTION_ALREADY_STANDING,
          });
    }
    const outcome = this.raiseLeadCard(runId, key, card, origin);
    this.raising.set(runId, { key, outcome });
    return outcome.finally(() => {
      if (this.raising.get(runId)?.outcome === outcome) {
        this.raising.delete(runId);
      }
    });
  }

  private async raiseLeadCard(
    runId: string,
    key: string,
    body: LeadCardBody,
    origin: RowOrigin | undefined,
  ): Promise<LeadCardRaised> {
    const em = this.em.fork();
    const standing = readTeamProjectCard(
      (await this.runDao.getById(runId, em))?.pendingTeamProjectCard ?? null,
    );
    if (standing !== null) {
      return leadCardKey(standing) === key
        ? LEAD_CARD_POSTED
        : { status: 'unavailable', reason: QUESTION_ALREADY_STANDING };
    }
    const card = { ...body, requestId: randomUUID() } as PendingTeamProjectCard;
    let raised = false;
    try {
      await this.raiseOwnedCard(
        runId,
        card.requestId,
        leadCard(card),
        this.leadResponder(runId, card),
        origin,
      );
      raised = true;
      // AFTER the row: a pointer written first would survive a failed write as
      // a card nothing ever drew.
      await this.runDao.setPendingTeamProjectCard(
        runId,
        serializeTeamProjectCard(card),
        em,
      );
      // Again after the column: an archive that read it before this write
      // would leave the card standing on an archived run.
      if (await this.isArchived(runId)) {
        throw new ConflictException(
          'RUN_ARCHIVED',
          'the team run was archived while the card was raised',
        );
      }
    } catch (error) {
      this.logger.error(
        `team run ${runId} could not put a ${leadCardNoun(card)} card on screen: ${error instanceof Error ? error.message : String(error)}`,
      );
      if (raised) {
        await this.undoRaise(runId, card);
      }
      return error instanceof ConflictException
        ? {
            status: 'unavailable',
            reason: 'this thread is archived, so the user cannot be asked',
          }
        : failedInside('the card could not be written');
    }
    return LEAD_CARD_POSTED;
  }

  private async undoRaise(
    runId: string,
    card: PendingTeamProjectCard,
  ): Promise<void> {
    try {
      await this.retireOwnedCard(
        runId,
        card.requestId,
        leadCard(card).toolName,
      );
      await this.runDao.setPendingTeamProjectCard(runId, null, this.em.fork());
    } catch (error) {
      this.logger.error(
        `team run ${runId} could not take back a ${leadCardNoun(card)} card: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private leadResponder(
    runId: string,
    card: PendingTeamProjectCard,
  ): DeferredCardResponder {
    return (allow, answer) => {
      void this.carryOutLeadVerdict(runId, card, allow, answer);
    };
  }

  /**
   * The user pressed the card. The column is cleared BEFORE the write, so a
   * crash between the two reads at the next boot as a card that expired,
   * never as a second write.
   */
  private async carryOutLeadVerdict(
    runId: string,
    card: PendingTeamProjectCard,
    allow: boolean,
    answer?: string,
  ): Promise<void> {
    let cleared = true;
    try {
      await this.runDao.setPendingTeamProjectCard(runId, null, this.em.fork());
    } catch (error) {
      cleared = false;
      this.logger.error(
        `team run ${runId} could not close a ${leadCardNoun(card)} card: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (card.kind === 'resource') {
      await this.carryOutResourceVerdict(runId, card, allow, cleared, answer);
      return;
    }
    let outcome: LeadCardOutcome = { status: 'declined' };
    if (allow && !cleared) {
      outcome = {
        status: 'stale',
        reason: 'the card could not be closed, so nothing was written',
      };
    } else if (allow) {
      try {
        outcome =
          card.kind === 'project'
            ? await this.changes.apply(card.change, {
                runId,
                requestId: card.requestId,
              })
            : await this.writePlugin(card.proposal, {
                runId,
                requestId: card.requestId,
              });
      } catch (error) {
        this.logger.error(
          `team run ${runId} could not write its ${leadCardNoun(card)}: ${error instanceof Error ? error.message : String(error)}`,
        );
        outcome = {
          status: 'stale',
          reason:
            card.kind === 'project'
              ? 'the instructions could not be written'
              : 'the plugin could not be written',
          failure: 'internal',
        };
      }
    }
    if (card.kind === 'project') {
      const projectOutcome = outcome as HostProjectInstructionsOutcome;
      await this.writeVerdict(
        runId,
        card.requestId,
        allow,
        projectInstructionsVerdict(projectOutcome),
      );
      await this.wakeLead(
        runId,
        card.requestId,
        hostProjectInstructionsResultText(projectOutcome, true),
        'Told the lead what became of the project instructions',
      );
      return;
    }
    const pluginOutcome = outcome as HostPluginOutcome;
    await this.writeVerdict(
      runId,
      card.requestId,
      allow,
      pluginVerdict(pluginOutcome),
    );
    await this.wakeLead(
      runId,
      card.requestId,
      hostPluginResultText(pluginOutcome),
      'Told the lead what became of the plugin',
    );
  }

  /** {@link carryOutLeadVerdict} for a resource card; the column is already cleared (or not). */
  private async carryOutResourceVerdict(
    runId: string,
    card: Extract<PendingTeamProjectCard, { kind: 'resource' }>,
    allow: boolean,
    cleared: boolean,
    answer: string | undefined,
  ): Promise<void> {
    let outcome: HostResourceOutcome = { status: 'declined' };
    if (allow && !cleared) {
      outcome = {
        status: 'not-saved',
        reason: 'the card could not be closed, so nothing was written',
      };
    } else if (allow) {
      outcome = (await this.resourceWrites?.write(card.card, {
        runId,
        requestId: card.requestId,
        ...(answer === undefined ? {} : { answer }),
      })) ?? { status: 'not-saved', reason: 'this daemon cannot write it' };
    }
    await this.writeVerdict(
      runId,
      card.requestId,
      allow,
      resourceVerdict(outcome),
    );
    await this.wakeLead(
      runId,
      card.requestId,
      hostResourceResultText(outcome, card.card),
      'Told the lead what became of the card',
    );
  }

  private writePlugin(
    proposal: HostPluginProposal,
    press: CardPress,
  ): Promise<HostPluginOutcome> {
    return (
      this.pluginCards?.write(proposal, press) ??
      Promise.resolve({
        status: 'stale',
        reason: 'this daemon cannot write plugins',
      })
    );
  }

  /**
   * Put every standing project card back in the registry at boot. A card the
   * transcript already closes loses its column; one whose change no longer
   * reads is closed. One run's failure never stops the rest.
   */
  async rehydrate(): Promise<void> {
    let runs: Awaited<ReturnType<RunDao['listRunsWithPendingTeamProjectCard']>>;
    try {
      runs = await this.ownedOf(
        await this.runDao.listRunsWithPendingTeamProjectCard(this.em.fork()),
      );
    } catch (error) {
      this.logger.error(
        `team project card rehydration failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }
    for (const run of runs) {
      try {
        await this.rehydrateRun(run.id, run.pendingTeamProjectCard);
      } catch (error) {
        this.logger.error(
          `team run ${run.id} project card rehydration failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    await this.rehydrateMemberQuestions();
  }

  private async rehydrateRun(
    runId: string,
    column: string | null,
  ): Promise<void> {
    const cardId = teamProjectCardId(column);
    const closed = cardId !== null && (await this.closed(runId, cardId));
    const card = readTeamProjectCard(column);
    if (cardId !== null && !closed && card === null) {
      await this.retireOwnedCard(runId, cardId, teamProjectCardTool(column));
    }
    if (card === null || closed) {
      await this.runDao.setPendingTeamProjectCard(runId, null, this.em.fork());
      return;
    }
    await this.trackOwnedCard(
      runId,
      card.requestId,
      leadCard(card),
      this.leadResponder(runId, card),
    );
  }

  /**
   * A member's own question on a CLI that will not hold the call open: put the
   * card up and answer at once. One at a time per member — the same question
   * adopts the card that stands, another is refused — claimed synchronously, so
   * two racing calls never both draw one. One Stop has reached is waited out:
   * it raises no card.
   *
   * `onScreen` is a card a holding CLI's turn ended on, already drawn: it is
   * kept under its own id beside any other, or retired here when it cannot be.
   */
  askMember(
    runId: string,
    memberId: string,
    questions: HostQuestion[],
    title: string | null,
    onScreen?: string,
    artifacts: readonly string[] = [],
    origin?: RowOrigin,
    stopped?: () => boolean,
    reply: string | null = null,
  ): Promise<HostQuestionOutcome> {
    const key = StandingQuestions.keyFor(title, questions);
    const claim = `${runId}::${memberId}::${onScreen ?? ''}`;
    const inFlight = this.asking.get(claim);
    if (inFlight?.stopped?.() === true) {
      return inFlight.outcome
        .catch(() => undefined)
        .then(() =>
          this.askMember(
            runId,
            memberId,
            questions,
            title,
            onScreen,
            artifacts,
            origin,
            stopped,
            reply,
          ),
        );
    }
    if (inFlight !== undefined) {
      return inFlight.key === key
        ? inFlight.outcome
        : Promise.resolve({
            status: 'unavailable',
            reason: QUESTION_ALREADY_STANDING,
          });
    }
    const outcome = this.raiseMemberQuestion(
      runId,
      memberId,
      questions,
      title,
      onScreen,
      artifacts,
      origin,
      stopped,
      reply,
    );
    this.asking.set(claim, { key, outcome, stopped });
    return outcome.finally(() => {
      if (this.asking.get(claim)?.outcome === outcome) {
        this.asking.delete(claim);
      }
    });
  }

  private async raiseMemberQuestion(
    runId: string,
    memberId: string,
    questions: HostQuestion[],
    title: string | null,
    onScreen: string | undefined,
    artifacts: readonly string[],
    origin: RowOrigin | undefined,
    stopped: (() => boolean) | undefined,
    reply: string | null,
  ): Promise<HostQuestionOutcome> {
    if (onScreen === undefined) {
      const same = await this.standingOutcome(runId, memberId, {
        title,
        questions,
      });
      if (same !== null) {
        return same;
      }
      if (
        (await this.memberQuestions(runId)).some(
          (entry) => entry.memberId === memberId,
        )
      ) {
        return { status: 'unavailable', reason: QUESTION_ALREADY_STANDING };
      }
    }
    const card: PendingQuestionSnapshot = {
      kind: 'question',
      requestId: onScreen ?? randomUUID(),
      title,
      questions,
    };
    let raised = onScreen !== undefined;
    try {
      if (await this.isArchived(runId)) {
        throw new ConflictException(
          'RUN_ARCHIVED',
          'this team run is archived',
        );
      }
      if (onScreen === undefined) {
        const attached = await this.questionAttachments?.cardFields(
          runId,
          hostCardQuestions(questions),
          artifacts,
        );
        const askedBack = await askedBackFields(
          this.itemDao,
          runId,
          memberId,
          questions,
          reply,
          reply === null ? null : await this.memberName(runId, memberId),
        );
        if (stopped?.() === true) {
          return ASKED_AFTER_STOP;
        }
        await this.persist(runId, memberId, 'approval_request', {
          id: card.requestId,
          nodeId: memberId,
          toolName: HOST_QUESTION_TOOL,
          input: hostQuestionCardInput(title, questions),
          questions: hostCardQuestions(questions),
          ...attached,
          ...cardOriginField('question'),
          ...askedBack,
          ...originFields(origin),
        });
        raised = true;
      }
      if (stopped?.() !== true) {
        this.trackMemberQuestion(runId, { memberId, card });
        await this.changeMemberQuestions(runId, (entries) => [
          ...entries,
          { memberId, card },
        ]);
      }
      if (stopped?.() === true) {
        await this.closeMemberQuestions(runId, [card.requestId], false);
        return ASKED_AFTER_STOP;
      }
      if (await this.isArchived(runId)) {
        throw new ConflictException(
          'RUN_ARCHIVED',
          'the team run was archived while the card was raised',
        );
      }
    } catch (error) {
      this.logger.error(
        `team run ${runId} could not put ${memberId}'s question on screen: ${error instanceof Error ? error.message : String(error)}`,
      );
      if (raised) {
        await this.closeMemberQuestions(runId, [card.requestId], false);
      }
      return error instanceof ConflictException
        ? {
            status: 'unavailable',
            reason: 'this thread is archived, so the user cannot be asked',
          }
        : failedInside('the question card could not be written');
    }
    return { status: 'posted' };
  }

  private async memberName(
    runId: string,
    memberId: string,
  ): Promise<string | null> {
    const run = await this.runDao.getById(runId, this.em.fork());
    return (
      readTeamSnapshot(run?.teamSnapshot ?? null)?.members.find(
        ({ id }) => id === memberId,
      )?.name ?? null
    );
  }

  /** {@link MemberQuestionCards.standing}. */
  private async standingOutcome(
    runId: string,
    memberId: string,
    asked: AskedQuestions,
  ): Promise<HostQuestionOutcome | null> {
    const stands = (await this.memberQuestions(runId)).some(
      (entry) =>
        entry.memberId === memberId && sameQuestions(entry.card, asked),
    );
    const heard = [...this.unheard.values()].find(
      (answer) =>
        answer.runId === runId &&
        answer.memberId === memberId &&
        sameQuestions(answer.asked, asked),
    );
    if (heard !== undefined) {
      heard.handOver();
      if (
        heard.outcome.status === 'answered' &&
        this.threadInbox?.returnEnded(runId, heard.outcome.answer) === true
      ) {
        return (await this.askMemberAgain(runId, memberId, heard.requestId))
          ? { status: 'posted' }
          : null;
      }
      return heard.outcome;
    }
    return stands ? { status: 'posted' } : null;
  }

  private trackMemberQuestion(
    runId: string,
    { memberId, card }: PendingMemberQuestion,
  ): void {
    this.track(
      runId,
      memberId,
      card.requestId,
      {
        toolName: HOST_QUESTION_TOOL,
        input: hostQuestionCardInput(card.title, card.questions),
        question: true,
      },
      (allow, answer) =>
        new Promise<void>((handedOver) => {
          this.answering.add(card.requestId);
          this.unheard.set(card.requestId, {
            requestId: card.requestId,
            runId,
            memberId,
            asked: card,
            outcome: hostQuestionOutcomeOf(allow, answer),
            handOver: () => {
              this.unheard.delete(card.requestId);
              void this.answerOutbox?.handedOver(runId, [card.requestId]);
              handedOver();
            },
          });
          void this.answerMemberQuestion(
            runId,
            memberId,
            card.requestId,
            allow,
            answer,
            handedOver,
          ).finally(() => this.answering.delete(card.requestId));
        }),
      'question',
    );
  }

  /**
   * The user answered a member's card. It leaves the column BEFORE the answer
   * goes out, so a crash between the two reads at the next boot as a card
   * that expired, never as an answer sent twice.
   */
  private async answerMemberQuestion(
    runId: string,
    memberId: string,
    requestId: string,
    allow: boolean,
    answer: string | undefined,
    handedOver: () => void,
  ): Promise<void> {
    const message = deferredAnswerMessage(allow, answer);
    if (allow) {
      await this.answerOutbox?.accept(runId, requestId, message, memberId);
    }
    try {
      await this.changeMemberQuestions(runId, (entries) =>
        entries.filter((entry) => entry.card.requestId !== requestId),
      );
    } catch (error) {
      this.logger.error(
        `team run ${runId} could not close ${memberId}'s question card: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    await this.writeVerdict(
      runId,
      requestId,
      allow,
      allow && answer !== undefined ? { answer } : {},
      memberId,
    );
    if (!this.unheard.has(requestId)) {
      return;
    }
    await this.tellMember(
      runId,
      memberId,
      requestId,
      allow,
      message,
      () => {
        this.unheard.delete(requestId);
        handedOver();
      },
      () => !this.unheard.has(requestId),
    );
  }

  /**
   * Wake the member with an answer; it leaves the outbox once the wake has
   * started, or is shown as not sent when none can. A dismissal no turn takes
   * is owed to the member's next one.
   */
  private async tellMember(
    runId: string,
    memberId: string,
    requestId: string,
    answered: boolean,
    message: string,
    handedOver?: () => void,
    withdrawn?: () => boolean,
  ): Promise<void> {
    const settled = (): void => {
      void this.answerOutbox?.handedOver(runId, [requestId]);
      handedOver?.();
    };
    const hasEnded = (): boolean =>
      answered && this.threadInbox?.returnEnded(runId, message) === true;
    if (hasEnded() && (await this.askMemberAgain(runId, memberId, requestId))) {
      settled();
      return;
    }
    let isAskedAgain = false;
    // Read when the wake is about to go out, which a working member puts off.
    const isVoid = (): boolean => {
      if (isAskedAgain || withdrawn?.() === true) {
        return true;
      }
      if (!hasEnded()) {
        return false;
      }
      isAskedAgain = true;
      void this.askMemberAgain(runId, memberId, requestId).then(
        async (asked) => {
          if (!asked) {
            await this.answerOutbox?.notSent(runId, [requestId]);
          }
          settled();
        },
      );
      return true;
    };
    return this.wakeLead(
      runId,
      requestId,
      literalAnswer(message).text,
      'Starting the agent to give it your answer',
      memberId,
      settled,
      isVoid,
      answered,
    );
  }

  /** Boot: a question the last launch was giving back is the user's again when that is over. */
  async askAgainLeftOver(
    runId: string,
    {
      cardId,
      text,
      memberId,
    }: { cardId: string; text: string; memberId?: string },
  ): Promise<boolean> {
    return (
      memberId !== undefined &&
      this.threadInbox?.returnEnded(runId, text) === true &&
      (await this.askMemberAgain(runId, memberId, cardId))
    );
  }

  /** Put the question of a card that reads as answered on a new one; false when it cannot be. */
  private async askMemberAgain(
    runId: string,
    memberId: string,
    cardId: string,
  ): Promise<boolean> {
    try {
      const question = await storedQuestion(
        this.itemDao,
        runId,
        cardId,
        this.em.fork(),
      );
      if (question === null || (await this.isArchived(runId))) {
        return false;
      }
      const { asked, payload } = question;
      const requestId = randomUUID();
      const card: PendingQuestionSnapshot = {
        kind: 'question',
        requestId,
        ...asked,
      };
      await this.persist(runId, memberId, 'approval_request', {
        ...payload,
        id: requestId,
      });
      this.trackMemberQuestion(runId, { memberId, card });
      await this.changeMemberQuestions(runId, (entries) => [
        ...entries,
        { memberId, card },
      ]);
      return true;
    } catch (error) {
      this.logger.error(
        `team run ${runId} could not put ${memberId}'s question again: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /**
   * The user wrote to the run instead of answering: every standing member
   * question is closed. Its registry entries go at once, before the message
   * starts a turn a press could otherwise still answer into.
   */
  retireMemberQuestions(runId: string): Promise<void> {
    const open = this.approvals
      .listByRun(runId)
      .filter(
        (entry) =>
          entry.toolName === HOST_QUESTION_TOOL && entry.deferred === true,
      );
    for (const entry of open) {
      this.approvals.abandon(runId, entry.requestId);
    }
    return this.closeMemberQuestions(
      runId,
      open.map((entry) => entry.requestId),
      true,
    ).catch((error: unknown) => {
      this.logger.error(
        `team run ${runId} could not retire its members' questions: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  raisingMemberQuestion(runId: string): boolean {
    return [...this.asking.keys()].some((claim) =>
      claim.startsWith(`${runId}::`),
    );
  }

  /** Close `requestIds` — and, with `everyListed`, every card the column still names. */
  private async closeMemberQuestions(
    runId: string,
    requestIds: readonly string[],
    everyListed: boolean,
  ): Promise<void> {
    const listed = everyListed
      ? memberQuestionIds(
          (await this.runDao.getById(runId, this.em.fork()))
            ?.pendingMemberQuestions ?? null,
        )
      : [];
    await this.changeMemberQuestions(runId, (entries) =>
      entries.filter(
        (entry) =>
          this.answering.has(entry.card.requestId) ||
          (!requestIds.includes(entry.card.requestId) &&
            !listed.includes(entry.card.requestId)),
      ),
    );
    for (const requestId of new Set([...requestIds, ...listed])) {
      if (!this.answering.has(requestId)) {
        await this.retireOwnedCard(runId, requestId, HOST_QUESTION_TOOL);
      }
    }
  }

  /** A copied run's cards are not put back: nothing could answer them. */
  private async ownedOf<T extends Pick<Run, 'id' | 'profileId'>>(
    runs: T[],
  ): Promise<T[]> {
    return this.profiles ? await this.profiles.ownedOf(runs) : runs;
  }

  private async rehydrateMemberQuestions(): Promise<void> {
    let runs: Awaited<ReturnType<RunDao['listRunsWithPendingMemberQuestions']>>;
    try {
      runs = await this.ownedOf(
        await this.runDao.listRunsWithPendingMemberQuestions(this.em.fork()),
      );
    } catch (error) {
      this.logger.error(
        `team member question rehydration failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }
    for (const run of runs) {
      try {
        const standing: PendingMemberQuestion[] = [];
        for (const entry of readMemberQuestions(run.pendingMemberQuestions)) {
          if (!(await this.closed(run.id, entry.card.requestId))) {
            standing.push(entry);
          }
        }
        const kept = standing.map((entry) => entry.card.requestId);
        for (const requestId of memberQuestionIds(run.pendingMemberQuestions)) {
          if (!kept.includes(requestId)) {
            await this.retireOwnedCard(run.id, requestId, HOST_QUESTION_TOOL);
          }
        }
        await this.runDao.setPendingMemberQuestions(
          run.id,
          serializeMemberQuestions(standing),
          this.em.fork(),
        );
        for (const entry of standing) {
          this.trackMemberQuestion(run.id, entry);
        }
      } catch (error) {
        this.logger.error(
          `team run ${run.id} member question rehydration failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private async memberQuestions(
    runId: string,
  ): Promise<PendingMemberQuestion[]> {
    return readMemberQuestions(
      (await this.runDao.getById(runId, this.em.fork()))
        ?.pendingMemberQuestions ?? null,
    );
  }

  /** Rewrite the run's member questions, one write at a time per run. */
  private changeMemberQuestions(
    runId: string,
    change: (entries: PendingMemberQuestion[]) => PendingMemberQuestion[],
  ): Promise<void> {
    return this.memberQuestionWrites.run(runId, async () => {
      const em = this.em.fork();
      await this.runDao.setPendingMemberQuestions(
        runId,
        serializeMemberQuestions(change(await this.memberQuestions(runId))),
        em,
      );
    });
  }

  private async closed(runId: string, requestId: string): Promise<boolean> {
    return (
      (
        await this.itemDao.rowsByPayloadId(
          runId,
          ['approval_verdict', 'unanswerable'],
          [requestId],
          undefined,
          this.em.fork(),
        )
      ).length > 0
    );
  }

  /** The verdict row, written even when the wake cannot go: it is the record of what the user chose. */
  private async writeVerdict(
    runId: string,
    requestId: string,
    allow: boolean,
    extra: Record<string, unknown>,
    asker?: string,
  ): Promise<void> {
    try {
      const lead = asker ?? (await this.executor.currentLead(runId));
      await this.persist(runId, lead, 'approval_verdict', {
        id: requestId,
        ...(lead === null ? {} : { nodeId: lead }),
        allow,
        ...extra,
      });
    } catch (error) {
      this.logger.error(
        `team run ${runId} card verdict write failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.executor.announceAwaiting(runId);
  }

  private async wakeLead(
    runId: string,
    requestId: string,
    prompt: string,
    rowMessage: string,
    asker?: string,
    onStarted?: () => void,
    withdrawn?: () => boolean,
    shownWhenDropped = false,
  ): Promise<void> {
    const notSent = async (reason?: string): Promise<void> => {
      await this.answerOutbox?.notSent(runId, [requestId], reason);
      onStarted?.();
    };
    const started: [
      (() => boolean)?,
      (() => void)?,
      ((reason?: string) => void)?,
    ] = onStarted === undefined ? [] : [withdrawn, onStarted];
    if (shownWhenDropped) {
      started[2] = (reason) => void notSent(reason);
    }
    try {
      await this.stageWakes.wakeLead(
        runId,
        asker ?? (await this.executor.currentLead(runId)),
        `card:${runId}:${requestId}`,
        prompt,
        rowMessage,
        ...started,
      );
    } catch (error) {
      this.logger.error(
        `team run ${runId} could not tell the lead the card's verdict: ${error instanceof Error ? error.message : String(error)}`,
      );
      await notSent(error instanceof Error ? error.message : String(error));
    }
  }

  private persist(
    runId: string,
    memberId: string | null,
    kind: ItemKind,
    payload: Record<string, unknown>,
  ): Promise<unknown> {
    return this.seqs.reserve(runId).then((seq) =>
      persistItemAndEmit(
        {
          itemDao: this.itemDao,
          bus: this.bus,
          calls: this.calls,
          seqs: this.seqs,
        },
        this.em.fork(),
        {
          runId,
          memberId,
          seq,
          kind,
          role: null,
          payload: this.approvals.verdictRow(runId, kind, payload),
        },
      ),
    );
  }
}

/** The user's answer to a member's standing card, until a turn of the member is handed it. */
interface UnheardAnswer {
  requestId: string;
  runId: string;
  memberId: string;
  asked: AskedQuestions;
  outcome: HostQuestionOutcome;
  /** An ask took it: nothing wakes the member with it any more. */
  handOver: () => void;
}

/** A lead card's body before it has an id. */
type LeadCardBody =
  | { kind: 'project'; change: HostProjectInstructions }
  | { kind: 'plugin'; proposal: HostPluginProposal }
  | { kind: 'resource'; card: HostResourceCard };

type LeadCardOutcome = HostProjectInstructionsOutcome | HostPluginOutcome;

/** What raising a lead card answers at once: it is on screen, or why not. */
type LeadCardRaised =
  | { status: 'posted'; buttons: string }
  | { status: 'unavailable'; reason: string };

function leadCardKey(card: LeadCardBody): string {
  switch (card.kind) {
    case 'project':
      return projectInstructionsCardKey(card.change);
    case 'plugin':
      return pluginCardKey(card.proposal);
    case 'resource':
      return resourceCardKey(card.card);
  }
}

function leadCardNoun(card: LeadCardBody): string {
  switch (card.kind) {
    case 'project':
      return 'project-instructions';
    case 'plugin':
      return 'plugin';
    case 'resource':
      return card.card.toolName;
  }
}

function leadCard(card: LeadCardBody): DeferredCard {
  switch (card.kind) {
    case 'project':
      return {
        toolName: HOST_PROJECT_INSTRUCTIONS_TOOL,
        input: projectInstructionsCardInput(card.change),
      };
    case 'plugin':
      return {
        toolName: HOST_PLUGIN_TOOL,
        input: pluginCardInput(card.proposal),
      };
    case 'resource':
      return { toolName: card.card.toolName, input: card.card.input };
  }
}
