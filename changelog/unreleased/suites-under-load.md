### Internal

- **Tests:** the test suites no longer fail when the machine is busy

  A test's time limit counts its worker's own heartbeats instead of the clock, so a starved test is not taken for a hung one, and one timeout no longer fails the rest of its file. The specs that boot the real daemon compile it once per run, and the stand script tests wait for the event itself instead of a number of tries.
