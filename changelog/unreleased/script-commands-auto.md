### Fixed

- In auto mode, a command from an agent's script no longer stops on an approval card because it holds a variable, a redirection such as `2>/dev/null`, an escaped quote or a loop. Your own deny and ask rules and your CLI's hooks still apply, and a script or interpreter run still asks while you have such rules. Those rules now also reach a command run through `caffeinate`, `arch`, `script`, `xcrun`, `trap`, a `case` branch or `git -C`, and an `awk` program or git setting that runs a command asks first.
