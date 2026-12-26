import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import type {
  LibraryPlace,
  SavedAgentList,
  SavedAgentWire,
} from '../agent-library.types';
import {
  CreateSavedAgentDto,
  LibraryPlacesDto,
  SavedAgentDto,
  SavedAgentListDto,
  SavedAgentRemovedDto,
  SaveSavedAgentDto,
} from '../dto/agent-library.dto';
import { SavedAgentsService } from '../services/saved-agents.service';

@ApiTags('agent-library')
@ApiBearerAuth()
@Controller('v1/agent-library')
export class AgentLibraryController {
  constructor(private readonly agents: SavedAgentsService) {}

  /** Every saved agent, one based on another with its base laid under it, and the files that do not load. */
  @Get()
  @ApiOperation({ operationId: 'listSavedAgents' })
  @ZodResponse({ status: 200, type: SavedAgentListDto })
  list(): Promise<SavedAgentList> {
    return this.agents.list();
  }

  @Post()
  @ApiOperation({ operationId: 'createSavedAgent' })
  @ZodResponse({ status: 201, type: SavedAgentDto })
  create(@Body() dto: CreateSavedAgentDto): Promise<SavedAgentWire> {
    return this.agents.create(dto);
  }

  @Get(':id')
  @ApiOperation({ operationId: 'getSavedAgent' })
  @ZodResponse({ status: 200, type: SavedAgentDto })
  get(@Param('id') id: string): Promise<SavedAgentWire> {
    return this.agents.get(id);
  }

  /** 409 `AGENT_CHANGED` over a newer file, `LIBRARY_IN_USE` for a move out of where it is used. */
  @Put(':id')
  @ApiOperation({ operationId: 'saveSavedAgent' })
  @ZodResponse({ status: 200, type: SavedAgentDto })
  save(
    @Param('id') id: string,
    @Body() dto: SaveSavedAgentDto,
  ): Promise<SavedAgentWire> {
    return this.agents.save(id, dto);
  }

  /** Every team, project, open card, schedule and run configuration that names it, and the agents based on it. */
  @Get(':id/places')
  @ApiOperation({ operationId: 'listSavedAgentPlaces' })
  @ZodResponse({ status: 200, type: LibraryPlacesDto })
  places(@Param('id') id: string): Promise<{ places: LibraryPlace[] }> {
    return this.agents.placesOf(id);
  }

  @Post(':id/independent')
  @ApiOperation({ operationId: 'makeSavedAgentIndependent' })
  @ZodResponse({ status: 200, type: SavedAgentDto })
  makeIndependent(@Param('id') id: string): Promise<SavedAgentWire> {
    return this.agents.makeIndependent(id);
  }

  /** Moves its file to the backups; 409 while anything uses it. */
  @Delete(':id')
  @ApiOperation({ operationId: 'deleteSavedAgent' })
  @ZodResponse({ status: 200, type: SavedAgentRemovedDto })
  remove(@Param('id') id: string): Promise<{ deleted: boolean }> {
    return this.agents.remove(id);
  }
}
