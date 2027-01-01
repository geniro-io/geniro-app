import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { cameViaRemote } from '../../../auth/remote-marker';
import type { LibraryPlace } from '../../agent-library/agent-library.types';
import type {
  ActionPressWire,
  ChangeChatsWire,
  ItemWire,
  ReviewSendWire,
  RunWire,
  SurfaceWire,
  SystemChatLookupWire,
  TeamAnalysesWire,
  ThreadAnalysisWire,
} from '../../agents/chat.types';
import {
  ActionPressDto,
  AnalyzeTeamDto,
  CancelledDto,
  ChangeChatsDto,
  DeleteRunQueryDto,
  ItemDto,
  ListChatsQueryDto,
  PressActionDto,
  PressSurfaceDto,
  RetriedDto,
  RetryChatDto,
  ReviewSendDto,
  RunDto,
  SendMessageDto,
  SendReviewDto,
  SurfaceDto,
  SystemChatLookupDto,
  TeamAnalysesDto,
  ThreadAnalysisDto,
  TrustFolderDto,
} from '../../agents/dto/chat.dto';
import { PullRequestNewsService } from '../../agents/services/pull-request-news.service';
import { runListPageOf } from '../../agents/utils/run-list-page';
import { typedAtOf } from '../../agents/utils/typed-words';
import type { KnowledgeRenamed } from '../../projects/projects.types';
import { ProjectCliProfilesDto } from '../dto/project-cli-profiles.dto';
import {
  AnalysisJudgeCheckDto,
  AnalysisJudgeQueryDto,
  AnalysisRunsCountDto,
  AnalysisRunsQueryDto,
  CreateBasedTeamDto,
  CreateTeamDto,
  CreateTeamOfAgentsDto,
  DeleteTeamQueryDto,
  FreshSessionBasesDto,
  InstructionSizesDto,
  MeasureFreshSessionBasesDto,
  MeasureInstructionSizesDto,
  MemberHealthDto,
  MoveTeamRunStageDto,
  NodeStateDto,
  PlaceTeamDto,
  ResetWakesCancelledDto,
  RunTeamDto,
  RunTeamSnapshotDto,
  SaveTeamChangesDto,
  SaveTeamDefinitionDto,
  SaveTeamDto,
  SetPoolMemberResultDto,
  SetRunMemberApprovalDto,
  SetRunMemberApprovalResultDto,
  SetRunMemberAutoCompactDto,
  SetRunMemberAutoCompactResultDto,
  SetRunMemberConnectionsDto,
  SetRunMemberSettingsDto,
  SetRunMemberSettingsResultDto,
  SetTeamRunPoolMemberDto,
  StageMoveResultDto,
  StalledCallSettledDto,
  StartTeamChatDto,
  TeamAvatarDataDto,
  TeamAvatarIdDto,
  TeamChatsDiscardedDto,
  TeamDeletedDto,
  TeamFileDto,
  TeamHealthDto,
  TeamHealthQueryDto,
  TeamLoggedChangesDto,
  TeamPlacesDto,
  TeamRemovedDto,
  TeamSummaryDto,
  UnreadableTeamDto,
  UploadTeamAvatarDto,
} from '../dto/teams.dto';
import { AnalysisJudgeService } from '../services/analysis-judge.service';
import { AvatarStoreService } from '../services/avatar-store.service';
import { FreshSessionBaseService } from '../services/fresh-session-base.service';
import { InstructionSizesService } from '../services/instruction-sizes.service';
import { RunMemberSettingsService } from '../services/run-member-settings.service';
import { RunTeamService } from '../services/run-team.service';
import { StageWakeService } from '../services/stage-wake.service';
import { TeamActionsService } from '../services/team-actions.service';
import { TeamAnalysisService } from '../services/team-analysis.service';
import { TeamChatService } from '../services/team-chat.service';
import { TeamExecutorService } from '../services/team-executor.service';
import { TeamHealthService } from '../services/team-health.service';
import { TeamLibraryService } from '../services/team-library.service';
import { TeamOverlayService } from '../services/team-overlay.service';
import { TeamReviewService } from '../services/team-review.service';
import { TeamStoreService } from '../services/team-store.service';
import type {
  AnalysisJudgeCheckWire,
  AnalysisRunsCountWire,
  FreshSessionBasesWire,
  InstructionSizesWire,
  MemberHealth,
  NodeStateWire,
  ProjectCliProfiles,
  ResetWakesCancelled,
  RunTeamSnapshotWire,
  SetPoolMemberResult,
  SetRunMemberApprovalResult,
  SetRunMemberAutoCompactResult,
  SetRunMemberSettingsResult,
  StageMoveResultWire,
  TeamHealth,
  TeamLoggedChanges,
  TeamSummary,
  TeamWire,
  UnreadableTeam,
} from '../teams.types';

/**
 * Loopback team REST surface (token-gated by the global
 * LoopbackTokenGuard): library CRUD over the `*.team.yaml` files plus the
 * run endpoints that hand a team to the executor. The static `runs`
 * routes are declared before the `:slug` routes so Nest never captures "runs"
 * as a slug. Run transcripts replay over the existing
 * `GET /v1/chats/:runId/items` history read (items are run-scoped, not
 * team-scoped) and stream over `/ws`.
 */
@Controller('v1/teams')
@ApiTags('teams')
@ApiBearerAuth()
export class TeamsController {
  constructor(
    private readonly store: TeamStoreService,
    private readonly executor: TeamExecutorService,
    private readonly teamChats: TeamChatService,
    private readonly actions: TeamActionsService,
    private readonly instructionSizes: InstructionSizesService,
    private readonly teamAnalyses: TeamAnalysisService,
    private readonly analysisJudge: AnalysisJudgeService,
    private readonly stageWakes: StageWakeService,
    private readonly avatars: AvatarStoreService,
    private readonly health: TeamHealthService,
    private readonly overlays: TeamOverlayService,
    private readonly library: TeamLibraryService,
    private readonly freshSessionBases: FreshSessionBaseService,
    private readonly reviews: TeamReviewService,
    private readonly pullRequestNews: PullRequestNewsService,
    private readonly memberSettings: RunMemberSettingsService,
    private readonly runTeams: RunTeamService,
  ) {}

  /**
   * `ListChatsQueryDto` rather than a query type of this module's own: the
   * scope is ONE vocabulary — the sidebar lists chats and team runs
   * together and sends both halves the same answer — and a second spelling of
   * it is how the two would come to disagree about what `all` means.
   */
  @Get('runs')
  @ApiOperation({ operationId: 'listTeamRuns' })
  @ZodResponse({ status: 200, type: [RunDto] })
  listRuns(@Query() query: ListChatsQueryDto): Promise<RunWire[]> {
    return this.executor.listRuns(
      query.scope ?? 'active',
      runListPageOf(query),
    );
  }

  @Get('runs/:runId/nodes')
  @ApiOperation({ operationId: 'listTeamRunNodes' })
  @ZodResponse({ status: 200, type: [NodeStateDto] })
  getRunNodes(@Param('runId') runId: string): Promise<NodeStateWire[]> {
    return this.executor.getNodeStates(runId);
  }

  /**
   * Run a member's own conversation on one pool member of its agent pool and
   * pin it there — at once while it is idle, from its next turn while a turn
   * of it runs.
   */
  @Put('runs/:runId/members/:memberId/pool-member')
  @ApiOperation({ operationId: 'setTeamRunPoolMember' })
  @ZodResponse({ status: 200, type: SetPoolMemberResultDto })
  setPoolMember(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Body() dto: SetTeamRunPoolMemberDto,
  ): Promise<SetPoolMemberResult> {
    return this.executor.setOwnPoolMember(runId, memberId, dto.member);
  }

  /**
   * Run one member on another CLI, model, effort or profile for this run only,
   * from its next turn — the lead included. Another profile of the same CLI
   * carries its session over where the CLI can; another CLI starts a new
   * session from the transcript.
   */
  @Put('runs/:runId/members/:memberId/settings')
  @ApiOperation({ operationId: 'setTeamRunMemberSettings' })
  @ZodResponse({ status: 200, type: SetRunMemberSettingsResultDto })
  setMemberSettings(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Body() dto: SetRunMemberSettingsDto,
  ): Promise<SetRunMemberSettingsResult> {
    return this.memberSettings.change(runId, memberId, dto);
  }

  /**
   * Set the connection switches of one member of this run alone, from its next
   * turn: for a team kept nowhere else. A member of a saved team or a saved
   * agent has its switches there, which every open chat of it follows.
   */
  @Put('runs/:runId/members/:memberId/connections')
  @HttpCode(204)
  @ApiOperation({ operationId: 'setTeamRunMemberConnections' })
  @ApiNoContentResponse()
  setMemberConnections(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Body() dto: SetRunMemberConnectionsDto,
  ): Promise<void> {
    return this.runTeams.setConnections(runId, memberId, dto);
  }

  /**
   * Set one member's auto-compact threshold for this run only, on every slot
   * of its agent pool, from its next turn. The session and the pool slot stay.
   */
  @Put('runs/:runId/members/:memberId/auto-compact')
  @ApiOperation({ operationId: 'setTeamRunMemberAutoCompact' })
  @ZodResponse({ status: 200, type: SetRunMemberAutoCompactResultDto })
  setMemberAutoCompact(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Body() dto: SetRunMemberAutoCompactDto,
  ): Promise<SetRunMemberAutoCompactResult> {
    return this.memberSettings.changeAutoCompact(runId, memberId, dto);
  }

  /**
   * Whether the agent leading a chat asks first, for this chat only, from its
   * next turn. Refused for a saved team, whose members keep their own.
   */
  @Put('runs/:runId/members/:memberId/approval')
  @ApiOperation({ operationId: 'setTeamRunMemberApproval' })
  @ZodResponse({ status: 200, type: SetRunMemberApprovalResultDto })
  setMemberApproval(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Body() dto: SetRunMemberApprovalDto,
  ): Promise<SetRunMemberApprovalResult> {
    return this.memberSettings.changeApproval(runId, memberId, dto);
  }

  /**
   * The team THIS run runs — the copy it keeps, never the library's current
   * one, so editing a team changes no run already made from it. A run made
   * before runs kept a copy takes one on this first read.
   */
  @Get('runs/:runId/team')
  @ApiOperation({ operationId: 'getTeamRunSnapshot' })
  @ZodResponse({ status: 200, type: RunTeamSnapshotDto })
  getRunTeam(@Param('runId') runId: string): Promise<RunTeamSnapshotWire> {
    return this.memberSettings.teamOfRun(runId);
  }

  @Post('runs/:runId/cancel')
  @ApiOperation({ operationId: 'cancelTeamRun' })
  @ZodResponse({ status: 200, type: CancelledDto })
  cancelRun(@Param('runId') runId: string): Promise<{ cancelled: boolean }> {
    return this.executor.cancel(runId);
  }

  /**
   * Call off the continues geniro promised this run at a usage-limit reset —
   * the user would rather pick the team up themselves.
   */
  @Post('runs/:runId/reset-wakes/cancel')
  @ApiOperation({ operationId: 'cancelTeamRunResetWakes' })
  @ZodResponse({ status: 200, type: ResetWakesCancelledDto })
  cancelResetWakes(
    @Param('runId') runId: string,
  ): Promise<ResetWakesCancelled> {
    return this.executor.cancelResetWakes(runId);
  }

  /**
   * A follow-up message for a team run — it goes to the agents the run's
   * trigger feeds, as though the trigger had fired again with this text.
   * Answers with the persisted message row, like the chat route's twin.
   */
  @Post('runs/:runId/messages')
  @ApiOperation({ operationId: 'sendTeamRunMessage' })
  @ZodResponse({ status: 201, type: ItemDto })
  sendMessage(
    @Param('runId') runId: string,
    @Body() dto: SendMessageDto,
  ): Promise<ItemWire> {
    return this.executor.sendMessage(
      runId,
      dto.text,
      dto.images,
      dto.clientMessageId,
      dto.backgroundWork,
      undefined,
      undefined,
      dto.pressTrace,
      dto.waitForAnswer === true,
      dto.resends,
      true,
      undefined,
      typedAtOf(dto.pressTrace),
    );
  }

  @Post('runs/:runId/stages')
  @ApiOperation({ operationId: 'moveTeamRunStage' })
  @ZodResponse({ status: 201, type: StageMoveResultDto })
  async moveStage(
    @Param('runId') runId: string,
    @Body() dto: MoveTeamRunStageDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<StageMoveResultWire> {
    const moved = await this.stageWakes.userMove(
      runId,
      {
        action: dto.action,
        stage: dto.stage,
        ...(dto.next !== undefined ? { next: dto.next } : {}),
        text: dto.text,
      },
      cameViaRemote(headers) ? 'remote' : 'desktop',
      dto.expectedRev,
    );
    await this.pullRequestNews.personActed(runId);
    return moved;
  }

  /**
   * A press of an agent's button in a team run: a message action goes to
   * the agents the run's trigger feeds, prefixed with who published it when
   * that was another agent. Refusals are the chat route's twin, the run's own
   * `RUN_BUSY` included, after which the same press may be repeated.
   */
  @Post('runs/:runId/actions/:seq/press')
  @ApiOperation({ operationId: 'pressTeamAction' })
  @ApiParam({ name: 'seq', type: Number })
  @ZodResponse({ status: 201, type: ActionPressDto })
  pressAction(
    @Param('runId') runId: string,
    @Param('seq', ParseIntPipe) seq: number,
    @Body() dto: PressActionDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<ActionPressWire> {
    return this.actions.press(
      runId,
      seq,
      dto.clientMessageId,
      cameViaRemote(headers) ? 'remote' : 'desktop',
    );
  }

  /** A card button in a team run: into the call that drew the card while it runs, else to the lead. */
  @Post('runs/:runId/surfaces/:surfaceId/press')
  @ApiOperation({ operationId: 'pressTeamSurface' })
  @ZodResponse({ status: 201, type: SurfaceDto })
  pressSurface(
    @Param('runId') runId: string,
    @Param('surfaceId') surfaceId: string,
    @Body() dto: PressSurfaceDto,
  ): Promise<SurfaceWire> {
    return this.actions.pressSurface(runId, surfaceId, dto);
  }

  /** The review screen's send in a team run: every draft as one message to the lead. */
  @Post('runs/:runId/review-comments/send')
  @ApiOperation({ operationId: 'sendTeamReview' })
  @ZodResponse({ status: 201, type: ReviewSendDto })
  sendReview(
    @Param('runId') runId: string,
    @Body() dto: SendReviewDto,
  ): Promise<ReviewSendWire> {
    return this.reviews.send(runId, {
      clientMessageId: dto.clientMessageId,
      note: dto.note ?? null,
      outdated: dto.outdated,
      moved: dto.moved,
    });
  }

  /** Takes an agent's button off a team run; no agent is told. */
  @Post('runs/:runId/actions/:seq/dismiss')
  @ApiOperation({ operationId: 'dismissTeamAction' })
  @ApiParam({ name: 'seq', type: Number })
  @ZodResponse({ status: 201, type: ActionPressDto })
  dismissAction(
    @Param('runId') runId: string,
    @Param('seq', ParseIntPipe) seq: number,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<ActionPressWire> {
    return this.actions.dismiss(
      runId,
      seq,
      cameViaRemote(headers) ? 'remote' : 'desktop',
    );
  }

  /**
   * A message straight to the callee of one RUNNING call, past its caller.
   * 409 `CALL_NOT_RUNNING` once the call has settled or the member is not its
   * callee, `CALL_MESSAGE_REFUSED` when the callee's CLI cannot take a message
   * mid-turn.
   */
  @Post('runs/:runId/nodes/:memberId/calls/:callId/messages')
  @ApiOperation({ operationId: 'sendTeamCallMessage' })
  @ZodResponse({ status: 201, type: ItemDto })
  async sendCallMessage(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Param('callId') callId: string,
    @Body() dto: SendMessageDto,
  ): Promise<ItemWire> {
    const sent = await this.executor.sendCallMessage(
      runId,
      memberId,
      callId,
      dto.text,
      dto.images,
      dto.clientMessageId,
      undefined,
      dto.resends,
    );
    await this.pullRequestNews.personActed(runId);
    return sent;
  }

  /**
   * Go on with a call whose callee has gone quiet: its process is closed and
   * the same conversation continues in the same call. 409 `CALL_NOT_RUNNING`
   * once the call has settled, `CALL_NOT_STALLED` when it is working again.
   */
  @Post('runs/:runId/nodes/:memberId/calls/:callId/resume')
  @ApiOperation({ operationId: 'resumeStalledTeamCall' })
  @ZodResponse({ status: 201, type: StalledCallSettledDto })
  async resumeStalledCall(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Param('callId') callId: string,
  ): Promise<{ callId: string }> {
    await this.executor.settleStalledCall(runId, memberId, callId, 'resume');
    await this.pullRequestNews.personActed(runId);
    return { callId };
  }

  /**
   * Retry in a chat an agent leads: what its failed turn was sent goes out
   * again. Refused like `retryChat`; a saved team's run is never retried.
   */
  @Post('runs/:runId/retry')
  @ApiOperation({ operationId: 'retryAgentChat' })
  @ZodResponse({ status: 200, type: RetriedDto })
  async retryAgentChat(
    @Param('runId') runId: string,
    @Body() dto: RetryChatDto,
  ): Promise<{ retried: boolean }> {
    await this.executor.retryLead(runId, dto.seq ?? null);
    return { retried: true };
  }

  /**
   * The user's consent to the one folder the lead's failed row says its agent
   * CLI refused: the message that turn was answering starts one more pass with
   * that folder trusted. Refused like `trustChatFolder`.
   */
  @Post('runs/:runId/trust-folder')
  @ApiOperation({ operationId: 'trustTeamRunFolder' })
  @ZodResponse({ status: 200, type: RetriedDto })
  async trustRunFolder(
    @Param('runId') runId: string,
    @Body() dto: TrustFolderDto,
  ): Promise<{ retried: boolean }> {
    await this.executor.trustFolder(runId, dto.seq);
    return { retried: true };
  }

  /**
   * The same consent for a failed call: the call is made again, once, with the
   * folder its callee's CLI refused trusted.
   */
  @Post('runs/:runId/nodes/:memberId/calls/:callId/trust-folder')
  @ApiOperation({ operationId: 'trustTeamCallFolder' })
  @ZodResponse({ status: 200, type: RetriedDto })
  async trustCallFolder(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Param('callId') callId: string,
  ): Promise<{ retried: boolean }> {
    await this.executor.trustCallFolder(runId, memberId, callId);
    await this.pullRequestNews.personActed(runId);
    return { retried: true };
  }

  /** Stop a running call, working or gone quiet, and tell its caller. 409 `CALL_NOT_RUNNING` once it has settled. */
  @Post('runs/:runId/nodes/:memberId/calls/:callId/stop')
  @ApiOperation({ operationId: 'stopStalledTeamCall' })
  @ZodResponse({ status: 201, type: StalledCallSettledDto })
  async stopStalledCall(
    @Param('runId') runId: string,
    @Param('memberId') memberId: string,
    @Param('callId') callId: string,
  ): Promise<{ callId: string }> {
    await this.executor.settleStalledCall(runId, memberId, callId, 'stop');
    await this.pullRequestNews.personActed(runId);
    return { callId };
  }

  /**
   * Destructive and irreversible — the team-run half of the chats
   * sidebar's delete (its chat rows go to `DELETE /v1/chats/:runId`). The
   * LIBRARY team is untouched: this deletes one run's history, not the
   * team it ran.
   */
  @Delete('runs/:runId')
  @ApiOperation({ operationId: 'deleteTeamRun' })
  @ZodResponse({ status: 200, type: TeamDeletedDto })
  deleteRun(
    @Param('runId') runId: string,
    @Query() _query: DeleteRunQueryDto,
  ): Promise<{ deleted: boolean }> {
    return this.executor.deleteRun(runId);
  }

  @Get()
  @ApiOperation({ operationId: 'listTeams' })
  @ZodResponse({ status: 200, type: [TeamSummaryDto] })
  list(): Promise<TeamSummary[]> {
    return this.overlays.list();
  }

  /** The library files `listTeams` leaves out, each with why it does not load. */
  @Get('unreadable')
  @ApiOperation({ operationId: 'listUnreadableTeams' })
  @ZodResponse({ status: 200, type: [UnreadableTeamDto] })
  listUnreadable(): Promise<UnreadableTeam[]> {
    return this.store.listUnreadable();
  }

  @Post()
  @ApiOperation({ operationId: 'createTeam' })
  @ZodResponse({ status: 201, type: TeamFileDto })
  create(@Body() dto: CreateTeamDto): Promise<TeamWire> {
    return this.store.create(dto.team, dto.slug);
  }

  /** A team put together from agents the library already holds. */
  @Post('of-agents')
  @ApiOperation({ operationId: 'createTeamOfAgents' })
  @ZodResponse({ status: 201, type: TeamFileDto })
  createOfAgents(@Body() dto: CreateTeamOfAgentsDto): Promise<TeamWire> {
    return this.library.createOf(dto.definition);
  }

  @Post('instruction-sizes')
  @ApiOperation({ operationId: 'measureInstructionSizes' })
  @ZodResponse({ status: 200, type: InstructionSizesDto })
  measureInstructionSizes(
    @Body() dto: MeasureInstructionSizesDto,
  ): InstructionSizesWire {
    return this.instructionSizes.measure(dto);
  }

  @Post('avatars')
  @ApiOperation({ operationId: 'uploadTeamAvatar' })
  @ZodResponse({ status: 201, type: TeamAvatarIdDto })
  async uploadAvatar(
    @Body() dto: UploadTeamAvatarDto,
  ): Promise<{ id: string }> {
    return {
      id: await this.avatars.save(Buffer.from(dto.data, 'base64'), dto.cropOf),
    };
  }

  @Get('avatars/:id')
  @ApiOperation({ operationId: 'getTeamAvatar' })
  @ZodResponse({ status: 200, type: TeamAvatarDataDto })
  async getAvatar(@Param('id') id: string): Promise<{ dataUri: string }> {
    const { mediaType, base64 } = await this.avatars.read(id);
    return { dataUri: `data:${mediaType};base64,${base64}` };
  }

  @Get(':slug')
  @ApiOperation({ operationId: 'getTeam' })
  @ZodResponse({ status: 200, type: TeamFileDto })
  get(@Param('slug') slug: string): Promise<TeamWire> {
    return this.store.get(slug);
  }

  /**
   * How well each member is set up. `probe=true` (the team page only) also
   * asks `AgentMcpService` to list each distinct profile's MCP servers, which
   * launches the user's servers behind its cache and single-flight; without
   * it nothing is dialled.
   */
  @Get(':slug/health')
  @ApiOperation({ operationId: 'readTeamHealth' })
  @ZodResponse({ status: 200, type: TeamHealthDto })
  readHealth(
    @Param('slug') slug: string,
    @Query() query: TeamHealthQueryDto,
  ): Promise<TeamHealth> {
    return this.health.health(
      slug,
      query.probe === 'true',
      query.projectId ?? null,
    );
  }

  @Post(':slug/fresh-session-bases')
  @ApiOperation({ operationId: 'measureFreshSessionBases' })
  @ZodResponse({ status: 200, type: FreshSessionBasesDto })
  async measureFreshSessionBases(
    @Param('slug') slug: string,
    @Body() dto: MeasureFreshSessionBasesDto,
  ): Promise<FreshSessionBasesWire> {
    const { team } = await this.store.get(slug);
    return this.freshSessionBases.measure({ slug, team, settings: dto });
  }

  @Get(':slug/members/:memberId/health')
  @ApiOperation({ operationId: 'readMemberHealth' })
  @ZodResponse({ status: 200, type: MemberHealthDto })
  readMemberHealth(
    @Param('slug') slug: string,
    @Param('memberId') memberId: string,
    @Query() query: TeamHealthQueryDto,
  ): Promise<MemberHealth> {
    return this.health.memberHealth(
      slug,
      memberId,
      query.probe === 'true',
      query.projectId ?? null,
    );
  }

  /** The CLI profiles a project's runs use: its own, then its default team's members and pool members. */
  @Get('project-cli-profiles/:projectId')
  @ApiOperation({ operationId: 'listProjectCliProfiles' })
  @ZodResponse({ status: 200, type: ProjectCliProfilesDto })
  async listProjectCliProfiles(
    @Param('projectId') projectId: string,
  ): Promise<ProjectCliProfiles> {
    return this.overlays.cliProfilesForProject(projectId);
  }

  /** A new team based on this one, with nothing of its own yet. */
  @Post(':slug/based')
  @ApiOperation({ operationId: 'createBasedTeam' })
  @ZodResponse({ status: 201, type: TeamFileDto })
  createBased(
    @Param('slug') slug: string,
    @Body() dto: CreateBasedTeamDto,
  ): Promise<TeamWire> {
    return this.library.createBased(slug, dto);
  }

  /** Which agents a team of its own has, how each differs here and the rest of its file. */
  @Put(':slug/definition')
  @ApiOperation({ operationId: 'saveTeamDefinition' })
  @ZodResponse({ status: 200, type: TeamFileDto })
  saveDefinition(
    @Param('slug') slug: string,
    @Body() dto: SaveTeamDefinitionDto,
  ): Promise<TeamWire> {
    return this.library.saveDefinition(slug, dto.definition, dto.baseHash);
  }

  /** Everything a team based on another keeps of its own. */
  @Put(':slug/changes')
  @ApiOperation({ operationId: 'saveTeamChanges' })
  @ZodResponse({ status: 200, type: TeamFileDto })
  saveChanges(
    @Param('slug') slug: string,
    @Body() dto: SaveTeamChangesDto,
  ): Promise<TeamWire> {
    return this.library.saveChanges(slug, dto.changes, dto.baseHash);
  }

  /** Rename a team, or move it to one project or to every project; 409 `LIBRARY_IN_USE` for a move out of where it is used. */
  @Put(':slug/place')
  @ApiOperation({ operationId: 'placeTeam' })
  @ZodResponse({ status: 200, type: TeamFileDto })
  place(
    @Param('slug') slug: string,
    @Body() dto: PlaceTeamDto,
  ): Promise<TeamWire> {
    const { baseHash, ...next } = dto;
    return this.library.place(slug, next, baseHash);
  }

  /** Everything that names the team: teams based on it, projects, open cards, schedules and run configurations. */
  @Get(':slug/places')
  @ApiOperation({ operationId: 'listTeamPlaces' })
  @ZodResponse({ status: 200, type: TeamPlacesDto })
  places(@Param('slug') slug: string): Promise<{ places: LibraryPlace[] }> {
    return this.library.placesOf(slug);
  }

  @Get(':slug/logged-changes')
  @ApiOperation({ operationId: 'listTeamLoggedChanges' })
  @ZodResponse({ status: 200, type: TeamLoggedChangesDto })
  async loggedChanges(@Param('slug') slug: string): Promise<TeamLoggedChanges> {
    return {
      changes: (await this.library.changesOf(slug)).map(
        ({ changedAt, source, summary, reason }) => ({
          changedAt: changedAt.toISOString(),
          source,
          summary,
          reason,
        }),
      ),
    };
  }

  /** Give a based team everything it runs with now, a copy of the base's documents and memory included, so it follows it no more. */
  @Post(':slug/independent')
  @ApiOperation({ operationId: 'makeTeamIndependent' })
  @ZodResponse({ status: 200, type: TeamFileDto })
  makeIndependent(@Param('slug') slug: string): Promise<TeamWire> {
    return this.teamChats.makeIndependent(slug);
  }

  @Put(':slug')
  @ApiOperation({ operationId: 'saveTeam' })
  @ZodResponse({ status: 200, type: TeamFileDto })
  save(
    @Param('slug') slug: string,
    @Body() dto: SaveTeamDto,
  ): Promise<TeamWire> {
    return this.store.save(slug, dto.team, dto.baseHash);
  }

  /**
   * Through `TeamChatService` rather than the store, because deleting a
   * team also destroys the builder chat about it — a conversation whose
   * agent still carries a brief naming a file that is gone.
   *
   * The slug rides the query: a library file may have a name no path takes.
   */
  @Delete()
  @ApiOperation({ operationId: 'deleteTeam' })
  @ZodResponse({ status: 200, type: TeamRemovedDto })
  async delete(@Query() query: DeleteTeamQueryDto): Promise<{
    deleted: boolean;
    knowledgeRenamed: KnowledgeRenamed[];
  }> {
    const knowledgeRenamed = await this.teamChats.deleteTeam(
      query.slug,
      query.memories ?? 'keep',
      query.knowledge ?? 'global',
      query.forgetUpTo === undefined ? undefined : new Date(query.forgetUpTo),
    );
    return { deleted: true, knowledgeRenamed };
  }

  /**
   * The one of this team's builder chats its page follows, archived ones
   * included — the one at work, else the last used — or `chat: null` while there is none. Never
   * creates one; `POST …/chats` does.
   */
  @Get(':slug/chat')
  @ApiOperation({ operationId: 'getTeamChat' })
  @ZodResponse({ status: 200, type: SystemChatLookupDto })
  async getChat(@Param('slug') slug: string): Promise<SystemChatLookupWire> {
    return { chat: await this.teamChats.find(slug) };
  }

  /** Every chat about this team, archived ones included, newest first; 404 for a team the library does not hold. */
  @Get(':slug/chats')
  @ApiOperation({ operationId: 'listTeamChats' })
  @ZodResponse({ status: 200, type: ChangeChatsDto })
  async listChats(@Param('slug') slug: string): Promise<ChangeChatsWire> {
    return { chats: await this.teamChats.list(slug) };
  }

  /** A new chat about this team, whatever chats it already has; they stay. */
  @Post(':slug/chats')
  @ApiOperation({ operationId: 'startTeamChat' })
  @ZodResponse({ status: 201, type: RunDto })
  startChat(
    @Param('slug') slug: string,
    @Body() dto: StartTeamChatDto,
  ): Promise<RunWire> {
    return this.teamChats.start(slug, dto);
  }

  /** An earlier chat about the team, briefed on the team as it stands before the user comes back to it. */
  @Post(':slug/chats/:runId/reopen')
  @ApiOperation({ operationId: 'reopenTeamChat' })
  @ZodResponse({ status: 201, type: RunDto })
  reopenChat(
    @Param('slug') slug: string,
    @Param('runId') runId: string,
  ): Promise<RunWire> {
    return this.teamChats.reopen(slug, runId);
  }

  /**
   * **Destructive and irreversible**: throw away the conversation about this
   * team so the next open starts a fresh one. The team itself is
   * untouched.
   */
  @Delete(':slug/chat')
  @ApiOperation({ operationId: 'discardTeamChat' })
  @ZodResponse({ status: 200, type: TeamChatsDiscardedDto })
  discardChat(@Param('slug') slug: string): Promise<{ deleted: number }> {
    return this.teamChats.discard(slug);
  }

  /**
   * This team's newest analysis — the chat its page follows — or
   * `analysis: null` while it has none. 404 for a team the library does not
   * hold.
   */
  @Get(':slug/analysis')
  @ApiOperation({ operationId: 'getTeamAnalysis' })
  @ZodResponse({ status: 200, type: ThreadAnalysisDto })
  async getAnalysis(@Param('slug') slug: string): Promise<ThreadAnalysisWire> {
    return { analysis: await this.teamAnalyses.find(slug) };
  }

  /**
   * Whether an analysis run as `agent` / `model` would judge members that
   * run the same vendor's models — the dialog's hint to pick another judge.
   * 404 for a team the library does not hold.
   */
  @Get(':slug/analysis-judge')
  @ApiOperation({ operationId: 'checkTeamAnalysisJudge' })
  @ZodResponse({ status: 200, type: AnalysisJudgeCheckDto })
  checkAnalysisJudge(
    @Param('slug') slug: string,
    @Query() query: AnalysisJudgeQueryDto,
  ): Promise<AnalysisJudgeCheckWire> {
    return this.analysisJudge.check(slug, query);
  }

  /**
   * How many of this team's runs started in the last `days` days the
   * "Analyze & improve" dialog would analyse, and how many they hold. 404 for
   * a team the library does not hold.
   */
  @Get(':slug/analysis-runs')
  @ApiOperation({ operationId: 'countTeamAnalysisRuns' })
  @ZodResponse({ status: 200, type: AnalysisRunsCountDto })
  countAnalysisRuns(
    @Param('slug') slug: string,
    @Query() query: AnalysisRunsQueryDto,
  ): Promise<AnalysisRunsCountWire> {
    return this.teamAnalyses.count(slug, query.days, query.maxRuns);
  }

  /**
   * Every analysis of this team, newest first, archived ones included — what
   * the "Analyze & improve" chooser lists. 404 for a team the library does
   * not hold.
   */
  @Get(':slug/analyses')
  @ApiOperation({ operationId: 'listTeamAnalyses' })
  @ZodResponse({ status: 200, type: TeamAnalysesDto })
  async listAnalyses(@Param('slug') slug: string): Promise<TeamAnalysesWire> {
    return { analyses: await this.teamAnalyses.list(slug) };
  }

  /**
   * Start a new analysis of this team ("Analyze & improve") over the runs it
   * started in the last `days` days; its earlier analyses stay. 409
   * `ANALYSIS_NO_RUNS` for a period with no runs, `ANALYSIS_FOLDER_GONE` until
   * a folder that exists is sent as `cwd`.
   */
  @Post(':slug/analyses')
  @ApiOperation({ operationId: 'analyzeTeam' })
  @ZodResponse({ status: 201, type: RunDto })
  analyze(
    @Param('slug') slug: string,
    @Body() dto: AnalyzeTeamDto,
  ): Promise<RunWire> {
    return this.teamAnalyses.start(slug, dto);
  }

  @Post(':slug/runs')
  @ApiOperation({ operationId: 'startTeamRun' })
  @ZodResponse({ status: 201, type: RunDto })
  run(@Param('slug') slug: string, @Body() dto: RunTeamDto): Promise<RunWire> {
    return this.executor.startRunBySlug(slug, dto);
  }
}
