### New

- **Pull requests:** GitLab merge requests show wherever GitHub pull requests do

  A thread that opens a merge request with `glab mr create` or a `git push` that asks for one now shows it as `!42` on the chip above the message box, in the side panel, the thread list, search, the command center and its board card, with the same state, draft mark and pipeline as on GitLab. It works for gitlab.com and your own GitLab server, through your own `glab` login; a card moves to Done when its merge request is merged, and a thread analysis reads the merge request's pipelines and review threads.

### Improved

- **Pull requests:** when `gh` or `glab` is missing or not signed in, the pull request's row says what is missing and offers a button that runs the fix in Terminal

### Fixed

- **Pull requests:** a pull request whose title could not be read no longer shows its number twice in the side panel
