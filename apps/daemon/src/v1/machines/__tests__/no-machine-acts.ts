import { MachineActs } from '../services/machine-acts.service';
import { MachineRuns } from '../services/machine-runs.registry';

/** A Geniro whose every chat is its own. */
export const noMachineActs = (): MachineActs =>
  new MachineActs(new MachineRuns());
