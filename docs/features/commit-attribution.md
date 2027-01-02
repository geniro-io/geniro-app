# Commits marked by team members

When a Geniro team works on your repository, every commit its members make can say which member made it. You keep your name on your history; the member is named beside you.

## What a marked commit looks like

By default (**Co-author**), you stay the commit's author and committer, and the member is added as a co-author:

```
feat(ui): add the commits list

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Co-authored-by: Tony Stark · Senior Engineer (Dev Team) <engineer.dev-team@agents.geniro.io>
```

The first trailer is written by the agent's own CLI and Geniro leaves it alone. The second one is Geniro's; right after the commit the agent is told on its command's output that Geniro added it, so it does not take the line for a mistake.

## Modes

**Settings → Git and commits → Who is named** picks one of three modes. A project's own choice (**Sign agents’ commits** on its page) wins over the team's (the same row on the team's page), and the team's wins over Settings. **Same as Settings** (on a project, **Same as team or Settings**) follows the level above; Off is a choice of its own.

| Mode | Author | Committer | Message |
| --- | --- | --- | --- |
| **Off** | you | you | as the agent wrote it |
| **Co-author** (default) | you | you | plus one `Co-authored-by` line for the member |
| **Author** | the member | you | as the agent wrote it |

- **Co-author** changes nothing about who is accountable: signatures, DCO sign-offs and CLA checks keep working as they do for your own commits.
- **Author** shows the member at the top of the commit on GitHub and in your git client, but repositories that check DCO sign-offs, CLAs or commit authors may refuse those commits, and GitHub's squash merge lists every member again as a co-author of the squashed commit.
- **Add the CLI and model** (off by default) adds `Geniro-Agent: claude · opus` too (the CLI and the model id the member runs on), for history read outside Geniro.

A team run takes the settings in force when it starts; a change applies to team runs started after it. Only teams from your Teams library are marked: commits you make yourself, chats without a team, teams put together in a chat and old commits are never touched, and Geniro never writes your git config.

## The name and the address

- The name follows a template, `{name} ({team})` by default; `{agent}` and `{model}` are offered too. Commit linters cap a trailer line at 100 characters, and some hooks count bytes, so a line is kept within 100 UTF-8 bytes: a long one drops the team name first, then shortens the member's name with `...`; the address is never cut. The Settings preview shows the exact lines and their length in bytes.
- The address is `<member>.<team>@agents.geniro.io` by default, and a template must contain `{member}`, so each member signs with its own address.
- `geniro.io` is a real domain, the one of Geniro's own site. Whoever owns it can receive mail sent to these addresses, which some sites send to a commit's author, and can register the addresses on a site such as GitHub or Gravatar: your agents' commits could then show an account or a picture you did not choose. To rule that out, set a template on a domain of your own, or one ending in `.invalid`, a reserved name nobody can own.
- Before, the default was `<member>.<team>@agents.geniro.invalid`. Commits made with it are not rewritten and still count as their member's in Geniro. If your settings held exactly that default, they move to the new one; a template or an agent's address you set yourself stays. A team run started before the update signs with the old address to its end.
- Nothing of yours beyond the member's and the team's names, and an address you chose, goes into a commit.

## Avatars

Inside Geniro, a member's commits show its own face: the picture or emoji you gave it, else its initials. The changes screen lists each group's commits with a filter by member (a pull request's list holds every commit up to the newest 500, and a cut list says how many there are), a pull request card shows the faces of the members who committed to it, and a team's Results count each agent's commits (the By agent table and each agent's own Results).

Outside Geniro, a commit holds only a name and an address, and each site or git client looks the picture up by that address. Geniro cannot put a picture into a commit, and the default `@agents.geniro.io` address shows a member's picture there only if the owner of `geniro.io` registers one for it.

To give a member a face there, set **Email on commits** on the agent's own page. Whether the face then shows depends on the site or client, its settings, and whether the member is the commit's author or a co-author (see _Modes_; co-author is the default):

- **A GitHub App's bot address**, `<bot id>+<app name>[bot]@users.noreply.github.com`, with one App for each agent: github.com can show the App's logo for it. The address itself does not carry that logo to GitKraken or GitLab.
- **An address on your own domain that receives mail, registered at Gravatar:**
  - GitKraken can show the picture in a commit's details, for co-authors too; its graph shows the author's.
  - GitLab can show it for authors and co-authors, unless Gravatar is turned off or replaced there.
  - Tower takes authors' and committers' pictures from Gravatar; a member is the author only in **Author** mode.
  - Registering at Gravatar alone does not change what github.com shows. github.com can show the picture of a GitHub account that has the same address.

Where GitKraken finds no picture it draws a pattern; Preferences → UI → "Display author initials" shows initials instead.

## What is not marked

A commit made through an absolute `/usr/bin/git` path, through a git alias (`git ci`, a `[alias]` in your git config) or by a program that does not run `git`, merges and cherry-picks in the co-author mode, commits made by monitors, buttons or plain chats, and commits of a team put together in a chat (it has no library entry to choose for it or to count it under).
