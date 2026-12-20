### Internal

- The repository's cached checks run again when the lint, formatting, TypeScript or test configuration changes (a package's own ESLint config included), when a Storybook file or the light palette a test reads changes, or when a package the background service builds on changes, instead of replaying an earlier pass; the app's build no longer reruns when only the background service changed
- A check that every config file the tools of a cached task read, and every file a test reads, is part of what the cache hashes, found from the files themselves and not from a list
- A map from a task to its rule, first files and tests, a short README for the two largest code folders, and checks that their links and the rules' file patterns stay valid
- A script that times each step of the full check, with its output kept in a log file
- The background service's tests that boot it on a profile copied from another one run as three files side by side instead of one, so its test run ends sooner when the Mac has idle cores; the CPU time it uses stays the same
