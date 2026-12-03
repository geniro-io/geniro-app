import { createZodDto } from 'nestjs-zod';

import { AgentOptionsConfigSchema } from '../chat.types';

/** The switches Electron main pushes; replaces whatever the daemon held. */
export class AgentOptionsConfigDto extends createZodDto(
  AgentOptionsConfigSchema,
) {}
