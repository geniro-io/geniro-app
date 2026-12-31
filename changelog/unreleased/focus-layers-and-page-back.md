### Fixed

- Answering a docked question with the keyboard moves focus to the next waiting card, or to the message box once none waits, instead of the top of the window.
- A button working on its press, such as Retry on the "Not connected" line, keeps the keyboard focus while it works and is still named to screen readers.
- On a phone, a sheet opened over a full-screen window, such as Time in New schedule, no longer shrinks the window and brings the tab bar back; the tab bar under a window or a sheet is dimmed with it, and pressing a tab still closes them.
- On a phone, Back closes a full-screen agent artifact at once, even after the artifact turned its slides; the artifact's own Previous buttons still turn them back.

### Internal

- A test of agent artifact edits no longer fails when the temporary folder's random name happens to hold the word it edits.
