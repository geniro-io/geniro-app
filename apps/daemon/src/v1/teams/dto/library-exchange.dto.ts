import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  ExportLibrarySchema,
  ImportLibrarySchema,
  LibraryExchangeKindSchema,
  LibraryExportOptionsSchema,
  LibraryImportedSchema,
  LibraryImportPreviewSchema,
  PreviewLibraryImportSchema,
} from '../library-exchange.types';

export class LibraryExchangeParamsDto extends createZodDto(
  z.object({ kind: LibraryExchangeKindSchema, id: z.string().min(1) }),
) {}
export class LibraryExportOptionsDto extends createZodDto(
  LibraryExportOptionsSchema,
) {}
export class ExportLibraryDto extends createZodDto(ExportLibrarySchema) {}
export class LibraryExportedDto extends createZodDto(
  z.object({ path: z.string() }),
) {}
export class PreviewLibraryImportDto extends createZodDto(
  PreviewLibraryImportSchema,
) {}
export class LibraryImportPreviewDto extends createZodDto(
  LibraryImportPreviewSchema,
) {}
export class ImportLibraryDto extends createZodDto(ImportLibrarySchema) {}
export class LibraryImportedDto extends createZodDto(LibraryImportedSchema) {}
