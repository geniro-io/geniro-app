import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  ExportLibraryDto,
  ImportLibraryDto,
  LibraryExchangeParamsDto,
  LibraryExportedDto,
  LibraryExportOptionsDto,
  LibraryImportedDto,
  LibraryImportPreviewDto,
  PreviewLibraryImportDto,
} from '../dto/library-exchange.dto';
import type {
  LibraryExportOptions,
  LibraryImported,
  LibraryImportPreview,
} from '../library-exchange.types';
import { LibraryExchangeService } from '../services/library-exchange.service';

/** Agents and teams as files on this Mac's disk, so only the Mac's own window may ask. */
@ApiTags('library-exchange')
@ApiBearerAuth()
@UseGuards(DesktopOnlyGuard)
@Controller('v1/library-exchange')
export class LibraryExchangeController {
  constructor(private readonly exchange: LibraryExchangeService) {}

  /** What a file of this agent or team would hold, and the documents that may go with it. */
  @Get('options/:kind/:id')
  @ApiOperation({ operationId: 'getLibraryExportOptions' })
  @ZodResponse({ status: 200, type: LibraryExportOptionsDto })
  options(
    @Param() params: LibraryExchangeParamsDto,
  ): Promise<LibraryExportOptions> {
    return this.exchange.options(params.kind, params.id);
  }

  @Post('export')
  @ApiOperation({ operationId: 'exportLibrary' })
  @ZodResponse({ status: 200, type: LibraryExportedDto })
  async export(@Body() dto: ExportLibraryDto): Promise<{ path: string }> {
    await this.exchange.exportTo(dto);
    return { path: dto.path };
  }

  /** What an import of this file would write, with nothing written. */
  @Post('preview')
  @ApiOperation({ operationId: 'previewLibraryImport' })
  @ZodResponse({ status: 200, type: LibraryImportPreviewDto })
  preview(@Body() dto: PreviewLibraryImportDto): Promise<LibraryImportPreview> {
    return this.exchange.preview(dto);
  }

  @Post('import')
  @ApiOperation({ operationId: 'importLibrary' })
  @ZodResponse({ status: 201, type: LibraryImportedDto })
  import(@Body() dto: ImportLibraryDto): Promise<LibraryImported> {
    return this.exchange.importFrom(dto);
  }
}
