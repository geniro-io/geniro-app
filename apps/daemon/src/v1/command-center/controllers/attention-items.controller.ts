import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import type { UserItems, UserItemWire } from '../command-center.types';
import {
  CreateUserItemDto,
  UpdateUserItemDto,
  UserItemDto,
  UserItemsDto,
} from '../dto/user-item.dto';
import { UserItemsService } from '../services/user-items.service';

/** The user's own to-do list; a paired device reads and ticks it too. */
@Controller('v1/attention/items')
@ApiTags('attention')
@ApiBearerAuth()
export class AttentionItemsController {
  constructor(private readonly items: UserItemsService) {}

  @Get()
  @ApiOperation({ operationId: 'listUserItems' })
  @ZodResponse({ status: 200, type: UserItemsDto })
  async list(): Promise<UserItems> {
    return { items: await this.items.list() };
  }

  @Post()
  @ApiOperation({ operationId: 'createUserItem' })
  @ZodResponse({ status: 201, type: UserItemDto })
  create(@Body() dto: CreateUserItemDto): Promise<UserItemWire> {
    return this.items.create(dto);
  }

  @Patch(':itemId')
  @ApiOperation({ operationId: 'updateUserItem' })
  @ZodResponse({ status: 200, type: UserItemDto })
  update(
    @Param('itemId') itemId: string,
    @Body() dto: UpdateUserItemDto,
  ): Promise<UserItemWire> {
    return this.items.update(itemId, dto);
  }

  @Delete(':itemId')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteUserItem' })
  remove(@Param('itemId') itemId: string): Promise<void> {
    return this.items.remove(itemId);
  }
}
