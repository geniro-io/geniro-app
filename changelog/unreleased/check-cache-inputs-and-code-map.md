### Internal

- The repository's cached checks run again when the lint, formatting, TypeScript or test configuration changes (a package's own ESLint config included), when a Storybook file or the light palette a test reads changes, or when a package the background service builds on changes, instead of replaying an earlier pass; the app's build no longer reruns when only the background service changed
- A check that every config file the tools of a cached task read, every file a test reads and every file a config's plugin reads from the repository root (the changelog) is part of what the cache hashes, found by reading those sources and not from a list; a name built while it runs and the Git history a plugin reads are not seen. The Storybook build now also re-runs when the changelog changes
- A map from a task to its rule, first files and tests, a short README for the two largest code folders, and checks that their links and the rules' file patterns stay valid
- A script that times each step of the full check, with its output kept in a log file
- The background service's tests that boot it on a profile copied from another one run as three files side by side instead of one, so its test run ends sooner when the Mac has idle cores; the CPU time it uses stays the same
