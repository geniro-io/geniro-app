### Fixed

- Commands an agent runs from a script and in a monitor read unquoted words as bash does again: an unmatched `*.log` is passed on as written instead of stopping the command, and an unquoted `$var` is split into words. Your `~/.zshenv` still applies.
