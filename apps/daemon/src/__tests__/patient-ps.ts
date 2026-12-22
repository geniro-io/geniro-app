import type * as runPsModule from '../v1/agents/utils/run-ps';

type RunPs = typeof runPsModule;

/**
 * `run-ps` without its deadline, for a spec that reads the real process table:
 * on a loaded Mac a listing outlasts the seconds the daemon gives it, and the
 * daemon then rightly acts on nothing. The test's own limit bounds the read.
 */
export function patientPs(actual: RunPs): RunPs {
  return {
    ...actual,
    runPs: (args, maxBuffer) => actual.runPs(args, maxBuffer, 0),
  };
}
