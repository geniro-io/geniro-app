### Fixed

- **Command center:** a thread that only waits on its monitor reads "On a monitor" with the timer, as it does in Chats, and no longer counts as working
- Thread statuses catch up after the connection drops or the window comes back from the background, without a reload
- **Pull requests:** CI state is labelled as CI ("CI running", "CI passing", "CI failing"), refreshes while you look at it, and a failing CI shows on the thread's row in Chats
- **Command center:** each thread in the pull requests list shows its own status beside its name
- A thread's status reads in the same words on its command center card, in its Chats header and row, and in the pull requests list: "Needs your approval", "Needs your answer", "Working", "On a monitor", "Done", "Stopped"
