import { createZodDto } from 'nestjs-zod';

import {
  AppSettingsRevisionSchema,
  AppSettingsSnapshotSchema,
} from '../app-settings.types';

export class AppSettingsSnapshotDto extends createZodDto(
  AppSettingsSnapshotSchema,
) {}

export class AppSettingsRevisionDto extends createZodDto(
  AppSettingsRevisionSchema,
) {}
