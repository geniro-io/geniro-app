import { createZodDto } from 'nestjs-zod';

import { StartProjectChatSchema } from '../teams.types';

/** The composer settings a project page's chat panel opens its conversation with. */
export class StartProjectChatDto extends createZodDto(StartProjectChatSchema) {}
