---
description: Tests — which tests to write, and a claimed behavior must have an assertion that fails when it breaks
paths:
  - '**/*.spec.ts'
  - '**/*.spec.tsx'
  - "apps/daemon/src/__tests__/**"
  - "apps/ui/src/__tests__/**"
---

# Tests — what to write, and no false pins

## Which tests to write

The bar: without the test a real failure would reach a user in a main flow (desktop or paired phone), lose or corrupt data, open access, or break a migration, the release or a process boundary — and no other test catches it. A test earns its place by pinning one of these; its title says which outcome it protects:

1. A main flow: sending, answering a question or an approval, starting and stopping a run, opening a thread, saving a setting, running a task, signing in, merging; a screen that must not read as working, finished or empty when it failed; what a caller of a daemon route, IPC channel, MCP tool or CLI adapter receives. Where the paired phone takes another branch in such a flow, that branch has its own test.
2. Access and security: auth and desktop-only guards, the pairing gate, Host and Origin checks, IPC remote policies, secret redaction, child-env stripping, the kill guard, the Keychain, path and git hardening — the allowed case and the refused case.
3. Data: what is written, kept, torn down or salvaged; persist-then-emit and `seq`; the storage split.
4. Migrations: every journaled step, every settings migration and the boot specs — forward, re-run and failure.
5. The release process: `scripts/release`, changelog parsing, the release-note guards.
6. Process boundaries: wire and IPC schemas, the generated client, the gateway, each CLI adapter's reading of real CLI output (each distinct output shape is its own behaviour).

- One test per behaviour, at the lowest level that shows it: a rule pinned in its unit or component spec is not pinned again in a page or acceptance spec, which checks the wiring of each main scenario once.
- A fixed bug that meets the bar gets a regression test that fails on the old code; its title says what the user saw.
- Repository guard specs (`catalog-coverage.spec.ts`, `turbo-inputs.test.mjs`, the agent-rules sync) stay.

## Which tests not to write

- Secondary UI details, a fixed bug's included: menu placement, focus moves, labels, hover, ordering, counts on a chip, icons, tones, spacing, animation, a rare state with a small consequence.
- Pins of exact copy, class names or markup. The exception is a contract a rule names: a class that decides a layout jsdom cannot measure (which element scrolls, a truncation against a 360 px overflow), copy a rule records as a user decision, a marker another process parses.
- The exact text of prompts, agent instructions and tool descriptions. Pin that an instruction reaches the case it is for, or a marker or format another process parses (a sentinel line, a JSON key, a tag), never its wording.
- A test whose only assertion is that a mock was called, unless that call is the observable boundary effect (the request sent, the signal, the write) and nothing else pins it.
- Duplicates of one behaviour across component, page and acceptance specs.
- Implementation details: internal call order, cursors, render or request counts — unless a rule names the count as the behaviour ("one request, not N").
- A true duplicate: another case that takes the same path and proves nothing a kept case does not. A case with its own branch, a boundary or an input that once broke is not a duplicate; security, migration and release families keep every case.

## Deleting a test

- A test below the bar may go even when nothing else covers what it checks: unique is not a reason to keep it.
- A test that meets the bar goes only when a named remaining test covers the same behaviour. Read that test, and name it in the pull request; a similar title is not proof. When unsure, break the code in a throwaway copy: the remaining tests must fail.
- When it is unclear whether a test meets the bar, keep it if it guards access, data, migrations, the release or a process boundary, and delete it otherwise.
- Delete with it every helper, fixture and variable only it used.

## No false pins

- A test whose name or comment claims to pin a behavior must fail when that behavior is reverted. For each title and comment, name the assertion that would fail; if none would, fix the assertion or delete the claim.
- Assert the real observable, never a proxy the test fabricated: not a string the spec built itself, not an outcome that holds with the fix deleted. Spy the real key, read the produced value, drive the genuine error path.
- A defensive branch (try/catch, guard) gets a test that enters it, or a later cleanup removes it with a green suite.

## Time, processes, temp files

- The machine may be starved, so time is the usual source of a flaky test. In the daemon and UI suites a test's default limit counts its worker's own heartbeats, not the clock (`vitest.test-limit.ts`), and `vi.waitFor` and `expect.poll` last as long as the test. So a wait names no `timeout`, a hand-written one reads no clock, and a test names a limit only when it outlasts the default on a free machine. A spec that reads the real process table drops the daemon's own deadline on it (`apps/daemon/src/__tests__/patient-ps.ts`).
- The files of those two suites share worker processes (`isolate: false`). A file puts back what it changes in the process (fake timers, `process.env`, the cwd), and mocks a built-in (`node:fs`, …) with a factory spreading `importOriginal`, never `{ spy: true }`, which patches the shared module itself. `vitest.process-state.ts` fails the file that leaves any of it behind, and puts it back before the next one. What each file starts on: the _Specs_ section of its app's guide.
- Every run has a temp directory of its own, removed when it ends (`vitest.tmpdir.ts`), so what a spec leaves in `tmpdir()` never reaches the system one.
