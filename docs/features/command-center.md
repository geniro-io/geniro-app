# 🛰️ Manager and Inbox

<img src="../screenshots/command-center.png" alt="The Chats page: the Inbox as a stack of cards above the Manager row, threads whose rows say what they ask, and the manager's chat open beside them" width="100%">

Everything that waits on you and one agent that runs your threads, both on the **Chats** page.

## Inbox

- **A stack of cards at the top of your chats.** The top card says who asks and what, how long it has waited, the golden number of everything that needs you and, in grey, what can wait. The edges under it are the next cards. The stack scrolls away with the list and never changes while you scroll; under **Waiting** and **Working** it is one line.
- **A press only opens the card.** Nothing is sent from the list. Press an answer in the stack and the card opens with that answer marked; it goes when you press **Send answer**. An answer you had already begun is never replaced.
- **One card at a time.** The open card shows the question, an approval, a finished or failed thread with its report, or one of your own items, with its actions: answer in your own words or with pictures, **Reply**, **Retry**, **Approve**, **Decline**, **Dismiss**, **Archive** with Undo, **Go to thread**. Move with the arrows, ← and → or a swipe. Once a card is dealt with, the next one comes up; after the last one the Inbox closes and the list says **All clear**. A finished or needs-decision card's **Reply** can hold a [suggested reply](chats.md) in grey; **Tab** takes it and **Esc** hides it, and a second **Esc** closes the Inbox. Switch suggested replies off on the Mac and it goes from an open **Reply** too, on every device.
- **What waits, in order.** Questions and approvals, decisions, failures, your own items, finished threads you have not opened. Memory entries, lessons, knowledge changes, agent sign-ins and updates come last: they can wait and are not in the number. So do finished threads from before Geniro kept track of what you have read. A finished thread leaves the Inbox once you open it, on any device; a decision or a failure stays until you deal with it.
- **What an agent recorded stands on the card.** "Needs your decision" with the one thing to decide, or "No action needed from you"; the message its agent marked as the answer, its pages by kind with the one to open first marked **Main**, and the whole report behind **Show full report**. Once you reply, the card stops asking and shows **Your reply** and the thread's newest report, marked **Updated**.
- **A reply that did not go out is kept.** Its thread stays in the Inbox as **Not sent**, with what you wrote and **Retry**, also after a reload or a restart, and **Retry** never sends it twice. Very large pictures may not be kept through a reload; the card says so.
- **Hide it when you want just the list.** The cards button before the filter puts the stack away and brings it back; while it is away the button carries the number. Each device remembers its own choice.
- **When something can't be read, it says so.** The stack reads **Inbox did not load** with **Retry**, and no number is shown in place of a wrong one.

## One number

The golden number is the same on the stack, on **Chats**, on **Waiting**, in the title bar (**7 need you**), in a thread's header on the phone and on the Dock. It counts things to do, not threads: two questions of one thread are 2. A press on **7 need you**, or ⇧⌘J, goes to the thread that needs you most; when only your own item or the manager's question waits, it opens the Inbox.

## What each thread asks

- **Its row says it.** A waiting thread's second line reads **Answer**, **Approve**, **Decide**, **Check**, **Merge** or **Retry** and the words of the request instead of its last message; with two requests the row shows a 2. A **Merge** request closes by itself once every pull request of the thread is merged.
- **Yours.** Under **Waiting** you keep your own items: **Add an item**, tick it off, and take it back with **Undo** within five seconds. The manager adds one when you ask it to, and closes only its own. They stay through a restart and on every device.
- **New replies.** At the bottom of **Waiting** stand the threads that answered and ask nothing. They carry a dot and are not in the number.
- **One project at a time.** The list's filter has a **Project** section.

## Manager

- **Talk in plain words.** The **Manager** row is always first in your chats, one conversation for the whole app. Write "ask billing and cache to rebase on main" and it works out which threads you mean, sends them one message in a single step, and asks back when a name is ambiguous. It never does the work itself: a review, research or a fix goes to a thread, while questions about your threads and the board it answers itself.
- **Answer a thread through it.** "For the webhook queue take exponential" answers that thread's question, and the chat shows **Answered for you: Exponential** with a link to the thread; in the thread the answer reads **You, via Manager** with your own words. It passes on only words you wrote after the question was asked. When they fit several questions, when nothing says which option you mean, or when the answer merges, deletes, publishes, deploys, sends or pays for something, it asks you first. Permission to run a command, secret answers and cards that need your Mac are yours alone.
- **Start threads.** Ask for one and it starts in the project's folder, like a normal chat, after your **Start** (at once when the manager runs in `auto`). It makes no board card unless you ask for one. The thread's card in the manager chat shows its brief and where its start stands, with the reason when it could not start.
- **It speaks only when it has news.** A thread going idle or busy never wakes it. A finished thread is one card with its report, **Reply**, **Go to thread**, **Dismiss** and **Archive**; a thread that finishes again keeps one card with the newest finish. Ask it to tell you when a thread is done and that thread's next finish wakes it once.
- **A thread's question appears there too**, headed by the thread, until you answer it in either place. It is counted once. An answer the thread has not taken yet says that it still waits, and **Not sent** when the thread was stopped first; the thread keeps it with **Resend**.
- **Reviews and notices.** Memory entries, lessons and knowledge changes that wait for your review, agent updates and sign-ins, shared links that need a storage sign-in and memory conflicts each come as one card, with the buttons Settings and Knowledge offer.
- **Threads at work.** The tile in the chat's corner lists the threads at work; press one to open it. The **Monitors** and **Pull requests** chips above the message box also list those of your threads, under each thread's name.
- **What your plugins suggest.** A [plugin](plugins.md) that checks something by itself writes its suggestions here as a numbered list. Answer on the card, or tell the manager "start the second one": it acts on the number, never sees the words, and Start still asks you first.
- **Every project's plugins.** The line above the message box shows how each project stands, by the main figures of its [plugins](plugins.md); a press opens the plugin in the Plugins tab, where all of them stand by project.
- **Archive and restore.** "Archive the docs and release threads" archives exactly those; nothing is deleted, and it never archives a thread on its own. "Restore the thread about unsorted docs" brings one back with its history and tells you what archiving had stopped.
- **Its own agent.** You pick its agent, account, model, effort and approval mode; **New chat** in its header starts a fresh conversation on those settings and deletes the current one, never the threads. Its list of threads and its notes on them survive compaction.
- **Your standing instructions** for it are in **Settings → Instructions → Manager** ("answer in Russian", "never start threads on Fridays").

## A project's own chat

**All projects** in the manager's header, under its name on a phone, lists your projects with how many of their threads wait. Pick one to open that project's chat. Besides changing the project, it reads, writes to, starts and answers the threads of its project, and refuses any other. A finished thread and a question still come to the manager, so you never hear the same news twice.

## On your phone

The same stack, rows, manager and number, in the **Chats** tab. The open Inbox fills the screen and closes with ✕ or back. A dot on **More** says something waits in Settings.
