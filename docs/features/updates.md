# 🔄 Updates and What's new

Geniro updates itself from its own public release page, and tells you what changed.

## Stable or Beta

**Settings → General → Updates → Update channel** picks which releases Geniro offers (on the Mac only; a paired phone does not show it). The line under it names the version you run, whether it is a stable or a beta build, and the channel you picked:

- **Stable** (the default, for everyone): tested releases, a few times a month. Each one comes with a release note.
- **Beta**: also a beta after every change merged into Geniro, so you see new features first and may meet rough edges. Betas are numbered after the release they lead to, such as `1.450.0-beta.3`.

Geniro checks for a new version when it starts and every few minutes after (switch **Check for updates automatically** off to check only when you press **Check now**). It never installs by itself: you press **Update now**, then **Restart now**. Agents cut off by the restart carry on by themselves, and a message you sent just before it is given to the agent again, with its pictures, unless the agent's own session is sure to hold it; the agent is told it may have seen it. A paired phone shows where the update stands and may press **Check now**; the update itself is installed on the Mac, and the phone says so.

GitHub limits how often one internet address may ask it for releases, which an office or a VPN can use up. Stable can still be checked then; Beta cannot, so **Check now** says the check was refused instead of calling you up to date.

## Leaving the beta

Switching from Beta back to Stable never installs an older version, since your data may already be in a newer shape. A beta you already downloaded, or that is still downloading, is dropped and never installed. Geniro stays on the beta it runs, takes no more betas, and moves to the first stable release that includes that beta. Until then the Update channel row says so: *You are on 1.450.0-beta.3, newer than the latest stable (1.449.0). Geniro stays on it, gets no more betas, and moves to the next stable release that includes it.*

## What's new

After an update to a stable release, Geniro opens **What's new** in the middle of the window: the versions you moved between, the release's note — a short write-up of what is new, with pictures — and under it **All changes in <version>**, every new feature, improvement and fix folded by kind with a count, each opening to its lines. Releases from before notes existed read as one list per kind, as they always did. A beta update opens nothing.

**Settings → What's new** holds the whole history, offline, with search, a kind filter and a jump to any version:

- On a beta, a **Beta** block on top lists every change since the last stable release.
- Each stable release with a note shows the note above its changes.
- **Earlier releases** folds the older history; a search or a jump opens it.

The text of each GitHub release is the same text the app shows.
