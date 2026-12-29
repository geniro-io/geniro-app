import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  MachineKeyAgentSchema,
  MachineKeyIdSchema,
  MachineKeyLoadSchema,
  MachineKeySchema,
} from '../machine-keys.types';

export class MachineKeyDto extends createZodDto(MachineKeySchema) {}
export class MachineKeyLoadDto extends createZodDto(MachineKeyLoadSchema) {}
export class MachineKeyAgentDto extends createZodDto(MachineKeyAgentSchema) {}
export class MachineKeyAgentParamsDto extends createZodDto(
  z.object({ agentId: MachineKeyAgentSchema.shape.id }),
) {}
export class MachineKeyParamsDto extends createZodDto(
  z.object({ keyId: MachineKeyIdSchema }),
) {}
