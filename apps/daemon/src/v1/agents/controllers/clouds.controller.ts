import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { type AgentKind, AgentKindSchema } from '../../runs/runs.types';
import type {
  ClosedClouds,
  CloudModels,
  CloudPlaceReading,
  CloudPlaces,
} from '../chat.types';
import {
  CloseCloudsDto,
  ClosedCloudsDto,
  CloudKeyDto,
  CloudModelsDto,
  CloudPlaceReadingDto,
  CloudPlacesDto,
  CloudProfileQueryDto,
  RemoteWorkConfigDto,
} from '../dto/clouds.dto';
import { CloudChatsService } from '../services/cloud-chats.service';
import { CloudClosingService } from '../services/cloud-closing.service';

/** The vendor clouds a chat may run in. A paired device reads them; the key and the switch are the Mac's. */
@Controller('v1/clouds')
@ApiTags('clouds')
@ApiBearerAuth()
export class CloudsController {
  constructor(
    private readonly clouds: CloudChatsService,
    private readonly closing: CloudClosingService,
  ) {}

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

  /** Remote work off, or the key gone, once every agent the user was shown has stopped. */
  @Post('close')
  @HttpCode(200)
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'closeClouds' })
  @ZodResponse({ status: 200, type: ClosedCloudsDto })
  close(@Body() body: CloseCloudsDto): Promise<ClosedClouds> {
    return this.closing.close(body);
  }

  /** One CLI's cloud under one of its profiles: the sign-in it goes by is that profile's. */
  @Get(':agent')
  @ApiOperation({ operationId: 'getCloudPlace' })
  @ZodResponse({ status: 200, type: CloudPlaceReadingDto })
  async place(
    @Param('agent') agent: string,
    @Query() { configDir }: CloudProfileQueryDto,
  ): Promise<CloudPlaceReading> {
    return {
      place: await this.clouds.placeOf(
        AgentKindSchema.parse(agent),
        configDir ?? null,
      ),
    };
  }

  @Get(':agent/models')
  @ApiOperation({ operationId: 'listCloudModels' })
  @ZodResponse({ status: 200, type: CloudModelsDto })
  models(
    @Param('agent') agent: string,
    @Query() { configDir }: CloudProfileQueryDto,
  ): Promise<CloudModels> {
    return this.clouds.models(
      AgentKindSchema.parse(agent) satisfies AgentKind,
      configDir ?? null,
    );
  }
}
