# ⌨️ Keyboard shortcuts

Geniro uses the keys Claude Code's desktop app uses. ⌘/ (or Help → Keyboard Shortcuts, or Settings → General) lists every one.

| Keys                     | What they do                                                           |
| ------------------------ | ---------------------------------------------------------------------- |
| ⌘N                       | New thread                                                             |
| ⌘W                       | Close the open thread; with none open, close the window                |
| ⇧⌘W                      | Close the window                                                       |
| ⇧⌘] / ⇧⌘[ , ⌃Tab / ⌃⇧Tab | Next / previous thread in the chat list                                |
| ⌘1…⌘9                    | The thread at that place in the chat list                              |
| ⇧⌘J                      | Next thread waiting on you                                             |
| ⌥⌘A / ⌥⌘R                | Archive / rename the open thread                                       |
| ⌘↑ / ⌘↓                  | Top of the conversation / latest message                               |
| ⌘F                       | Find in the open thread                                                |
| ⌘K, ⇧⌘K, ⇧⌘F             | Search chats                                                           |
| C                        | New task, on the task board                                            |
| ⌘B                       | Show or hide the chat list beside the open thread, at any window width |
| ⌘J or ⌃`                 | Show or hide the terminal                                              |
| ⇧⌘B                      | Show or hide the thread's browser                                      |
| ⌘,                       | Settings                                                               |
| ⇧⌘H                      | Go to the message field                                                |
| ⇧⌘M, ⇧⌘I, ⇧⌘E            | Mode, model and effort (one menu in Geniro)                            |
| ⌘D                       | Dictate: press to start and stop, or hold to talk                      |
| Tab or →                 | Put the suggested reply in the empty message field                     |
| ↩ / ⇧↩                   | Send / new line                                                        |
| Esc                      | Stop the agent, from the message field while it works                  |
| ⌥⌘L                      | Debug log                                                              |

Keys typed in the message field, any other text field and the terminal stay theirs: Esc and the caret keys act there as before. The one exception is an empty message field that shows a [suggested reply](chats.md): there Tab and → take it and Esc hides it, so Esc stops a working agent only on the next press. While a page in the in-app browser has the keyboard, ⇧⌘B, ⌘J, ⌘K and ⌘1…⌘9 still act in Geniro unless the page uses the key itself. In the browser’s own window they bring the main window forward and act there.

**Where Geniro differed and now matches Claude Code:** ⌘W used to close the window and now closes the open thread first; ⌘J used to jump to the next waiting thread and now opens the terminal, with the jump on ⇧⌘J; Esc in the message field now stops a working agent. ⌘K stays chat search (Claude Code opens its command palette there) and ⇧⌘F stays search across chats (Claude Code's files panel).

**Not carried over, because Geniro has no such feature:** reopening a closed session (⇧⌘T), split view, side chat (⌘;), the files panel and ⌘P, rewinding to an earlier message (Esc Esc), the transcript view toggle (⌃O), sending a task to the background (⌃B), Fast mode (⌥⌘F), forking a session, pinning, marking read or unread and copying a session link by key, picking an environment (⌥⌘1…9), and queueing with ⌘↩ (in Geniro ⌘↩ sends). The CLI's own keys (Shift+Tab for modes, ⌥P, ⌥T, ⌥O) are terminal keys and stay in the CLI.
