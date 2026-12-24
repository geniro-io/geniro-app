### Fixed

- A monitor now runs its command in the same shell as the agent's own commands (zsh), so the variables in your `~/.zshenv` (a custom Docker address, for one) are there; what that file prints is left out of the monitor's output. As in that shell, an unmatched `*.log` is an error and `$var` is not split into words; run a POSIX script with `sh -c '…'`.
- A team's monitors no longer share one limit of 8: each agent's conversation now has its own 8, with at most 24 for the whole thread.
- A memory or lesson title a little over 120 characters is saved instead of refused (up to 160); lists and the memory index show its first 120.
