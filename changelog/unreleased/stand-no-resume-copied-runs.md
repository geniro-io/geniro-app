### Internal

- A thread copied in from another Geniro profile is read-only there: the daemon never continues, wakes or starts a turn of it, and the command center writes nothing into a manager chat copied that way. One copied while it was working still looks like it is working, so a message sent to it waits in the queue and the refusal shows only after Stop
- A test stand's daemon continues or wakes no thread after a restart, starts no board card and no scheduled task by itself (Run now still works) and restores no monitor
- A test stand never runs a thread from a database copied from another profile, even one copied whole
- A test stand can also boot so that its scratch profile runs the way a real profile does
