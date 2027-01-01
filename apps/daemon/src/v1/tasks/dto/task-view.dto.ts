import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { REPEATED_CREATE_SHAPE } from '../../../utils/repeated-create';
import { hasControlCharacters } from '../../agents/chat.types';
import {
  TASK_VIEW_NAME_MAX,
  TaskViewFilterSchema,
  TaskViewWireSchema,
} from '../tasks.types';

const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(TASK_VIEW_NAME_MAX)
  .refine(
    (value) => !hasControlCharacters(value),
    'must not contain control characters',
  );

export class TaskViewDto extends createZodDto(TaskViewWireSchema) {}
export class ListTaskViewsQueryDto extends createZodDto(
  z.object({ projectId: z.string().min(1) }),
) {}
export class CreateTaskViewDto extends createZodDto(
  z.object({
    id: REPEATED_CREATE_SHAPE.id,
    projectId: z.string().min(1),
    name: nameSchema,
    filter: TaskViewFilterSchema,
  }),
) {}
export class RenameTaskViewDto extends createZodDto(
  z.object({ name: nameSchema }),
) {}
export class TaskViewDeletedDto extends createZodDto(
  z.object({ deleted: z.boolean() }),
) {}
