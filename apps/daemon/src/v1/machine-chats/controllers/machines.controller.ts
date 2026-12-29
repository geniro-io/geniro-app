import {
  Body,
  Controller,
  Get,
  HttpCode,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import type { MachinePlaces } from '../../machines/machines.types';
import { MachineLinks } from '../../machines/services/machine-links.service';
import {
  MachineLinksConfigDto,
  MachinePlacesDto,
} from '../dto/machine-chats.dto';

/** The user's other machines a chat can be started on. */
@Controller('v1/machines')
@ApiTags('machines')
@ApiBearerAuth()
export class MachinesController {
  constructor(private readonly links: MachineLinks) {}

  @Get()
  @ApiOperation({ operationId: 'listMachinePlaces' })
  @ZodResponse({ status: 200, type: MachinePlacesDto })
  list(): MachinePlaces {
    return this.links.places();
  }

  /** Electron main's word on which machines answer and how to reach them. */
  @Put('links')
  @UseGuards(DesktopOnlyGuard)
  @HttpCode(200)
  @ApiOperation({ operationId: 'setMachineLinks' })
  @ZodResponse({ status: 200, type: MachinePlacesDto })
  set(@Body() body: MachineLinksConfigDto): MachinePlaces {
    this.links.set(body);
    return this.links.places();
  }
}
