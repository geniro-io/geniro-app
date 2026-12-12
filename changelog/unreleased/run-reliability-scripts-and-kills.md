### Improved

- When an agent's script fails partway, it is told which of its calls already took effect, so it repeats only the ones that did not
- One failing tool inside an agent's script now raises one automatic flag instead of two

### Fixed

- Agents can no longer stop processes by name with `pkill` or `killall`, which could end another thread's or app's processes
