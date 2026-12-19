### Internal

- The repository's cached checks run again when the lint, formatting or test configuration changes, or when a package the background service builds on changes, instead of replaying an earlier pass; the app's build no longer reruns when only the background service changed
- A map from a task to its rule, first files and tests, a short README for the two largest code folders, and a check that their links and the rules' file patterns stay valid
- A script that times each step of the full check, with its output kept in a log file
- The background service's tests that boot it on a profile copied from another one run as three files side by side instead of one, so its test run finishes in about half the time
