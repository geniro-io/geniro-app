### Improved

- Search by meaning now builds its index on one processor core and rests between steps, so a long chat history indexes more slowly but no longer pushes Geniro to 300–400% of the processor
- Geniro does less work in the background: the task board's check every 20 seconds is several times cheaper, and reading the changed files of a thread's folders runs one git read per folder and at most two folders at once

### Fixed

- The list of changed files no longer adds the lines of a file whose name holds a tab or a quote to the file before it, and those files now show their own changes
