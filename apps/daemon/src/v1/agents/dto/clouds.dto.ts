import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  CloudKeySchema,
  CloudModelsSchema,
  CloudPlacesSchema,
  RemoteWorkConfigSchema,
} from '../chat.types';

/** The setting Electron main pushes; replaces whatever the daemon held. */
export class RemoteWorkConfigDto extends createZodDto(RemoteWorkConfigSchema) {}

export class CloudKeyDto extends createZodDto(CloudKeySchema) {}

export class CloudPlacesDto extends createZodDto(CloudPlacesSchema) {}

export class CloudModelsQueryDto extends createZodDto(
  z.object({ configDir: z.string().min(1).optional() }),
) {}

export class CloudModelsDto extends createZodDto(CloudModelsSchema) {}
