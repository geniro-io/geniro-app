import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  CloseCloudsSchema,
  ClosedCloudsSchema,
  CloudKeySchema,
  CloudModelsSchema,
  CloudPlaceReadingSchema,
  CloudPlacesSchema,
  RemoteWorkConfigSchema,
} from '../chat.types';

/** The setting Electron main pushes; replaces whatever the daemon held. */
export class RemoteWorkConfigDto extends createZodDto(RemoteWorkConfigSchema) {}

export class CloudKeyDto extends createZodDto(CloudKeySchema) {}

export class CloseCloudsDto extends createZodDto(CloseCloudsSchema) {}

export class ClosedCloudsDto extends createZodDto(ClosedCloudsSchema) {}

export class CloudPlaceReadingDto extends createZodDto(
  CloudPlaceReadingSchema,
) {}

export class CloudPlacesDto extends createZodDto(CloudPlacesSchema) {}

export class CloudProfileQueryDto extends createZodDto(
  z.object({ configDir: z.string().min(1).optional() }),
) {}

export class CloudModelsDto extends createZodDto(CloudModelsSchema) {}
