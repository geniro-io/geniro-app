import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';

import { environment } from '../../../environments';
import {
  AGENT_LIBRARY_REPORT_FILE,
  type AgentLibraryMigrationReport,
  AgentLibraryMigrationReportSchema,
} from '../agent-library.types';

/** What the move to saved agents did, until the user has seen it. */
@Injectable()
export class LibraryMigrationReportService {
  private readonly logger = new Logger(LibraryMigrationReportService.name);

  private path(): string {
    return join(environment.userDataDir, AGENT_LIBRARY_REPORT_FILE);
  }

  async read(): Promise<AgentLibraryMigrationReport | null> {
    try {
      return AgentLibraryMigrationReportSchema.parse(
        JSON.parse(await readFile(this.path(), 'utf8')),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(
          `the report of the move to saved agents cannot be read: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return null;
    }
  }

  async dismiss(): Promise<void> {
    await rm(this.path(), { force: true });
  }
}
