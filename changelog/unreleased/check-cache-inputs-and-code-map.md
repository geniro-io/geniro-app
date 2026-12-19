### Internal

- The repository's cached checks run again when the lint, formatting, TypeScript or test configuration changes, when a Storybook file or the light palette a test reads changes, or when a package the background service builds on changes, instead of replaying an earlier pass; the app's build no longer reruns when only the background service changed
- A map from a task to its rule, first files and tests, a short README for the two largest code folders, and checks that their links, the rules' file patterns and the files a test reads stay valid
- A script that times each step of the full check, with its output kept in a log file
- The background service's tests that boot it on a profile copied from another one run as three files side by side instead of one, so its test run ends sooner when the Mac has idle cores; the CPU time it uses stays the same
