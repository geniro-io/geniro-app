import type { PluginRunGate } from '../chats/use-plugin-runs';

/** How many plugin commands one client for projects keeps out at once. */
export const PLUGIN_RUNS_AT_ONCE = 4;

/** Lets at most {@link PLUGIN_RUNS_AT_ONCE} runs out; the rest wait in the order they came, `ahead` ones first. */
export function createPluginQueue(): PluginRunGate {
  const ahead: (() => void)[] = [];
  const line: (() => void)[] = [];
  let out = 0;
  const next = (): void => {
    while (out < PLUGIN_RUNS_AT_ONCE) {
      const leave = ahead.shift() ?? line.shift();
      if (leave === undefined) {
        return;
      }
      leave();
    }
  };
  return (start, options) =>
    new Promise((resolve, reject) => {
      (options.ahead ? ahead : line).push(() => {
        if (!options.wanted()) {
          resolve(null);
          return;
        }
        out += 1;
        start()
          .then(resolve, reject)
          .finally(() => {
            out -= 1;
            next();
          });
      });
      next();
    });
}
