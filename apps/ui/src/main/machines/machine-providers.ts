import type { AddMachineInput, MachineKind } from '../../shared/machines';
import type { MachineProvider } from './machine-provider';
import {
  type OwnServerDeps,
  OwnServerProvider,
} from './own-server/own-server.provider';

/** Every way a machine comes to this app, one line each. */
export interface MachineProviders extends Record<
  MachineKind,
  MachineProvider<never>
> {
  'own-server': MachineProvider<AddMachineInput>;
}

export function machineProviders(deps: OwnServerDeps): MachineProviders {
  return { 'own-server': new OwnServerProvider(deps) };
}
