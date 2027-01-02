import { createZodDto } from 'nestjs-zod';

import {
  SyncErasedSchema,
  SyncEraseSchema,
  SyncGivenSchema,
  SyncPlaceSchema,
  SyncThereSchema,
} from '../machine-sync.types';

export class SyncPlaceDto extends createZodDto(SyncPlaceSchema) {}
export class SyncEraseDto extends createZodDto(SyncEraseSchema) {}
export class SyncErasedDto extends createZodDto(SyncErasedSchema) {}
export class SyncThereDto extends createZodDto(SyncThereSchema) {}
export class SyncGivenDto extends createZodDto(SyncGivenSchema) {}
