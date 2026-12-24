import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { MAC_JOB, MAX_ATTEMPTS, retryDecision } from '../release/mac-retry.mjs';

const RUN = { id: 51594278465, head_branch: 'develop', event: 'push', status: 'completed', conclusion: 'failure', run_attempt: 1 };
const NEWER = { ...RUN, id: 51599680552 };
const NO_MACHINE = [
  { message: 'The job was not acquired by Runner of type hosted even after multiple attempts' },
  { message: 'Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.' },
];
const JOB = { id: 159468175204, name: MAC_JOB, conclusion: 'cancelled', runner_id: 0, runner_name: '' };
const FACTS = { run: RUN, newest: RUN, job: JOB, annotations: NO_MACHINE };
const decide = (change) => retryDecision({ ...FACTS, ...change });

describe('mac-retry', () => {
  it('starts the newest beta again when GitHub had no Mac for it', () => {
    assert.equal(decide({}).retry, true);
  });

  it('leaves a beta alone while a newer release run waits, runs or has ended', () => {
    for (const state of [
      { status: 'pending', conclusion: null },
      { status: 'in_progress', conclusion: null },
      { status: 'completed', conclusion: 'success' },
      { status: 'completed', conclusion: 'failure' },
    ]) {
      const { retry, reason } = decide({ newest: { ...NEWER, ...state } });
      assert.equal(retry, false);
      assert.match(reason, /51599680552 .* is newer/);
    }
  });

  it('leaves a real failure, a finished build, a skipped build and a missing job alone', () => {
    const onMachine = { runner_id: 7, runner_name: 'GitHub Actions 7' };
    for (const job of [
      { ...JOB, ...onMachine, conclusion: 'failure' },
      { ...JOB, ...onMachine, conclusion: 'success' },
      { ...JOB, ...onMachine, conclusion: 'cancelled' },
      { ...JOB, runner_id: null, runner_name: null, conclusion: 'skipped' },
      undefined,
    ]) {
      assert.equal(decide({ job }).retry, false, job?.conclusion);
    }
  });

  it('leaves a build that got no machine for any other reason alone', () => {
    for (const message of [
      'The run was canceled by @someone.',
      "The configuration 'macos-14-arm64-us-default' is not supported",
      'This job failed because of a scheduled macOS 14 runner image brownout.',
    ]) {
      assert.equal(decide({ annotations: [{ message }] }).retry, false, message);
    }
    assert.equal(decide({ annotations: [] }).retry, false);
  });

  it('never touches a stable release or a draft built by hand', () => {
    assert.equal(decide({ run: { ...RUN, head_branch: 'main' } }).retry, false);
    assert.equal(decide({ run: { ...RUN, event: 'workflow_dispatch' } }).retry, false);
  });

  it('leaves a run someone started again meanwhile alone', () => {
    assert.equal(decide({ run: { ...RUN, status: 'queued', run_attempt: 2 } }).retry, false);
  });

  it('gives up at the attempt limit', () => {
    assert.equal(decide({ run: { ...RUN, run_attempt: MAX_ATTEMPTS - 1 } }).retry, true);
    assert.match(decide({ run: { ...RUN, run_attempt: MAX_ATTEMPTS } }).reason, /the limit/);
  });

  it('asks GitHub for a new attempt only with --rerun and only when the answer is yes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'geniro mac retry '));
    try {
      const calls = join(dir, 'calls');
      const script = fileURLToPath(new URL('../release/mac-retry.mjs', import.meta.url));
      writeFileSync(
        join(dir, 'gh'),
        `#!${process.execPath}
const fs = require('node:fs');
const path = process.argv.at(-1);
if (process.argv.includes('POST')) fs.appendFileSync(${JSON.stringify(calls)}, path + '\\n');
else if (path.includes('/annotations')) console.log(${JSON.stringify(JSON.stringify(NO_MACHINE))});
else if (path.includes('/jobs?')) console.log(${JSON.stringify(JSON.stringify({ jobs: [JOB] }))});
else if (path.includes('/workflows/')) console.log(JSON.stringify({ workflow_runs: [{ ...${JSON.stringify(RUN)}, id: Number(process.env.NEWEST) }] }));
else console.log(${JSON.stringify(JSON.stringify(RUN))});
`,
      );
      chmodSync(join(dir, 'gh'), 0o755);
      writeFileSync(calls, '');
      const run = (newest, ...args) =>
        execFileSync(process.execPath, [script, String(RUN.id), ...args], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', NEWEST: String(newest) },
        });

      assert.equal(run(RUN.id), 'retry=true\n');
      assert.equal(run(NEWER.id, '--rerun'), 'retry=false\n');
      assert.equal(readFileSync(calls, 'utf8'), '');

      assert.equal(run(RUN.id, '--rerun'), 'retry=true\n');
      assert.equal(readFileSync(calls, 'utf8'), `repos/o/r/actions/runs/${RUN.id}/rerun-failed-jobs\n`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('names the workflow and the job release.yaml has', () => {
    const workflow = (name) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8');
    assert.match(workflow('release.yaml'), /^name: Release$/m);
    assert.match(workflow('release-mac-retry.yaml'), /^ {4}workflows: \[Release\]$/m);
    assert.ok(workflow('release.yaml').includes(`    name: ${MAC_JOB}\n`));
  });
});
