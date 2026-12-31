import {
  Module,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { MainOnlyGuard } from '../../auth/main-only.guard';
import { AgentsModule } from '../agents/agents.module';
import { BrowserModule } from '../browser/browser.module';
import { MachineSyncModule } from '../machine-sync/machine-sync.module';
import { MachinesModule } from '../machines/machines.module';
import { MachineLinks } from '../machines/services/machine-links.service';
import { ProjectsModule } from '../projects/projects.module';
import { SharesModule } from '../shares/shares.module';
import { TasksModule } from '../tasks/tasks.module';
import { TeamsModule } from '../teams/teams.module';
import { MachineExchangeController } from './controllers/machine-exchange.controller';
import { MachinesController } from './controllers/machines.controller';
import { HomeCardDao } from './dao/home-card.dao';
import { MachineCopyDao } from './dao/machine-copy.dao';
import { MachineStartDao } from './dao/machine-start.dao';
import { RemovedCopyDao } from './dao/removed-copy.dao';
import { ChatPermits } from './services/chat-permits.service';
import { CopiedCards } from './services/copied-cards.service';
import { HomeCardsKeeper } from './services/home-cards-keeper.service';
import { HomeDoor } from './services/home-door.service';
import { HomeShares } from './services/home-shares.service';
import { MachineAlertsService } from './services/machine-alerts.service';
import { MachineChatsInterceptor } from './services/machine-chats.interceptor';
import { MachineCodeService } from './services/machine-code.service';
import { MachineCopiesService } from './services/machine-copies.service';
import { MachineExchangeService } from './services/machine-exchange.service';
import { MachineForwardService } from './services/machine-forward.service';
import { MachineOwnChats } from './services/machine-own-chats.service';
import { MachineSocketsService } from './services/machine-sockets.service';
import { MachineStartsService } from './services/machine-starts.service';
import { TravellingFiles } from './services/travelling-files.service';

/** Chats of this Geniro that run on another machine of the user's, and the side of that machine. */
@Module({
  imports: [
    MachinesModule,
    MachineSyncModule,
    BrowserModule,
    AgentsModule,
    TeamsModule,
    ProjectsModule,
    SharesModule,
    TasksModule,
  ],
  controllers: [MachinesController, MachineExchangeController],
  providers: [
    DesktopOnlyGuard,
    MainOnlyGuard,
    MachineCopyDao,
    MachineStartDao,
    HomeCardDao,
    RemovedCopyDao,
    MachineExchangeService,
    CopiedCards,
    MachineCopiesService,
    ChatPermits,
    HomeCardsKeeper,
    HomeShares,
    HomeDoor,
    MachineOwnChats,
    MachineAlertsService,
    MachineSocketsService,
    MachineCodeService,
    TravellingFiles,
    MachineStartsService,
    MachineForwardService,
    { provide: APP_INTERCEPTOR, useClass: MachineChatsInterceptor },
  ],
  exports: [
    MachinesModule,
    MachineCopiesService,
    MachineSocketsService,
    MachineForwardService,
  ],
})
export class MachineChatsModule
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private stopListening?: () => void;

  constructor(
    private readonly links: MachineLinks,
    private readonly copies: MachineCopiesService,
    private readonly sockets: MachineSocketsService,
    private readonly starts: MachineStartsService,
  ) {}

  onApplicationBootstrap(): void {
    this.stopListening = this.links.onChanged(() => {
      void this.copies.closeRemoved();
      this.sockets.sync();
      void this.starts.findUnheard();
    });
  }

  onModuleDestroy(): void {
    this.stopListening?.();
    this.starts.stop();
    this.sockets.stop();
    this.copies.stop();
  }
}
