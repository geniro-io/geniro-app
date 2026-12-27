import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { cameViaRemote } from '../../../auth/remote-marker';
import {
  PluginAdmitsDto,
  PluginAdmitsQueryDto,
  PluginAgentDto,
  PluginApproveRequestDto,
  PluginBlockListDto,
  PluginCheckRequestDto,
  PluginDeleteQueryDto,
  PluginDetailDto,
  PluginFileContentDto,
  PluginFileQueryDto,
  PluginFileSaveRequestDto,
  PluginListDto,
  PluginPatchRequestDto,
  PluginPictureDto,
  PluginPictureRequestDto,
  PluginPressDto,
  PluginPressRequestDto,
  PluginPreviewDto,
  PluginProjectBlocksDto,
  PluginProjectQueryDto,
  PluginProposalFileQueryDto,
  PluginProposalToolsRequestDto,
  PluginRemovedDto,
  PluginRunRequestDto,
  PluginRunResultDto,
  PluginSchedulesWaitingDto,
  PluginSummaryDto,
  PluginToolsRequestDto,
} from '../dto/plugins.dto';
import type {
  PluginAgent,
  PluginBlockList,
  PluginDetail,
  PluginFileContent,
  PluginList,
  PluginPicture,
  PluginPress,
  PluginPreview,
  PluginProjectBlocks,
  PluginRunResult,
  PluginSummary,
} from '../plugins.types';
import { PluginPreviewsService } from '../services/plugin-previews.service';
import { PluginScheduleService } from '../services/plugin-schedule.service';
import { PluginsService } from '../services/plugins.service';

type RequestHeaders = Record<string, string | string[] | undefined>;

/**
 * The user's plugins: list, read, edit, approve, switch, re-folder, delete, and run
 * in a thread's folder or a project's own. Open to paired devices on every route —
 * the user decided a phone or tablet may do all of it, approving a command
 * included. The one difference: a device is not told the key of a page nobody
 * approved, and asks for its picture instead.
 */
@Controller('v1/plugins')
@ApiTags('plugins')
@ApiBearerAuth()
export class PluginsController {
  constructor(
    private readonly plugins: PluginsService,
    private readonly previews: PluginPreviewsService,
    private readonly schedules: PluginScheduleService,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listPlugins' })
  @ZodResponse({ status: 200, type: PluginListDto })
  list(): Promise<PluginList> {
    return this.plugins.list();
  }

  @Get('for-run/:runId')
  @ApiOperation({ operationId: 'listPluginBlocksForRun' })
  @ZodResponse({ status: 200, type: PluginBlockListDto })
  forRun(@Param('runId') runId: string): Promise<PluginBlockList> {
    return this.plugins.blocksForRun(runId);
  }

  @Get('for-project/:projectId')
  @ApiOperation({ operationId: 'listPluginBlocksForProject' })
  @ZodResponse({ status: 200, type: PluginProjectBlocksDto })
  forProject(
    @Param('projectId') projectId: string,
    @Query() query: PluginProjectQueryDto,
  ): Promise<PluginProjectBlocks> {
    return this.plugins.blocksForProject(
      projectId,
      query.summaryOnly === 'true',
    );
  }

  @Get('sites/admits')
  @ApiOperation({ operationId: 'pluginSiteAdmitted' })
  @ZodResponse({ status: 200, type: PluginAdmitsDto })
  async admits(
    @Query() { host, port }: PluginAdmitsQueryDto,
  ): Promise<{ admitted: boolean }> {
    return { admitted: await this.plugins.admits(host, port) };
  }

  @Get('schedules/waiting')
  @ApiOperation({ operationId: 'pluginSchedulesWaiting' })
  @ZodResponse({ status: 200, type: PluginSchedulesWaitingDto })
  async schedulesWaiting(): Promise<{ waiting: boolean }> {
    return { waiting: await this.schedules.waits() };
  }

  @Put('proposals/:proposalId/tools')
  @ApiOperation({ operationId: 'checkPluginProposalTools' })
  @ZodResponse({ status: 200, type: PluginAgentDto })
  proposalTools(
    @Param('proposalId') proposalId: string,
    @Body() { checkedTools }: PluginProposalToolsRequestDto,
  ): Promise<PluginAgent> {
    return this.plugins.checkProposalTools(proposalId, checkedTools);
  }

  @Post('proposals/:proposalId/preview')
  @HttpCode(200)
  @ApiOperation({ operationId: 'previewPluginProposal' })
  @ZodResponse({ status: 200, type: PluginPreviewDto })
  previewProposal(
    @Param('proposalId') proposalId: string,
    @Headers() headers: RequestHeaders,
  ): Promise<PluginPreview> {
    return this.previews.ofProposal(proposalId, cameViaRemote(headers));
  }

  @Get('proposals/:proposalId/file')
  @ApiOperation({ operationId: 'readPluginProposalFile' })
  @ZodResponse({ status: 200, type: PluginFileContentDto })
  proposalFile(
    @Param('proposalId') proposalId: string,
    @Query() { slug, path }: PluginProposalFileQueryDto,
  ): Promise<PluginFileContent> {
    return this.plugins.proposalFile(proposalId, slug, path);
  }

  @Post('previews/:previewId/picture')
  @HttpCode(200)
  @ApiOperation({ operationId: 'picturePluginPreview' })
  @ZodResponse({ status: 200, type: PluginPictureDto })
  picture(
    @Param('previewId') previewId: string,
    @Body() body: PluginPictureRequestDto,
  ): Promise<PluginPicture> {
    return this.previews.picture(previewId, body);
  }

  @Get(':slug')
  @ApiOperation({ operationId: 'readPlugin' })
  @ZodResponse({ status: 200, type: PluginDetailDto })
  detail(@Param('slug') slug: string): Promise<PluginDetail> {
    return this.plugins.detail(slug);
  }

  @Get(':slug/files/content')
  @ApiOperation({ operationId: 'readPluginFileContent' })
  @ZodResponse({ status: 200, type: PluginFileContentDto })
  fileContent(
    @Param('slug') slug: string,
    @Query() { path }: PluginFileQueryDto,
  ): Promise<PluginFileContent> {
    return this.plugins.file(slug, path);
  }

  @Post(':slug/preview')
  @HttpCode(200)
  @ApiOperation({ operationId: 'previewPlugin' })
  @ZodResponse({ status: 200, type: PluginPreviewDto })
  preview(
    @Param('slug') slug: string,
    @Headers() headers: RequestHeaders,
  ): Promise<PluginPreview> {
    return this.previews.ofPlugin(slug, cameViaRemote(headers));
  }

  @Post(':slug/run')
  @HttpCode(200)
  @ApiOperation({ operationId: 'runPlugin' })
  @ZodResponse({ status: 200, type: PluginRunResultDto })
  run(
    @Param('slug') slug: string,
    @Body() { force, summaryOnly, ...place }: PluginRunRequestDto,
  ): Promise<PluginRunResult> {
    return this.plugins.run(slug, place, { force, summaryOnly });
  }

  @Post(':slug/buttons/:buttonId/press')
  @HttpCode(200)
  @ApiOperation({ operationId: 'pressPluginButton' })
  @ZodResponse({ status: 200, type: PluginPressDto })
  press(
    @Param('slug') slug: string,
    @Param('buttonId') buttonId: string,
    @Body() { dataAt, item, inputs, ...place }: PluginPressRequestDto,
  ): Promise<PluginPress> {
    return this.plugins.press(slug, buttonId, place, { dataAt, item, inputs });
  }

  @Post(':slug/check')
  @HttpCode(200)
  @ApiOperation({ operationId: 'checkPluginNow' })
  @ZodResponse({ status: 200, type: PluginPressDto })
  check(
    @Param('slug') slug: string,
    @Body() place: PluginCheckRequestDto,
  ): Promise<PluginPress> {
    return this.plugins.check(slug, place);
  }

  @Post(':slug/tools')
  @HttpCode(200)
  @ApiOperation({ operationId: 'lookAtPluginTools' })
  @ZodResponse({ status: 200, type: PluginAgentDto })
  tools(
    @Param('slug') slug: string,
    @Body() { hash }: PluginToolsRequestDto,
  ): Promise<PluginAgent> {
    return this.plugins.lookAtTools(slug, hash);
  }

  @Post(':slug/approve')
  @HttpCode(200)
  @ApiOperation({ operationId: 'approvePlugin' })
  @ZodResponse({ status: 200, type: PluginSummaryDto })
  approve(
    @Param('slug') slug: string,
    @Body() body: PluginApproveRequestDto,
  ): Promise<PluginSummary> {
    return this.plugins.approve(slug, body.hash, body.checkedTools);
  }

  @Put(':slug/file')
  @ApiOperation({ operationId: 'savePluginFile' })
  @ZodResponse({ status: 200, type: PluginSummaryDto })
  saveFile(
    @Param('slug') slug: string,
    @Body() body: PluginFileSaveRequestDto,
  ): Promise<PluginSummary> {
    return this.plugins.saveFile(slug, body.text, body.baseHash);
  }

  @Patch(':slug')
  @ApiOperation({ operationId: 'updatePlugin' })
  @ZodResponse({ status: 200, type: PluginSummaryDto })
  patch(
    @Param('slug') slug: string,
    @Body() body: PluginPatchRequestDto,
  ): Promise<PluginSummary> {
    return this.plugins.patch(slug, body);
  }

  @Delete(':slug')
  @ApiOperation({ operationId: 'deletePlugin' })
  @ZodResponse({ status: 200, type: PluginRemovedDto })
  async remove(
    @Param('slug') slug: string,
    @Query() { withData }: PluginDeleteQueryDto,
  ): Promise<{ removed: boolean }> {
    return { removed: await this.plugins.delete(slug, withData === 'true') };
  }
}
