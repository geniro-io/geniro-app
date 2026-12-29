import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Optional } from '@nestjs/common';

import type { Run } from '../../runs/entity/run.entity';
import type {
  CloseClouds,
  ClosedClouds,
  UnfinishedCloudChat,
} from '../chat.types';
import { RunDao } from '../dao/run.dao';
import { readCloudState } from '../utils/cloud-state';
import { ChatService } from './chat.service';
import { CloudChatsService } from './cloud-chats.service';
import { ProfileIdentityService } from './profile-identity.service';

/**
 * Turns remote work off, or takes the cloud key away, once no agent is left
 * working there out of sight. Until every stop is confirmed nothing is changed.
 */
@Injectable()
export class CloudClosingService {
  constructor(
    private readonly clouds: CloudChatsService,
    private readonly chats: ChatService,
    private readonly runs: RunDao,
    private readonly em: EntityManager,
    @Optional() private readonly profiles?: ProfileIdentityService,
  ) {}

  async close({ what, shown, sure }: CloseClouds): Promise<ClosedClouds> {
    const agents =
      what === 'key' ? this.clouds.agentsOfKey() : this.clouds.agents();
    const reopen = this.clouds.shut(agents);
    try {
      const found = await this.unfinished(agents);
      if (found.some(({ runId }) => !shown.includes(runId))) {
        return { closed: false, chats: found };
      }
      await Promise.all(found.map((chat) => this.stop(chat)));
      const left = await this.unfinished(agents);
      if (
        left.length > 0 &&
        !(sure && left.every(({ stop }) => stop === 'unconfirmed'))
      ) {
        return { closed: false, chats: left };
      }
      await Promise.all(left.map(({ runId }) => this.clouds.forgetStop(runId)));
      if (what === 'key') {
        await this.clouds.removeKey();
      } else {
        this.clouds.setEnabled(false);
      }
      return { closed: true, chats: [] };
    } finally {
      reopen();
    }
  }

  private async stop({ runId, stop }: UnfinishedCloudChat): Promise<void> {
    if (stop === 'working') {
      await this.chats.cancel(runId);
    } else {
      await this.chats.watchCloud(runId, { ended: true });
    }
    await this.clouds.turnEnd(runId);
  }

  private async unfinished(
    agents: readonly string[],
  ): Promise<UnfinishedCloudChat[]> {
    const listed = await this.runs.listUnfinishedInCloud(this.em.fork());
    const own = this.profiles ? await this.profiles.ownedOf(listed) : listed;
    return own.flatMap((run) => this.wireOf(run, agents));
  }

  private wireOf(run: Run, agents: readonly string[]): UnfinishedCloudChat[] {
    const agent = readCloudState(run.remoteState)?.agent;
    const cloud = this.clouds.wireOf(run);
    return agent === undefined || !agents.includes(agent) || cloud === null
      ? []
      : [
          {
            runId: run.id,
            title: run.title,
            cloud,
            stop: run.status === 'running' ? 'working' : 'unconfirmed',
          },
        ];
  }
}
