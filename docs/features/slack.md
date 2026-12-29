# 💬 Slack

Start an agent with a message in Slack, and answer it there. Open **Settings → Slack**.

- **An app of your own.** **Open Slack** opens Slack's page for a new app with everything filled in. Create it in your workspace, install it, make an app token, and paste the two tokens into Geniro. They stay in your Keychain. There is no Geniro server and no shared Geniro app in between: your Mac connects to Slack directly.
- **Only you.** After connecting, Geniro shows a one-time code. Send it to the bot in a direct message, and from then on Geniro listens to you alone. Anyone else who writes to the bot, mentions it or presses its buttons is ignored. The code works for ten minutes; **Change** gives a new one. A new person starts afresh: threads and requests of the one before stay in Geniro.
- **Where messages start work.** Add your direct messages, or a channel the bot was added to, and choose the project, the agent or team, and what it may do without asking. New places ask first. Each has one project. A place you switch off or delete takes nothing more from Slack, replies and buttons in its old threads included; its chats stay in Geniro.
- **A message is a chat.** Write to the bot, or mention it in a channel you added. Geniro opens a chat in that project, in [its own copy of the code](task-board.md), and answers in the thread under your message. A project without git has no copies: its chats work in the project's folder itself. Reply in the thread to go on with the same chat; in a channel, mention the bot each time. Once the chat's copy of the code is gone, for one because you archived the chat, go on with it in Geniro. Files are not passed on.
- **Answer from Slack.** The agent's questions come with buttons, or you answer in your own words. When it needs permission, you see the whole command with **Allow** and **Deny**, for that one request. What Slack cannot show whole, and anything secret, waits for you in Geniro, and the thread says so. The result comes back to the same thread.
- **The same chat in Geniro.** It stands in your chat list like any other, on your phone too. A turn you wrote to in Geniro is answered in Geniro alone; your next reply in Slack starts a turn that is answered there again.
- **Only while Geniro is open.** While the Mac sleeps or Geniro is closed, nothing is received, and Slack may not send all of it later. What does arrive more than ten minutes after you wrote it does not start by itself: the bot asks whether to run it.
- **After a lost connection** an answer or a card can stand in the thread twice. Either copy's buttons work, and the first press counts.
- **Everything the agent says there is in Slack.** Its answers, questions and the commands it asks about are kept by your workspace as any other message, and people in a channel can read them.
- **Several Macs** need an app each. Slack gives every message to only one of the Macs connected with the same app, and the page tells you when Slack reports another connection.
- **Disconnect** forgets the tokens, who you are and the places. The chats stay. Delete the app itself in Slack.
- Slack is set up on the Mac; a paired phone says so.
