### Fixed

- **Task board:** autopilot no longer runs several tasks at once in a project folder that is not a git repository, where their agents could overwrite each other's changes: the next task waits and says which thread it waits for, and **Run** warns you first and lets you start anyway
