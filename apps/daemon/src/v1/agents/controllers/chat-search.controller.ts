import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import type { GlobalChatSearchPage } from '../chat.types';
import {
  GlobalChatSearchQueryDto,
  GlobalChatSearchResultDto,
} from '../dto/chat-search.dto';
import { ChatService } from '../services/chat.service';
import { GlobalChatSearchService } from '../services/global-chat-search.service';

@Controller('v1/chats')
@ApiTags('chats')
@ApiBearerAuth()
export class ChatSearchController {
  constructor(
    private readonly search: GlobalChatSearchService,
    private readonly chats: ChatService,
  ) {}

  @Get('search')
  @ApiOperation({ operationId: 'searchAllChats' })
  @ZodResponse({ status: 200, type: GlobalChatSearchResultDto })
  async searchAllChats(
    @Query() query: GlobalChatSearchQueryDto,
  ): Promise<GlobalChatSearchPage> {
    const result = await this.search.search(query);
    const [runs, manager] = await Promise.all([
      this.chats.runWiresOf([...new Set(result.hits.map((hit) => hit.runId))]),
      this.chats.findCommandCenterChat(),
    ]);
    return {
      ...result,
      runs: runs.map((run) => ({
        ...run,
        commandCenter: run.id === manager?.id,
      })),
    };
  }
}
