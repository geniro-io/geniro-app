---
description: Connecting Slack — the user's own app, Slack's command-line tool, a company's app, tokens, Disconnect
paths:
  - "apps/daemon/src/v1/slack/**"
  - "apps/ui/src/renderer/slack/**"
  - "apps/ui/src/renderer/settings/integrations*"
---
# Setting Slack up

## The setup

- The app's tokens never pass through the stdout of Slack's command-line tool: the tool writes what a hook prints to its debug log.
- The tool drops its own copy of the user's sign-in only once Slack revoked both of its tokens, so a cleaned file is the proof that the sign-in was taken back and a deleted one is not. Until Slack confirms it nothing is connected: Slack documents no page to end such a sign-in by hand, so the copy in the tool's own folder is all there is to end it with. That copy is deleted without Slack's word only once Geniro's own tries to end the sign-in have run out. No press goes on without Slack's word that the sign-in is over (user decision): the app that was made is then connected as an app the user has. While the tool is signed in or signing in no app is connected by any way: `SlackConnectionService.connect`, where they all end, refuses before the tokens are used (user decision). The sign-in is kept nowhere else.
- The command's ticket and the code reach the tool as arguments, the one way it takes them: another process of the same user can read them while it runs.
- Events missing from an app the user has cannot be seen from its tokens.

## A company's app

One person makes one Slack app for their company; through it every colleague gets a bot of their own, with no server of Geniro's (user decision).

- The sign-in opens in the user's browser on a press alone and returns to `localhost`: Slack refuses `127.0.0.1`. Its `state` is random and too long to guess. A sign-in for a bot that exists counts only from the person it belongs to: Slack answers "no such app" to anybody else, which would read as deleted.
- **The key** of the sign-in makes, changes and installs apps in the user's name, so it is held no longer than it is needed. The row says there is a key before the Keychain holds it, and before anything is made with it. Both halves are revoked, the refresh token too. Only `revoked: true`, or an answer that the token is over, is Slack's word for it: `invalid_auth` is not, Slack says it of a refused address too.
- **The order**: make, install, cut the bot off from the company's app (user decision: right after it is made, since whoever runs that app could reinstall the bot and read its chats), give the key back, and only then use the bot's tokens. **A bot the company's app may still control is never connected** (user decision), for tokens pasted by hand too. Only Slack's word ends it, and `app_not_found` is none: Slack says it of an app that is only out of reach too.
- **What Slack answered** is read in `SlackApiClient` alone. `apps.managedInstall` gives both tokens inside `api_access_tokens` (seen in a real workspace; the documentation's example leaves the app's out), and `fake-slack-company.ts` answers in that shape. "Slack did not answer" is said only when it did not.
- Slack is never polled: an admin's answer is asked for at a press.

## The Slack app

- Every user has an app of their own, from one manifest (`utils/slack-app.ts`), as a link and as the tool's file: Geniro has no app, client secret or server (user decision). It is declared as an agent (`agent_view`), which is what gives it Slack's sign of work and Stop. A scope added there needs every user to install again, so the check of the granted scopes names what is missing.
- Integrations lists each team with a Slack trigger, nothing else and no button (user decision).
- A token Slack refused removes nothing: the triggers and the conversations stay.
