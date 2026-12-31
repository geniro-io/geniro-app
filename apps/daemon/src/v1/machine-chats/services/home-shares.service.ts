import { Injectable, type OnModuleInit } from '@nestjs/common';

import { HomeAsks } from '../../machines/services/home-asks.service';
import { ShareService } from '../../shares/services/share.service';
import { MachineCopiesService } from './machine-copies.service';

/** Shares from this Mac, as its Settings allow, a page an agent published where its chat runs. */
@Injectable()
export class HomeShares implements OnModuleInit {
  constructor(
    private readonly home: HomeAsks,
    private readonly copies: MachineCopiesService,
    private readonly shares: ShareService,
  ) {}

  onModuleInit(): void {
    this.home.answers('share', async (runId, { artifactId, title, asker }) => {
      await this.copies.bringFiles(runId);
      return this.shares.shareForAgent(
        { runId, artifactId, title, asker: { ...asker, runId } },
        false,
      );
    });
  }
}
