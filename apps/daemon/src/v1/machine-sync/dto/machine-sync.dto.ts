import { createZodDto } from 'nestjs-zod';

import {
  SyncGivenSchema,
  SyncHomeSchema,
  SyncPlaceSchema,
  SyncThereSchema,
} from '../machine-sync.types';

export class SyncPlaceDto extends createZodDto(SyncPlaceSchema) {}
export class SyncHomeDto extends createZodDto(SyncHomeSchema) {}
export class SyncThereDto extends createZodDto(SyncThereSchema) {}
export class SyncGivenDto extends createZodDto(SyncGivenSchema) {}
