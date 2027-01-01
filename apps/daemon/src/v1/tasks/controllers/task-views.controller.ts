import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import {
  CreateTaskViewDto,
  ListTaskViewsQueryDto,
  RenameTaskViewDto,
  TaskViewDeletedDto,
  TaskViewDto,
} from '../dto/task-view.dto';
import { TaskViewsService } from '../services/task-views.service';
import type { TaskViewWire } from '../tasks.types';

@Controller('v1/task-views')
@ApiTags('taskViews')
@ApiBearerAuth()
export class TaskViewsController {
  constructor(private readonly views: TaskViewsService) {}

  @Get()
  @ApiOperation({ operationId: 'listTaskViews' })
  @ZodResponse({ status: 200, type: [TaskViewDto] })
  list(@Query() query: ListTaskViewsQueryDto): Promise<TaskViewWire[]> {
    return this.views.list(query.projectId);
  }

  @Post()
  @ApiOperation({ operationId: 'createTaskView' })
  @ZodResponse({ status: 201, type: TaskViewDto })
  create(@Body() dto: CreateTaskViewDto): Promise<TaskViewWire> {
    return this.views.createOnce(dto);
  }

  @Patch(':viewId')
  @ApiOperation({ operationId: 'renameTaskView' })
  @ZodResponse({ status: 200, type: TaskViewDto })
  rename(
    @Param('viewId') viewId: string,
    @Body() dto: RenameTaskViewDto,
  ): Promise<TaskViewWire> {
    return this.views.rename(viewId, dto.name);
  }

  @Delete(':viewId')
  @ApiOperation({ operationId: 'deleteTaskView' })
  @ZodResponse({ status: 200, type: TaskViewDeletedDto })
  remove(@Param('viewId') viewId: string): Promise<{ deleted: boolean }> {
    return this.views.remove(viewId);
  }
}
