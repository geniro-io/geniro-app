import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { RunLocationSchema } from '../../agents/chat.types';
import { CapabilitiesWireSchema } from '../teams.types';

/** Which machine is asked; without one, this Geniro's own. */
export class CapabilitiesQueryDto extends createZodDto(
  z.object({ location: RunLocationSchema.optional() }),
) {}

/**
 * `GET /v1/capabilities` — machine-level feature availability the builder and
 * the chat approval selector read (the claude permission-mode probe).
 */
export class CapabilitiesDto extends createZodDto(CapabilitiesWireSchema) {}
