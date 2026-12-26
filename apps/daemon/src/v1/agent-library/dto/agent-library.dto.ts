import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  AgentLibraryMigrationReportSchema,
  CreateSavedAgentSchema,
  LibraryPlacesSchema,
  SavedAgentListSchema,
  SavedAgentWireSchema,
  SaveSavedAgentSchema,
} from '../agent-library.types';

/** The wire shape under no name of its own, which a response's root may not have. */
export class SavedAgentDto extends createZodDto(
  z.object(SavedAgentWireSchema.shape),
) {}
export class SavedAgentListDto extends createZodDto(SavedAgentListSchema) {}
export class CreateSavedAgentDto extends createZodDto(CreateSavedAgentSchema) {}
export class SaveSavedAgentDto extends createZodDto(SaveSavedAgentSchema) {}
export class LibraryPlacesDto extends createZodDto(LibraryPlacesSchema) {}
export class LibraryMigrationReportDto extends createZodDto(
  z.object({ report: AgentLibraryMigrationReportSchema.nullable() }),
) {}
export class SavedAgentRemovedDto extends createZodDto(
  z.object({ deleted: z.boolean() }),
) {}
