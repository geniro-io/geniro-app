### Fixed

- **Scheduled tasks:** a run no longer starts in a worktree of the wrong folder when its project, or the project's folder, is changed while the run is being prepared; the run is marked failed and says why

### Internal

- A test of answers waiting for an agent no longer fails when a neighbouring test leaves its own timer running
