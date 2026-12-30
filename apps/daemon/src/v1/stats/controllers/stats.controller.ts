import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import type { ScriptTurnsWire } from '../../agents/chat.types';
import {
  LineBaselineDto,
  LineBaselineRequestDto,
  LineSnapshotAckDto,
  LineSnapshotDto,
} from '../dto/line-snapshot.dto';
import {
  MemberCommitsAckDto,
  MemberCommitsDto,
} from '../dto/member-commits.dto';
import {
  RestoreTeamVersionDto,
  ScriptTurnsDto,
  ScriptTurnsQueryDto,
  TeamFiguresDto,
  TeamImprovementsDto,
  TeamResultsDto,
  TeamStatsDto,
  TeamStatsParamsDto,
  TeamVersionReachDto,
  TeamVersionReachQueryDto,
  TeamVersionRestoredDto,
  TeamVersionsDto,
  TeamVersionsQueryDto,
  ToolUsageConfigAckDto,
  ToolUsageConfigDto,
  ToolUsageListDto,
  ToolUsageSubjectDto,
  ToolUsageSubjectQueryDto,
  UsageStatsDto,
  UsageStatsQueryDto,
} from '../dto/stats.dto';
import { MemberCommitsService } from '../services/member-commits.service';
import { ScriptTurnsService } from '../services/script-turns.service';
import { StatsService } from '../services/stats.service';
import { TeamStatsService } from '../services/team-stats.service';
import { TeamVersionsService } from '../services/team-versions.service';
import { ToolCallLogRetentionService } from '../services/tool-call-log-retention.service';
import { ToolUsageService } from '../services/tool-usage.service';
import type {
  LineBaselineWire,
  TeamFiguresWire,
  TeamImprovementsWire,
  TeamResultsWire,
  TeamStatsWire,
  TeamVersionReachWire,
  TeamVersionRestoredWire,
  TeamVersionsWire,
  ToolUsageListWire,
  ToolUsageSubjectWire,
  UsageStatsWire,
} from '../stats.types';

/**
 * What the app has spent, and on what.
 *
 * Route + delegation only, like every controller here — the range resolution,
 * the bucketing and the ranking all live in {@link StatsService}.
 */
@Controller('v1/stats')
@ApiTags('stats')
@ApiBearerAuth()
export class StatsController {
  constructor(
    private readonly stats: StatsService,
    private readonly versions: TeamVersionsService,
    private readonly teamStats: TeamStatsService,
    private readonly toolUsage: ToolUsageService,
    private readonly toolLog: ToolCallLogRetentionService,
    private readonly scriptTurns: ScriptTurnsService,
    private readonly memberCommits: MemberCommitsService,
  ) {}

  @Get('tool-usage')
  @ApiOperation({ operationId: 'readToolUsage' })
  @ZodResponse({ status: 200, type: ToolUsageListDto })
  readToolUsage(): Promise<ToolUsageListWire> {
    return this.toolUsage.list();
  }

  @Get('tool-usage/subject')
  @ApiOperation({ operationId: 'readToolUsageSubject' })
  @ZodResponse({ status: 200, type: ToolUsageSubjectDto })
  readToolUsageSubject(
    @Query() query: ToolUsageSubjectQueryDto,
  ): Promise<ToolUsageSubjectWire> {
    return this.toolUsage.subject(query);
  }

  @Get('script-turns')
  @ApiOperation({ operationId: 'readScriptTurns' })
  @ZodResponse({ status: 200, type: ScriptTurnsDto })
  readScriptTurns(
    @Query() query: ScriptTurnsQueryDto,
  ): Promise<ScriptTurnsWire> {
    return this.scriptTurns.read(query.days);
  }

  /** Desktop only: the value is Electron main's to push from settings.json. */
  @Put('tool-usage/config')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'setToolUsageConfig' })
  @ZodResponse({ status: 200, type: ToolUsageConfigAckDto })
  setToolUsageConfig(@Body() body: ToolUsageConfigDto): {
    toolCallLogRetentionDays: number | null;
  } {
    this.toolLog.configure(body.toolCallLogRetentionDays);
    return { toolCallLogRetentionDays: body.toolCallLogRetentionDays };
  }

  @Get('usage')
  @ApiOperation({ operationId: 'readUsageStats' })
  @ZodResponse({ status: 200, type: UsageStatsDto })
  readUsage(@Query() query: UsageStatsQueryDto): Promise<UsageStatsWire> {
    return this.stats.usage(query.from, query.to);
  }

  @Get('teams/:slug')
  @ApiOperation({ operationId: 'readTeamStats' })
  @ZodResponse({ status: 200, type: TeamStatsDto })
  readTeamStats(
    @Param() params: TeamStatsParamsDto,
    @Query() query: UsageStatsQueryDto,
  ): Promise<TeamStatsWire> {
    return this.teamStats.read(params.slug, query.from, query.to);
  }

  @Get('teams/:slug/results')
  @ApiOperation({ operationId: 'readTeamResults' })
  @ZodResponse({ status: 200, type: TeamResultsDto })
  readTeamResults(
    @Param() params: TeamStatsParamsDto,
    @Query() query: UsageStatsQueryDto,
  ): Promise<TeamResultsWire> {
    return this.teamStats.results(params.slug, query.from, query.to);
  }

  @Get('teams/:slug/improvements')
  @ApiOperation({ operationId: 'readTeamImprovements' })
  @ZodResponse({ status: 200, type: TeamImprovementsDto })
  readTeamImprovements(
    @Param() params: TeamStatsParamsDto,
    @Query() query: UsageStatsQueryDto,
  ): Promise<TeamImprovementsWire> {
    return this.teamStats.improvements(params.slug, query.from, query.to);
  }

  @Get('teams/:slug/figures')
  @ApiOperation({ operationId: 'readTeamFigures' })
  @ZodResponse({ status: 200, type: TeamFiguresDto })
  readTeamFigures(
    @Param() params: TeamStatsParamsDto,
  ): Promise<TeamFiguresWire> {
    return this.teamStats.figures(params.slug);
  }

  @Get('team-versions')
  @ApiOperation({ operationId: 'readTeamVersions' })
  @ZodResponse({ status: 200, type: TeamVersionsDto })
  readTeamVersions(
    @Query() query: TeamVersionsQueryDto,
  ): Promise<TeamVersionsWire> {
    return this.versions.read(query.slug);
  }

  @Get('team-versions/reach')
  @ApiOperation({ operationId: 'readTeamVersionReach' })
  @ZodResponse({ status: 200, type: TeamVersionReachDto })
  readTeamVersionReach(
    @Query() query: TeamVersionReachQueryDto,
  ): Promise<TeamVersionReachWire> {
    return this.versions.reach(query.slug, query.version);
  }

  @Post('team-versions/restore')
  @ApiOperation({ operationId: 'restoreTeamVersion' })
  @ZodResponse({ status: 201, type: TeamVersionRestoredDto })
  restoreTeamVersion(
    @Body() body: RestoreTeamVersionDto,
  ): Promise<TeamVersionRestoredWire> {
    return this.versions.restore(body.slug, body.version, body.baseHash);
  }

  @Post('line-baselines')
  @ApiOperation({ operationId: 'resolveLineBaseline' })
  @ZodResponse({ status: 201, type: LineBaselineDto })
  resolveLineBaseline(
    @Body() body: LineBaselineRequestDto,
  ): Promise<LineBaselineWire> {
    return this.stats.lineBaseline(body);
  }

  /** Desktop only: a paired device reads commits but never posts them. */
  @Post('member-commits')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'recordMemberCommits' })
  @ZodResponse({ status: 201, type: MemberCommitsAckDto })
  async recordMemberCommits(
    @Body() body: MemberCommitsDto,
  ): Promise<MemberCommitsAckDto> {
    return { recorded: await this.memberCommits.record(body) };
  }

  @Post('line-snapshots')
  @ApiOperation({ operationId: 'recordLineSnapshot' })
  @ZodResponse({ status: 201, type: LineSnapshotAckDto })
  async recordLineSnapshot(
    @Body() body: LineSnapshotDto,
  ): Promise<{ recorded: true }> {
    await this.stats.recordLinesSnapshot(body);
    return { recorded: true };
  }
}
