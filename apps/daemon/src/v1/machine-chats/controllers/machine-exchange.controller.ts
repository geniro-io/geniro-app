import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  AskedOfChatDto,
  CopyFileQueryDto,
  CopyPageDto,
  CopyRequestDto,
  FinishedChatsDto,
  FinishedChatsQueryDto,
  MachineFactsDto,
  MachineStartDto,
  OwnChatsDto,
  SaidOfChatDto,
} from '../dto/machine-chats.dto';
import type {
  CopyPage,
  FinishedChats,
  MachineFacts,
  OwnChats,
} from '../machine-chats.types';
import { MachineExchangeService } from '../services/machine-exchange.service';

/** What another Geniro of the same owner asks this one. */
@Controller('v1/machine-exchange')
@UseGuards(DesktopOnlyGuard)
@ApiTags('machines')
@ApiBearerAuth()
export class MachineExchangeController {
  constructor(private readonly exchange: MachineExchangeService) {}

  @Get()
  @ApiOperation({ operationId: 'readMachineFacts' })
  @ZodResponse({ status: 200, type: MachineFactsDto })
  facts(): MachineFacts {
    return this.exchange.facts();
  }

  @Get('chats')
  @ApiOperation({ operationId: 'listOwnMachineChats' })
  @ZodResponse({ status: 200, type: OwnChatsDto })
  own(): Promise<OwnChats> {
    return this.exchange.own();
  }

  @Post('chats')
  @ApiOperation({ operationId: 'startGivenChat' })
  @ZodResponse({ status: 201, type: CopyPageDto })
  start(@Body() body: MachineStartDto): Promise<CopyPage> {
    return this.exchange.start(body);
  }

  @Post('chats/:runId/copy')
  @HttpCode(200)
  @ApiOperation({ operationId: 'readChatCopy' })
  @ZodResponse({ status: 200, type: CopyPageDto })
  copy(
    @Param('runId') runId: string,
    @Body() body: CopyRequestDto,
  ): Promise<CopyPage> {
    return this.exchange.copy(runId, body);
  }

  /** What that Geniro does with the chat by itself: no paired device reaches this, so none can say who asks. */
  @Post('chats/:runId/ask')
  @HttpCode(200)
  @ApiOperation({ operationId: 'askOfMachineChat' })
  @ZodResponse({ status: 200, type: SaidOfChatDto })
  ask(
    @Param('runId') runId: string,
    @Body() body: AskedOfChatDto,
  ): Promise<{ said: unknown }> {
    return this.exchange.ask(runId, body);
  }

  /** Whose folder may go. Asked by this machine's own process, which made it. */
  @Post('chats/finished')
  @HttpCode(200)
  @ApiOperation({ operationId: 'findFinishedMachineChats' })
  @ZodResponse({ status: 200, type: FinishedChatsDto })
  finished(@Body() { runIds }: FinishedChatsQueryDto): Promise<FinishedChats> {
    return this.exchange.finished(runIds);
  }

  @Get('chats/:runId/file')
  @ApiOperation({ operationId: 'readChatCopyFile' })
  async file(
    @Param('runId') runId: string,
    @Query() { path }: CopyFileQueryDto,
  ): Promise<StreamableFile> {
    return new StreamableFile(await this.exchange.file(runId, path));
  }

  /** For the chat's agent, which shows it on a card of that Geniro's board. */
  @Get('chats/:runId/worked-file')
  @ApiOperation({ operationId: 'readWorkedFile' })
  async workedFile(
    @Param('runId') runId: string,
    @Query() { path }: CopyFileQueryDto,
  ): Promise<StreamableFile> {
    return new StreamableFile(await this.exchange.workedFile(runId, path));
  }
}
