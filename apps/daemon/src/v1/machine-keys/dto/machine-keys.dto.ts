import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  MachineKeyIdSchema,
  MachineKeyLoadSchema,
  MachineKeySchema,
} from '../machine-keys.types';

export class MachineKeyDto extends createZodDto(MachineKeySchema) {}
export class MachineKeyLoadDto extends createZodDto(MachineKeyLoadSchema) {}
export class MachineKeyParamsDto extends createZodDto(
  z.object({ keyId: MachineKeyIdSchema }),
) {}
