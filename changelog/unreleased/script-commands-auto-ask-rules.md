### Fixed

- In auto mode, a command from an agent's script no longer stops on an approval card just because you have ask rules and Geniro cannot read all of it, such as a loop with arithmetic or a short Python snippet. It still asks when its text names an operation your ask rules list, and nothing changes while you have a deny rule of any kind or in the other approval modes.
