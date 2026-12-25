### New

- **Pull requests:** when CI fails or a conflict appears on a pull request a thread opened, its agent gets the news and fixes it by itself

  Geniro waits until every check has finished, then sends the thread what failed, on GitHub and GitLab alike. Each open pull request says in one line how it stands: checks running, ready to merge, how many review comments are open. After three tries that did not help, it calls you instead. Switch it off for one pull request, one chat or everywhere in Settings → Git & commits.
