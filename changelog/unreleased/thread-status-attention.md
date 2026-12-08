### Fixed

- A thread waiting on your answer or approval now shows it in the chat list, Command Center and the Waiting count, even after its agent finished or while a monitor runs
- A thread waiting on a background command shows a still pause in the chat list, as its header does, instead of a spinner that looked frozen
- The orange bar beside an unread thread no longer comes and goes while the thread works; it stays with its unread dot until you open the thread
- A thread that finishes after a monitor woke it (a pull request watch that saw the merge) now sends its notification
- A pull request whose only unfinished check asks for an action, such as a merge queue's, no longer shows failed CI
- A thread row's team icon sits beside the title instead of floating mid-row
