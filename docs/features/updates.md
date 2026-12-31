# 🔄 Updates and What's new

Geniro updates itself from its own public release page, and tells you what changed.

## Stable or Beta

**Settings → General → Which updates** picks which releases Geniro offers (on the Mac only; a paired phone does not show it). The line under **Geniro version** names the version you run and whether it is a stable or a beta build:

- **Stable** (the default, for everyone): tested releases, a few times a month. Each one comes with a release note.
- **Beta**: also a beta after every change merged into Geniro, so you see new features first and may meet rough edges. Betas are numbered after the release they lead to, such as `1.450.0-beta.3`.

Geniro checks for a new version when it starts and every few minutes after (switch **Check automatically** off to check only when you press **Check now**). It never installs by itself: you press **Update now**, then **Restart to update** in the title bar, which opens a small card: the version that is ready, how many chats are working and what the restart does to them, with **Restart now** and **Later**. **Settings → General** opens the same card. When the count cannot be read, the card says only that chats at work stop and go on. Agents cut off by the restart carry on by themselves, and a message you sent just before it is given to the agent again, with its pictures, unless the agent's own session is sure to hold it; the agent is told it may have seen it. A paired phone shows where the update stands and may press **Check now**; the update itself is installed on the Mac, and the phone says so: _Restart Geniro on your Mac to install it._

GitHub limits how often one internet address may ask it for releases, which an office, a VPN or another program on your Mac can use up. Geniro then reads the same releases from GitHub's public download pages, on Stable and on Beta alike. Only when those cannot be read either does **Check now** say the check was refused, instead of calling you up to date.

## Leaving the beta

Switching from Beta back to Stable never installs an older version, since your data may already be in a newer shape. A beta you already downloaded, or that is still downloading, is dropped and never installed. Geniro stays on the beta it runs, takes no more betas, and moves to the first stable release that includes that beta. Until then the **Which updates** row says so: _You are on 1.450.0-beta.3, newer than the latest stable (1.449.0). Geniro stays on it, gets no more betas, and moves to the next stable release that includes it._

## What's new

After an update to a stable release, Geniro opens **What's new in \<version\>** once, on the Mac or on a paired phone, whichever you open first. It holds the main news of every stable release since the one you had, newest first, each with its picture and its whole text: scroll, there is nothing to unfold. A small release between them does not take their place; when an update brings only small changes, they are listed in short. **Got it** closes the window for good, and **All N changes** opens the whole list in Settings. A beta update opens nothing: the next stable release shows everything since the last one.

## After a crash

If Geniro was closed hard while teams were working, the next launch lists those chats, all ticked: untick the ones to leave, then press **Continue N chats**, or **Don't continue** for none. Closing the list answers nothing: the chats keep waiting, and you can go on in any of them by writing in it. What you typed is kept.

If Geniro cannot start, the window says so, with **Retry** and **Copy details**; your chats are safe. If one page breaks, only that page is replaced by **This page broke** with **Reload** and **Copy details**, and the other sections still open. Copied details never hold a token or a key.

**Settings → What's new** holds the whole history, offline, with search and a kind filter. Each version is one short card; **Read more** opens its full note:

- On a beta, a **Beta** block on top lists every change since the last stable release.
- The newest versions come first and open at once; **Show older** adds the next ones, and a search looks through all of them. Press the search field and it lists the versions by month with their dates: pick one to see that version alone, or type a month.
- A version's card names what is new, improved and fixed; the full note opens over the page.

The text of each GitHub release is the same text the app shows.
