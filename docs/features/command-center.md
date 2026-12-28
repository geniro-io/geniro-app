# 🛰️ Manager and Needs you

<img src="../screenshots/command-center.png" alt="The Chats page: the Needs you card above the Manager row, threads whose rows say what they ask, and the manager's chat open beside them" width="100%">

Everything that waits on you and one agent that runs your threads, both on the **Chats** page.

## Needs you

- **One card at the top of your chats.** The top card says who asks and what, how long it has waited, the golden number of everything that needs you and, in grey, what can wait. The edges under it are the next cards. The card scrolls away with the list and never changes while you scroll; it is there whatever the list is narrowed to.
- **A press only opens the card.** Nothing is sent from the list. Press an answer on it and the card opens with that answer marked; it goes when you press **Send answer**. An answer you had already begun is never replaced.
- **One card at a time.** Press the card and a window opens with the chat it is about, one line under its name ("Claude asks · acme-api · 9m"), the question, the permission, the report or your own to-do, and the buttons always in the same place at the foot. Answer in your own words or with pictures, **Reply**, **Try again**, or **Open chat**. **Archive** puts the chat away, with Undo; **Hide** puts away only the card, on every device, and the chat stays. The head says where you are, **1 of 4**; move with its arrows, ← and → or a swipe. Once a card is dealt with, the next one comes up; after the last one the window says **All done** until you close it, and the list says **All clear**. A finished or needs-decision card's **Reply** can hold a [suggested reply](chats.md) in grey; **Tab** takes it and **Esc** hides it, and a second **Esc** closes Needs you. Switch suggested replies off on the Mac and it goes from an open **Reply** too, on every device.
- **What waits, in order.** Questions and approvals, replies that did not go out, decisions, failures, your own items. After them comes what can wait, which is not in the number: finished threads you have not opened, memory entries, lessons, knowledge changes, agent sign-ins and updates. A finished thread leaves Needs you once you open it, on any device; a decision or a failure stays until you deal with it.
- **What an agent recorded stands on the card.** **Your decision** with the one thing to decide, or "No action needed from you"; the message its agent marked as the answer, its pages by kind with the one to open first marked **Main**, and the whole report behind **Show full report**. Once you reply, the card stops asking and shows **Your reply** and the thread's newest report, marked **Updated**.
- **A reply that did not go out is kept.** Its thread stays in Needs you as **Not sent**, with what you wrote and **Retry**, also after a reload or a restart, and **Retry** never sends it twice. Very large pictures may not be kept through a reload; the card says so.
- **Hide it when you want just the list.** **Needs you card**, a switch in the button beside the list's title, puts the card away and brings it back; while it is away that button carries the number. Each device remembers its own choice.
- **When something can't be read, it says so.** The card reads **Needs you did not load** with **Retry**, and no number is shown in place of a wrong one.

## One number

The golden number is the same on the card, on **Chats**, on **Needs you** in the list's button, in the title bar (**7 need you**), in a thread's header on the phone and on the Dock. It counts things to do, not threads: two questions of one thread are 2. It counts questions, permissions, decisions, failed chats, answers and replies that did not go out and your own items, never a chat that only finished.

On the Mac, point at **7 need you** or press it for the list of what it counts: each line names the chat, what it asks and how long it has waited, and a press opens the chat, or its card in Needs you for your own item, the manager's question and a reply that did not go out. **Open Needs you** is at its foot; Esc or a press outside closes it. ⇧⌘J goes straight to the thread that needs you most; when only your own item or the manager's question waits, it opens Needs you. On the phone a press on the number goes to that thread.

## What each thread asks

- **Its row says it.** A waiting thread's second line reads **Answer**, **Allow**, **Decide**, **Check**, **Merge** or **Try again** and the words of the request instead of its last message; with two requests the row shows a 2. A **Merge** request closes by itself once every pull request of the thread is merged.
- **My to-dos.** With the list narrowed to **Needs you** you keep your own items: **Add an item**, tick it off, and take it back with **Undo** within five seconds. The manager adds one when you ask it to, and closes only its own. They stay through a restart and on every device.
- **New replies.** At the bottom of the same list stand the threads that answered and ask nothing. They carry a dot and are not in the number.
- **One project at a time.** The list's button has a **Project** section.

## Manager

- **Talk in plain words.** The **Manager** row is always first in your chats, one conversation for the whole app. Write "ask billing and cache to rebase on main" and it works out which threads you mean, sends them one message in a single step, and asks back when a name is ambiguous. It never does the work itself: a review, research or a fix goes to a thread, while questions about your threads and the board it answers itself.
- **Answer a thread through it.** "For the webhook queue take exponential" answers that thread's question, and the chat shows **Answered for you: Exponential** with a link to the thread; in the thread the answer reads **You, via Manager** with your own words. It passes on only words you wrote after the question was asked. When they fit several questions, when nothing says which option you mean, or when the answer merges, deletes, publishes, deploys, sends or pays for something, it asks you first. Permission to run a command, secret answers and cards that need your Mac are yours alone.
- **Start threads.** Ask for one and it starts in the project's folder, like a normal chat, after your **Start** (at once when the manager runs in `auto`). It makes no board card unless you ask for one. The thread's card in the manager chat shows its brief and where its start stands, with the reason when it could not start.
- **It speaks only when it has news.** A thread going idle or busy never wakes it. The chats that wait on you stand in its message as one list, a line each: the chat, what it asks or what came of it, and one button. **Decide**, **Check**, **Merge** and **Open** on a failed chat open that chat's card in Needs you; **Open** on a finished one opens the chat, with its whole report and pages. **Reply**, **Archive**, **Hide** and **Try again** are in the row's ⋯, and a reply is written right under the row. A chat you have dealt with folds to its name and what became of it; one that finishes again keeps one row with the newest finish. Ask it to tell you when a thread is done and that thread's next finish wakes it once.
- **A thread's question appears there too**, headed by the thread, until you answer it in either place, and then shows that answer on every device. It is counted once.
- **Reviews and notices.** Memory entries, lessons and knowledge changes that wait for your review, agent updates and sign-ins, shared links that need a storage sign-in and memory conflicts each come as one card, with the buttons Settings and Knowledge offer.
- **Chats at work.** The chip above the message box counts the chats at work; press it for the list, and a chat in it to open that chat. The **Watching** and **Pull requests** chips beside it also list those of your chats, under each chat's name.
- **What your plugins suggest.** A [plugin](plugins.md) that checks something by itself writes its suggestions here as a numbered list. Answer on the card, or tell the manager "start the second one": it acts on the number, never sees the words, and Start still asks you first.
- **Every project's plugins.** The line above the message box has one button per project: a check when all its [plugins](plugins.md) are fine, or how many need a look; what does not fit is a swipe sideways away. A press opens **Details** at that project's plugins, with their figures.
- **Archive and restore.** "Archive the docs and release threads" archives exactly those; nothing is deleted, and it never archives a thread on its own. "Restore the thread about unsorted docs" brings one back with its history and tells you what archiving had stopped.
- **Your own agent as the Manager.** The list where you pick who it runs on also has your saved agents, all but those of a single project. Pick one and the Manager takes its name, face, instructions, model, account and connections. The Manager's rules stay on top: it still hands work to threads and calls no other agent, and between its permissions and the agent's the stricter one counts, so an agent that asks first never becomes freer. Change the agent's instructions, name, picture or connections later and the Manager follows from its next message; its model, account and permissions change in the Manager's own message box. Delete the agent and the Manager carries on with what it last knew. The agent's backups are not used here. To put another agent in its place, **Start over**.
- **Or a plain agent app.** You pick its agent app, account, model, thinking level and permissions; **Start over** in its header's ⋯, on the Mac and on the phone, starts a fresh conversation on those settings and deletes the current one; the chats stay. Its list of threads and its notes on them survive compaction.
- **Your standing instructions** for it are in **Settings → Instructions → For the Manager only** ("answer in Russian", "never start threads on Fridays").

## One manager for every project

The manager's header has no project list: it is always about all of your projects. A project's own chat opens from **Change with chat** on the [project's page](task-board.md).

## On your phone

The same card, rows, manager and number, in the **Chats** tab. In the manager's list the whole row is the press, and its ⋯ opens a sheet from below. The Needs you window is a full page with its buttons at the foot, above the keyboard while you type, and closes with ✕ or back. **Archive** and **Hide** are in its ⋯. A dot on **Settings** says something waits there.
