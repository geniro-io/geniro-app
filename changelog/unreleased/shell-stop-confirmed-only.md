### Fixed

- **Processes:** Stop on a background command no longer stops a process of yours or another thread's that only looks like it. When Geniro cannot confirm that the running process is the thread's own, it stops nothing, keeps the command listed and tells you so.
