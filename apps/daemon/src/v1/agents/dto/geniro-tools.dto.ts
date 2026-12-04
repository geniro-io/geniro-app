import { createZodDto } from 'nestjs-zod';

import { GeniroToolsConfigSchema } from '../chat.types';

/** The tools mode Electron main pushes; replaces whatever the daemon held. */
export class GeniroToolsConfigDto extends createZodDto(
  GeniroToolsConfigSchema,
) {}
