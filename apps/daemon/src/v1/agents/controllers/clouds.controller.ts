import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { type AgentKind, AgentKindSchema } from '../../runs/runs.types';
import type { CloudModels, CloudPlaces } from '../chat.types';
import {
  CloudKeyDto,
  CloudModelsDto,
  CloudModelsQueryDto,
  CloudPlacesDto,
  RemoteWorkConfigDto,
} from '../dto/clouds.dto';
import { CloudChatsService } from '../services/cloud-chats.service';

/** The vendor clouds a chat may run in. A paired device reads them; the key and the switch are the Mac's. */
@Controller('v1/clouds')
@ApiTags('clouds')
@ApiBearerAuth()
export class CloudsController {
  constructor(private readonly clouds: CloudChatsService) {}

  @Get()
  @ApiOperation({ operationId: 'listClouds' })
  @ZodResponse({ status: 200, type: CloudPlacesDto })
  list(): Promise<CloudPlaces> {
    return this.clouds.places();
  }

  @Put('config')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'setRemoteWork' })
  @ZodResponse({ status: 200, type: CloudPlacesDto })
  setConfig(@Body() { enabled }: RemoteWorkConfigDto): Promise<CloudPlaces> {
    this.clouds.setEnabled(enabled);
    return this.clouds.places();
  }

  /** Cursor and Grok share one cloud, so the key is the cloud's and not a CLI's. */
  @Put('key')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'setCloudKey' })
  @ZodResponse({ status: 200, type: CloudPlacesDto })
  async setKey(@Body() { key }: CloudKeyDto): Promise<CloudPlaces> {
    await this.clouds.setKey(key);
    return this.clouds.places();
  }

  @Delete('key')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'removeCloudKey' })
  @ZodResponse({ status: 200, type: CloudPlacesDto })
  async removeKey(): Promise<CloudPlaces> {
    await this.clouds.removeKey();
    return this.clouds.places();
  }

  @Get(':agent/models')
  @ApiOperation({ operationId: 'listCloudModels' })
  @ZodResponse({ status: 200, type: CloudModelsDto })
  models(
    @Param('agent') agent: string,
    @Query() { configDir }: CloudModelsQueryDto,
  ): Promise<CloudModels> {
    return this.clouds.models(
      AgentKindSchema.parse(agent) satisfies AgentKind,
      configDir ?? null,
    );
  }
}
