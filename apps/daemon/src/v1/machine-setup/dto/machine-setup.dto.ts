import { createZodDto } from 'nestjs-zod';

import {
  GivenLoginSchema,
  LoginsForgottenSchema,
  LoginsThereSchema,
  MachineSetupsSchema,
  OwnerClockSchema,
  SetupPressSchema,
} from '../machine-setup.types';

export class MachineSetupsDto extends createZodDto(MachineSetupsSchema) {}
export class SetupPressDto extends createZodDto(SetupPressSchema) {}
export class LoginsThereDto extends createZodDto(LoginsThereSchema) {}
export class GivenLoginDto extends createZodDto(GivenLoginSchema) {}
export class OwnerClockDto extends createZodDto(OwnerClockSchema) {}
export class LoginsForgottenDto extends createZodDto(LoginsForgottenSchema) {}
