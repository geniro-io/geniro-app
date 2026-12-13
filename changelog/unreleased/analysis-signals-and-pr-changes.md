### Improved

- Agents record more of what goes wrong in a thread: when you correct something they told you, and when work stood still and cost time. Every analysis reads these records first

### Fixed

- A thread with a pull request keeps its changed-files chip after its folder is gone or its work is merged: the files and diffs are then read from GitHub or GitLab, and when they cannot be read it says why
- The system analysis no longer counts requests you give the Command Center as corrections, which put that thread at the top of the troubled ones
- Thread and team analyses you start are counted in the usage figures instead of always being listed as never used
