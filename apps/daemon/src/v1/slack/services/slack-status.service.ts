import { Injectable } from '@nestjs/common';

import type { SlackStatus } from '../slack.types';
import { SlackCompanyService } from './slack-company.service';
import { SlackConnectionService } from './slack-connection.service';
import { SlackSetupService } from './slack-setup.service';

/** The connection with the ways to it, as every route of the setup answers. */
@Injectable()
export class SlackStatusService {
  constructor(
    private readonly connection: SlackConnectionService,
    private readonly setup: SlackSetupService,
    private readonly company: SlackCompanyService,
  ) {}

  async read(): Promise<SlackStatus> {
    const status = await this.connection.status();
    return {
      ...status,
      setup: this.setup.current(),
      company: await this.company.view(status),
    };
  }
}
