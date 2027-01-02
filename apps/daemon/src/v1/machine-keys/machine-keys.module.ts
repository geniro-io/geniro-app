import { Module } from '@nestjs/common';

import { MainOnlyGuard } from '../../auth/main-only.guard';
import { AgentsModule } from '../agents/agents.module';
import { ProcessRegistry } from '../agents/services/process-registry';
import { secretsPlaceOf } from '../agents/utils/secrets-place';
import { MachineKeysController } from './controllers/machine-keys.controller';
import {
  MACHINE_KEY_AGENTS,
  MACHINE_SECRETS_PLACE,
} from './machine-keys.types';
import { MachineKeys } from './services/machine-keys.service';
import { keyAgents } from './utils/key-agent';

/** Geniro's own SSH keys. Electron main runs `ssh`; what it signs with is kept and handed over here. */
@Module({
  imports: [AgentsModule],
  controllers: [MachineKeysController],
  providers: [
    MainOnlyGuard,
    {
      provide: MACHINE_SECRETS_PLACE,
      useFactory: secretsPlaceOf,
      inject: [ProcessRegistry],
    },
    {
      provide: MACHINE_KEY_AGENTS,
      useFactory: keyAgents,
      inject: [ProcessRegistry],
    },
    MachineKeys,
  ],
})
export class MachineKeysModule {}
