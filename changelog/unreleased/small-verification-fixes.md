### Fixed

- Enter, Escape or Cancel in a rename or comment field leaves the keyboard where you were instead of jumping to the top of the window
- Searching inside a thread marks every word you typed in the results, not only the whole phrase
- An agent searching threads by title finds `%` and `_` as you wrote them, and finds a title in any letter case, Russian included
- The note you write under **Send review** stays after Geniro is reloaded
- A review comment no longer moves onto a copy of its lines after the code changes; when it cannot tell that they are the same lines, as on a GitHub or GitLab diff where they moved, it says Outdated
- When a change to a file is undone, a review comment on it no longer keeps showing what the changed file said
