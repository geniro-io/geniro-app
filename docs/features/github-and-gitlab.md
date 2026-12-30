# 🐙 GitHub and GitLab accounts

Agents push code and open pull requests from your own account. Geniro uses the logins that GitHub's `gh` and GitLab's `glab` keep on your Mac: it stores none of its own and never reads a token.

- **Sign in without a terminal.** Setup's second step, **Connect your code**, and **Settings → GitHub and GitLab** sign you in the same way. Press **Sign in** and Geniro shows a one-time code; **Copy code and open GitHub** copies it and opens the page that asks for it. The account appears by itself once GitHub has accepted the code. **Cancel** ends a sign-in, and one nobody finishes ends after 15 minutes.
- **What you already have is there.** Accounts you signed in to in Terminal show by themselves, also when you come back to the window after signing in there. **Later** and **Continue** go past the step without a sign-in.
- **Several GitHub accounts.** **Add account** signs in to another one beside the first. The **Default** one is the account `gh` works as, in Terminal and for your agents, and adding an account does not change it, unless GitHub no longer accepts that one: the new account then takes its place.
- **Several GitLab servers.** **Add server** takes gitlab.com or your company's own address, one account for each server; the address of a repository decides which one is used. A server too old for one-time codes asks for an access token instead: **Create one** opens the page that makes it, and Geniro hands it to `glab` once and keeps no copy.
- **The tools install themselves.** When `gh` or `glab` is missing, **Install and sign in** installs it with Homebrew and goes on to the sign-in. An older `gh` offers **Update** once you have several accounts. On a Mac without Homebrew the button opens the tool's own page.
- **Signed out is said only when it is so.** An account the server no longer accepts reads **Signed out**, with **Sign in** beside it. Without a network it reads **Couldn't check**.
- **A warning before the work starts.** **Run task** says when you are not signed in where the task's code lives, and signs you in right there. It never holds the run, and says nothing about a server it does not know or a task that opens no pull request.
- **Signing out** asks first, because it signs `gh` or `glab` out in Terminal too.

On a [paired phone](your-phone.md) you can sign in by the code, install the tools and see every account. Signing out and pasting an access token stay on your Mac.
