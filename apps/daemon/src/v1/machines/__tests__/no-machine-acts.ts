import { HomeAsks } from '../services/home-asks.service';
import { MachineActs } from '../services/machine-acts.service';
import { MachineRuns } from '../services/machine-runs.registry';
import { RunHomes } from '../services/run-homes.registry';

/** A Geniro whose every chat is its own. */
export const noMachineActs = (): MachineActs =>
  new MachineActs(new MachineRuns());

/** A Geniro no chat of which was started from another one. */
export const noHomeAsks = (): HomeAsks =>
  new HomeAsks(new RunHomes({} as never));
