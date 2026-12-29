### New

- **Pull requests:** when CI fails or a conflict appears on a pull request a thread opened, its agent gets the news and fixes it by itself

  Geniro waits until the checks have finished, or have not moved for an hour, then sends the chat what failed, on GitHub and GitLab. Each open pull request says in one line how it stands, such as CI running or Ready to merge, with its open review comments under it. Geniro tries up to three times, and calls you sooner if it cannot go on, for example when the agent finishes without pushing a fix. Switch it off for one pull request, one chat or everywhere in Settings → Git and commits.
