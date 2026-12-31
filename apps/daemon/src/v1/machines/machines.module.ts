import { Module } from '@nestjs/common';

import { KeptReportDao } from './dao/kept-report.dao';
import { HomeAsks } from './services/home-asks.service';
import { HomeCards } from './services/home-cards.service';
import { KeptReports } from './services/kept-reports.service';
import { MachineActs } from './services/machine-acts.service';
import { MachineClient } from './services/machine-client.service';
import { MachineLinks } from './services/machine-links.service';
import { MachineRuns } from './services/machine-runs.registry';
import { RunHomes } from './services/run-homes.registry';

/** The user's other machines as this daemon reaches them. It knows of no chat; `v1/machine-chats` does. */
@Module({
  providers: [
    MachineLinks,
    MachineClient,
    MachineRuns,
    RunHomes,
    MachineActs,
    HomeAsks,
    HomeCards,
    KeptReportDao,
    KeptReports,
  ],
  exports: [
    MachineLinks,
    MachineClient,
    MachineRuns,
    RunHomes,
    MachineActs,
    HomeAsks,
    HomeCards,
    KeptReports,
  ],
})
export class MachinesModule {}
