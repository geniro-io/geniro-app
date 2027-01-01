import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { MainOnlyGuard } from '../../../auth/main-only.guard';
import { MachineSync } from '../../machine-sync/services/machine-sync.service';
import type {
  BroughtCode,
  ChatPlace,
  MachinePlaces,
} from '../../machines/machines.types';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import {
  BroughtCodeDto,
  ChatPlaceDto,
  MachineLinksConfigDto,
  MachinePlacesDto,
} from '../dto/machine-chats.dto';
import {
  MachineCodeService,
  refusalAsHttp,
} from '../services/machine-code.service';
import { MachineSocketsService } from '../services/machine-sockets.service';

/** The user's other machines a chat can be started on. */
@Controller('v1/machines')
@ApiTags('machines')
@ApiBearerAuth()
export class MachinesController {
  constructor(
    private readonly links: MachineLinks,
    private readonly runs: MachineRuns,
    private readonly code: MachineCodeService,
    private readonly sync: MachineSync,
    private readonly sockets: MachineSocketsService,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listMachinePlaces' })
  @ZodResponse({ status: 200, type: MachinePlacesDto })
  list(): MachinePlaces {
    return this.links.places();
  }

  /** Electron main's word on which machines answer and how to reach them. The user's sign-ins go where it says. */
  @Put('links')
  @UseGuards(MainOnlyGuard)
  @HttpCode(200)
  @ApiOperation({ operationId: 'setMachineLinks' })
  @ZodResponse({ status: 200, type: MachinePlacesDto })
  set(@Body() body: MachineLinksConfigDto): MachinePlaces {
    this.links.set(body);
    return this.links.places();
  }

  /** Before the machine is taken out of Geniro: what its chats were allowed ends, the two are brought in step, their chats too, and it answers once that is done or cannot be. */
  @Post(':machineId/look')
  @UseGuards(DesktopOnlyGuard)
  @HttpCode(204)
  @ApiOperation({ operationId: 'lookAtMachine' })
  async look(@Param('machineId') machineId: string): Promise<void> {
    await Promise.all([
      this.links.part(machineId),
      this.sync.again(machineId),
      this.sockets.catchUp(machineId),
    ]);
  }

  /** Where the chat works, for its browser: the `localhost` it means is there. */
  @Get('chats/:runId')
  @ApiOperation({ operationId: 'readChatPlace' })
  @ZodResponse({ status: 200, type: ChatPlaceDto })
  placeOf(@Param('runId') runId: string): ChatPlace {
    return { machineId: this.runs.machineOf(runId) };
  }

  /** What the agent did there, onto a branch of this Mac and into the folder the chat was started in. */
  @Post('chats/:runId/bring')
  @HttpCode(200)
  @ApiOperation({ operationId: 'bringMachineChat' })
  @ZodResponse({ status: 200, type: BroughtCodeDto })
  bring(@Param('runId') runId: string): Promise<BroughtCode> {
    return refusalAsHttp(this.code.bring(runId));
  }

  @Post('chats/:runId/bring/undo')
  @HttpCode(200)
  @ApiOperation({ operationId: 'undoMachineChatBring' })
  @ZodResponse({ status: 200, type: BroughtCodeDto })
  undoBring(@Param('runId') runId: string): Promise<BroughtCode> {
    return refusalAsHttp(this.code.undo(runId));
  }
}
