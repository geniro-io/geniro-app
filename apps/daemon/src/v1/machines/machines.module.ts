import { Module } from '@nestjs/common';

import { MachineClient } from './services/machine-client.service';
import { MachineLinks } from './services/machine-links.service';
import { MachineRuns } from './services/machine-runs.registry';

/** The user's other machines as this daemon reaches them. It knows of no chat; `v1/machine-chats` does. */
@Module({
  providers: [MachineLinks, MachineClient, MachineRuns],
  exports: [MachineLinks, MachineClient, MachineRuns],
})
export class MachinesModule {}
