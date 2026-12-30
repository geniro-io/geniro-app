import { createZodDto } from 'nestjs-zod';

import {
  GivenLoginSchema,
  LoginsForgottenSchema,
  LoginsThereSchema,
  MachineSetupsSchema,
  OwnerClockSchema,
  SetupCodeSchema,
  SetupPressSchema,
  UnendedSignInsSchema,
} from '../machine-setup.types';

export class MachineSetupsDto extends createZodDto(MachineSetupsSchema) {}
export class SetupPressDto extends createZodDto(SetupPressSchema) {}
export class SetupCodeDto extends createZodDto(SetupCodeSchema) {}
export class LoginsThereDto extends createZodDto(LoginsThereSchema) {}
export class GivenLoginDto extends createZodDto(GivenLoginSchema) {}
export class OwnerClockDto extends createZodDto(OwnerClockSchema) {}
export class LoginsForgottenDto extends createZodDto(LoginsForgottenSchema) {}
export class UnendedSignInsDto extends createZodDto(UnendedSignInsSchema) {}
