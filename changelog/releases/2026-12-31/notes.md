Two urgent fixes: the window no longer goes black in long threads, and Geniro starts on every Mac region again.

## Fixed

- The window no longer goes black or reloads by itself when you open or read a long thread. The version of Electron that Geniro runs on had a fault; this release goes back to the one before it. Tabs of the in-app browser no longer crash for the same reason.
- Geniro starts again on a Mac whose region differs from its language's, such as English (US) with Spain. It stopped with "Invalid language tag".
