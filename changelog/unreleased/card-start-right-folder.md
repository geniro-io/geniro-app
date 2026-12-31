### Fixed

- **Tasks:** a task no longer starts in a worktree of the old folder when its folder is changed while it is starting: it says why, and the next start works in the new folder
- **Tasks:** a task you already began keeps its own worktree and its work when the project is given another folder; before, a worktree with nothing uncommitted was replaced with one of the new folder, and the same chat went on without the files it had made
- **Tasks:** when a task you run is refused, the reason stands once, in the open Run window; it moves to the task's page when you close the window
