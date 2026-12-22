### Internal

- **Tests:** a busy machine fails far fewer healthy tests

  A test's time limit counts its worker's own heartbeats instead of the clock, so a starved test is not taken for a hung one, and one timeout no longer fails the rest of its file. A wait inside a test lasts as long as the test does instead of one second. The specs that boot the real daemon compile it once per run, and the stand script tests wait for the event itself instead of a number of tries.

- **Checks:** `pnpm full-check` takes less processor time

  UI spec files share worker processes, as the daemon's already did, each on a fresh page and fresh globals. The two app suites split the cores instead of each taking all of them, ESLint runs on four threads, and the script tests are cached.
